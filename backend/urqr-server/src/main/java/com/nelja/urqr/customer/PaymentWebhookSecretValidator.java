package com.nelja.urqr.customer;

import java.nio.charset.StandardCharsets;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** Rejects a production boot with a missing or example webhook secret. */
@Component
@Profile("prod")
public class PaymentWebhookSecretValidator {

    public PaymentWebhookSecretValidator(@Value("${PAYMENT_WEBHOOK_SECRET:}") String secret) {
        if (secret == null || secret.startsWith("CHANGE_ME")
                || secret.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new IllegalStateException("PAYMENT_WEBHOOK_SECRET must be a unique value of at least 32 bytes");
        }
    }
}
