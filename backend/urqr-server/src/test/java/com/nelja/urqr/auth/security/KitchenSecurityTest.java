package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.kitchen.KitchenStatus;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Map;
import org.junit.jupiter.api.Test;

class KitchenSecurityTest {

    private static final String SECRET = "this-kitchen-secret-is-long-enough-for-hs256";
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void kitchenRealtimeCredentialIsTenantScopedAndOptional() throws Exception {
        CentrifugoTokenService tokens = new CentrifugoTokenService(objectMapper, SECRET, 300,
                Clock.fixed(Instant.parse("2026-12-07T10:00:00Z"), ZoneOffset.UTC));
        String hotelId = "hotel-a-2026";

        CentrifugoTokenService.TokenPair cook = tokens.issueCredentials(hotelId, "COOK01", "COOK");
        assertEquals("hotel:" + hotelId + ":kitchen", cook.kitchenChannel());
        assertEquals("hotel:" + hotelId + ":catalog", cook.catalogChannel());
        assertNull(cook.subscriptionToken());
        assertTrue(cook.catalogSubscriptionToken() != null);
        Map<String, Object> claims = claims(cook.kitchenSubscriptionToken());
        assertEquals("COOK01", claims.get("sub"));
        assertEquals(cook.kitchenChannel(), claims.get("channel"));
        assertFalse(claims.containsKey("channels"));

        CentrifugoTokenService.TokenPair cashier = tokens.issueCredentials(hotelId, "CASH01", "CASHIER");
        assertNull(cashier.kitchenChannel());
        assertNull(cashier.kitchenSubscriptionToken());
        assertTrue(cashier.subscriptionToken() != null);
    }

    @Test
    void kitchenWorkflowAllowsOnlyTheNextState() {
        assertTrue(KitchenStatus.QUEUED.canTransitionTo(KitchenStatus.PREPARING));
        assertTrue(KitchenStatus.PREPARING.canTransitionTo(KitchenStatus.READY));
        assertTrue(KitchenStatus.READY.canTransitionTo(KitchenStatus.SERVED));
        assertFalse(KitchenStatus.QUEUED.canTransitionTo(KitchenStatus.READY));
        assertFalse(KitchenStatus.PREPARING.canTransitionTo(KitchenStatus.SERVED));
        assertFalse(KitchenStatus.SERVED.canTransitionTo(KitchenStatus.READY));
    }

    private Map<String, Object> claims(String token) throws Exception {
        String[] parts = token.split("\\.");
        assertEquals(3, parts.length);
        return objectMapper.readValue(Base64.getUrlDecoder().decode(parts[1]), new TypeReference<>() { });
    }
}
