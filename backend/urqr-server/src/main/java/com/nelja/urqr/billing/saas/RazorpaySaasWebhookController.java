package com.nelja.urqr.billing.saas;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Razorpay's independently signed webhook for group SaaS subscriptions. */
@RestController
@RequestMapping("/api/v1/webhooks/saas-subscriptions")
public class RazorpaySaasWebhookController {

    private static final TypeReference<Map<String, Object>> EVENT_TYPE = new TypeReference<>() { };
    private final SaasSubscriptionService billing;
    private final ObjectMapper mapper;
    private final String webhookSecret;

    public RazorpaySaasWebhookController(SaasSubscriptionService billing, ObjectMapper mapper,
            @Value("${app.saas.razorpay.webhook-secret:}") String webhookSecret) {
        this.billing = billing;
        this.mapper = mapper;
        this.webhookSecret = webhookSecret == null ? "" : webhookSecret.trim();
    }

    @PostMapping
    public SaasSubscriptionService.WebhookResult receive(
            @RequestHeader(name = "X-Razorpay-Signature", required = false) String signature,
            @RequestHeader(name = "X-Razorpay-Event-Id", required = false) String eventId,
            @RequestBody byte[] rawBody) {
        if (webhookSecret.isBlank() || webhookSecret.startsWith("CHANGE_ME")) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Razorpay SaaS webhook verification is not configured");
        }
        if (eventId == null || eventId.isBlank() || eventId.length() > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Razorpay event id is required");
        }
        if (!validSignature(rawBody, signature)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid Razorpay webhook signature");
        }
        try {
            Map<String, Object> event = mapper.readValue(rawBody, EVENT_TYPE);
            return billing.applyWebhook(eventId, event);
        } catch (ResponseStatusException exception) {
            throw exception;
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Razorpay webhook body is invalid", exception);
        }
    }

    private boolean validSignature(byte[] body, String signature) {
        if (signature == null || !signature.matches("(?i)[0-9a-f]{64}")) return false;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(webhookSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] expected = mac.doFinal(body);
            byte[] received = java.util.HexFormat.of().parseHex(signature);
            return MessageDigest.isEqual(expected, received);
        } catch (java.security.GeneralSecurityException | IllegalArgumentException exception) {
            return false;
        }
    }
}
