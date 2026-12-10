package com.nelja.urqr.config;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class SentryDsnValidatorTest {

    @Test
    void acceptsConfiguredHttpsProjectDsn() {
        assertTrue(SentryDsnValidator.isValid("https://public-key@errors.example.com/123"));
    }

    @Test
    void rejectsSampleOrMalformedDsn() {
        assertFalse(SentryDsnValidator.isValid("CHANGE_ME_https_sentry_dsn"));
        assertFalse(SentryDsnValidator.isValid("http://public-key@errors.example.com/123"));
        assertFalse(SentryDsnValidator.isValid("https://errors.example.com/123"));
    }
}
