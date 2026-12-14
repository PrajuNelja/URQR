package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class TableOrderingFeatureTest {
    @Test
    void disabledFlagReturnsNotFoundForLegacyTableOrdering() {
        TableOrderingFeature feature = new TableOrderingFeature(false);

        assertFalse(feature.enabled());
        ResponseStatusException error = assertThrows(ResponseStatusException.class, feature::requireEnabled);
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
    }
}
