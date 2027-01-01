package com.nelja.urqr.customer;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.Operation;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Accepts provider callbacks only after verifying the signature over the exact raw request body. */
@RestController
@RequestMapping("/api/v1/webhooks/payments")
public class PaymentWebhookController {

    private static final String SIGNATURE_HEADER = "X-Razorpay-Signature";
    private static final String LEGACY_SIGNATURE_HEADER = "X-Webhook-Signature";

    private final CustomerPaymentService payments;
    private final PaymentRefundService refunds;
    private final ObjectMapper objectMapper;
    private final byte[] webhookSecret;

    @org.springframework.beans.factory.annotation.Autowired
    public PaymentWebhookController(CustomerPaymentService payments, ObjectMapper objectMapper,
            PaymentRefundService refunds,
            @Value("${PAYMENT_WEBHOOK_SECRET:}") String webhookSecret) {
        this.payments = payments;
        this.refunds = refunds;
        this.objectMapper = objectMapper;
        this.webhookSecret = webhookSecret == null ? new byte[0] : webhookSecret.getBytes(StandardCharsets.UTF_8);
    }

    public PaymentWebhookController(CustomerPaymentService payments, ObjectMapper objectMapper,
            @Value("${PAYMENT_WEBHOOK_SECRET:}") String webhookSecret) {
        this(payments, objectMapper, null, webhookSecret);
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
@Operation(summary = "Handle HMAC-signed Razorpay capture, failure, or refund events")
    public CustomerPaymentService.WebhookResult receive(@RequestHeader HttpHeaders headers,
            @RequestBody byte[] rawBody) {
        String signature = headers.getFirst(SIGNATURE_HEADER);
        if (signature == null) signature = headers.getFirst(LEGACY_SIGNATURE_HEADER);
        verifySignature(signature, rawBody);
        JsonNode payload;
        try {
            payload = objectMapper.readTree(rawBody);
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment webhook payload", exception);
        }
        if (refunds != null && processRefundEvent(payload)) {
            return new CustomerPaymentService.WebhookResult("REFUND_UPDATED", true);
        }
        CustomerPaymentService.PaymentEvent event;
        try {
            event = normalize(payload);
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment webhook payload", exception);
        }
        if (event == null) return new CustomerPaymentService.WebhookResult("IGNORED", false);
        return switch (event.event()) {
            case "CAPTURED" -> payments.capture(event);
            case "PAYMENT_FAILED" -> payments.paymentFailed(event);
            case "REFUNDED" -> payments.refund(event);
            default -> new CustomerPaymentService.WebhookResult("IGNORED", false);
        };
    }

    private boolean processRefundEvent(JsonNode root) {
        String event = text(root, "event");
        if (!"refund.processed".equals(event) && !"refund.failed".equals(event)
                && !"payment.refunded".equals(event)) return false;
        JsonNode entity = root.path("payload").path("refund").path("entity");
        String receipt = text(entity, "receipt");
        String providerRefundId = text(entity, "id");
        JsonNode amountNode = entity.get("amount");
        long amountPaise = amountNode != null && amountNode.canConvertToLong() ? amountNode.asLong() : 0L;
        return refunds.handleProviderWebhook(receipt, providerRefundId, text(entity, "payment_id"), amountPaise,
                !"refund.failed".equals(event));
    }

    private CustomerPaymentService.PaymentEvent normalize(JsonNode root) throws IOException {
        if (root == null || !root.isObject()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment webhook payload");
        }
        String eventName = text(root, "event");
        if (eventName == null || eventName.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment webhook event is required");
        }
        if (eventName.equals("CAPTURED") || eventName.equals("PAYMENT_FAILED") || eventName.equals("REFUNDED")) {
            return objectMapper.treeToValue(root, CustomerPaymentService.PaymentEvent.class);
        }
        String normalized = switch (eventName) {
            case "payment.captured", "payment_link.paid" -> "CAPTURED";
            case "payment.failed" -> "PAYMENT_FAILED";
            case "refund.processed", "payment.refunded" -> "REFUNDED";
            default -> null;
        };
        if (normalized == null) return null;

        JsonNode payment = root.path("payload").path("payment").path("entity");
        JsonNode paymentLink = root.path("payload").path("payment_link").path("entity");
        JsonNode refund = root.path("payload").path("refund").path("entity");
        JsonNode notes = payment.path("notes").isObject() ? payment.path("notes") : paymentLink.path("notes");
        JsonNode linkPayments = paymentLink.path("payments");
        JsonNode firstLinkPayment = linkPayments.isArray() && !linkPayments.isEmpty()
                ? linkPayments.get(0) : objectMapper.createObjectNode();

        String intentId = firstText(notes, "urqr_intent_id", "intentId");
        if (intentId == null) intentId = firstText(paymentLink, "reference_id", "id");
        if (intentId == null) intentId = firstText(payment, "payment_link_id");
        String orderId = firstText(notes, "urqr_order_id", "orderId");
        String paymentId = normalized.equals("REFUNDED")
                ? firstText(refund, "payment_id") : firstText(payment, "id");
        if (paymentId == null) paymentId = firstText(firstLinkPayment, "payment_id", "id");
        if (intentId == null) intentId = paymentId;
        long amount = normalized.equals("REFUNDED")
                ? firstLong(refund, "amount", payment, "amount", paymentLink, "amount")
                : firstLong(payment, "amount", firstLinkPayment, "amount", paymentLink, "amount");
        String method = text(payment, "method");
        return new CustomerPaymentService.PaymentEvent(normalized, intentId, orderId, paymentId, amount, method);
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node == null ? null : node.get(field);
        return value == null || value.isNull() || value.asText().isBlank() ? null : value.asText();
    }

    private static String firstText(JsonNode node, String... fields) {
        for (String field : fields) {
            String value = text(node, field);
            if (value != null) return value;
        }
        return null;
    }

    private static long firstLong(JsonNode first, String firstField, JsonNode second, String secondField,
            JsonNode third, String thirdField) {
        for (var pair : new Object[][] {{first, firstField}, {second, secondField}, {third, thirdField}}) {
            JsonNode value = ((JsonNode) pair[0]).get((String) pair[1]);
            if (value != null && value.canConvertToLong()) return value.asLong();
        }
        return 0L;
    }

    private void verifySignature(String signature, byte[] rawBody) {
        if (signature == null || signature.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,
                    "X-Razorpay-Signature or X-Webhook-Signature is required");
        }
        if (webhookSecret.length < 32) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Payment webhook signing secret is not configured with at least 32 bytes");
        }
        byte[] supplied = signatureBytes(signature);
        if (rawBody == null || rawBody.length == 0 || supplied == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invalid payment webhook signature");
        }
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(webhookSecret, "HmacSHA256"));
            byte[] expected = mac.doFinal(rawBody);
            if (!MessageDigest.isEqual(expected, supplied)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invalid payment webhook signature");
            }
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("HMAC-SHA256 is not available", exception);
        }
    }

    private static byte[] signatureBytes(String signature) {
        String normalized = signature.trim();
        if (normalized.regionMatches(true, 0, "sha256=", 0, 7)) normalized = normalized.substring(7);
        if (!normalized.matches("(?i)[0-9a-f]{64}")) return null;
        try {
            return HexFormat.of().parseHex(normalized);
        } catch (IllegalArgumentException exception) {
            return null;
        }
    }
}
