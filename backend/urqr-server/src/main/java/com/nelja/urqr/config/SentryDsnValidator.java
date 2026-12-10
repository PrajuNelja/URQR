package com.nelja.urqr.config;

import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** Fails production startup when error reporting is left at the sample placeholder. */
@Component
@Profile("prod")
public class SentryDsnValidator {

    public SentryDsnValidator(@Value("${SENTRY_DSN:}") String configuredDsn) {
        if (!isValid(configuredDsn)) {
            throw new IllegalStateException("SENTRY_DSN must be a configured HTTPS project DSN in production");
        }
    }

    static boolean isValid(String configuredDsn) {
        if (configuredDsn == null || configuredDsn.isBlank() || configuredDsn.startsWith("CHANGE_ME")) {
            return false;
        }
        try {
            URI dsn = URI.create(configuredDsn.trim());
            return "https".equalsIgnoreCase(dsn.getScheme())
                    && dsn.getHost() != null
                    && dsn.getRawUserInfo() != null && !dsn.getRawUserInfo().isBlank()
                    && dsn.getRawPath() != null && dsn.getRawPath().length() > 1
                    && dsn.getRawQuery() == null && dsn.getRawFragment() == null;
        } catch (IllegalArgumentException invalidDsn) {
            return false;
        }
    }
}
