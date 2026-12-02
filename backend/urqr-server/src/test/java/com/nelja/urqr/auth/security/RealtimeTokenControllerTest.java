package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class RealtimeTokenControllerTest {

    private static final String SECRET = "urqr-local-token-secret-change-me";

    @Test
    void issuesScopedChannelClaims300sTtlAndFreshTokenOnRenewal() {
        String hotelId = UUID.randomUUID().toString();
        String userId = "MGRTES01";
        AtomicReference<Instant> nowRef = new AtomicReference<>(Instant.parse("2026-12-02T10:00:00Z"));
        Clock mutableClock = new Clock() {
            @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(java.time.ZoneId zone) { return this; }
            @Override public Instant instant() { return nowRef.get(); }
        };

        CurrentHotel tenant = mock(CurrentHotel.class);
        Jwt jwt = Jwt.withTokenValue("pos-jwt").header("alg", "RS256").subject(userId).build();
        when(tenant.hotelId(jwt)).thenReturn(hotelId);
        when(tenant.userId(jwt)).thenReturn(userId);

        CentrifugoTokenService tokenService = new CentrifugoTokenService(new ObjectMapper(), SECRET, 300, mutableClock);
        RealtimeTokenController controller = new RealtimeTokenController(tenant, tokenService);

        RealtimeTokenController.RealtimeTokenResponse first = controller.renew(jwt);
        assertEquals("hotel:" + hotelId + ":orders", first.channel());
        assertEquals("hotel:" + hotelId + ":catalog", first.catalogChannel());
        assertEquals(Instant.parse("2026-12-02T10:05:00Z"), first.expiresAt());
        assertNotNull(first.connectionToken());
        assertNotNull(first.subscriptionToken());
        assertNotNull(first.catalogSubscriptionToken());

        // Simulate renewal 60s later -> fresh tokens & extended 300s expiresAt
        nowRef.set(Instant.parse("2026-12-02T10:01:00Z"));
        RealtimeTokenController.RealtimeTokenResponse renewed = controller.renew(jwt);
        assertEquals(Instant.parse("2026-12-02T10:06:00Z"), renewed.expiresAt());
        assertNotEquals(first.connectionToken(), renewed.connectionToken());
        assertNotEquals(first.subscriptionToken(), renewed.subscriptionToken());
        assertNotEquals(first.catalogSubscriptionToken(), renewed.catalogSubscriptionToken());
    }
}
