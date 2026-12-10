package com.nelja.urqr.billing.payment;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.customer.CustomerPaymentService;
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

    private static final String SIGNATURE_HEADER = "X-Webhook-Signature";

    private final CustomerPaymentService payments;
    private final ObjectMapper objectMapper;
    private final byte[] webhookSecret;

    public PaymentWebhookController(CustomerPaymentService payments, ObjectMapper objectMapper,
            @Value("${PAYMENT_WEBHOOK_SECRET:}") String webhookSecret) {
        this.payments = payments;
        this.objectMapper = objectMapper;
        this.webhookSecret = webhookSecret == null ? new byte[0] : webhookSecret.getBytes(StandardCharsets.UTF_8);
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @Operation(summary = "Settle a customer payment after a signed provider capture")
    public CustomerPaymentService.WebhookResult receive(@RequestHeader(value = SIGNATURE_HEADER, required = false)
            String signature, @RequestBody byte[] rawBody) {
        verifySignature(signature, rawBody);
        CustomerPaymentService.PaymentEvent event;
        try {
            event = objectMapper.readValue(rawBody, CustomerPaymentService.PaymentEvent.class);
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment webhook payload", exception);
        }
        if (event == null || event.event() == null || event.event().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment webhook event is required");
        }
        if (!"CAPTURED".equals(event.event())) {
            return new CustomerPaymentService.WebhookResult("IGNORED", false);
        }
        return payments.capture(event);
    }

    private void verifySignature(String signature, byte[] rawBody) {
        if (signature == null || signature.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "X-Webhook-Signature is required");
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
