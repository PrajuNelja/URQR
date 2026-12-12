package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicReference;
import org.aopalliance.intercept.MethodInvocation;
import org.junit.jupiter.api.Test;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authorization.method.PreAuthorizeAuthorizationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

class RealtimeTokenControllerTest {

    private static final String SECRET = "urqr-local-token-secret-change-me";

    @Test
    void waiterCanAccessRealtimeTokenEndpointButCustomerCannot() throws Exception {
        var renew = RealtimeTokenController.class.getMethod("renew", Jwt.class);
        assertEquals("hasAnyRole('MANAGER','CASHIER','COOK','WAITER')",
                renew.getAnnotation(PreAuthorize.class).value());

        MethodInvocation invocation = mock(MethodInvocation.class);
        when(invocation.getMethod()).thenReturn(renew);
        var authorization = new PreAuthorizeAuthorizationManager();
        var waiter = UsernamePasswordAuthenticationToken.authenticated("waiter", "",
                List.of(new SimpleGrantedAuthority("ROLE_WAITER")));
        var customer = UsernamePasswordAuthenticationToken.authenticated("customer", "",
                List.of(new SimpleGrantedAuthority("ROLE_CUSTOMER")));

        assertTrue(authorization.authorize(() -> waiter, invocation).isGranted());
        assertFalse(authorization.authorize(() -> customer, invocation).isGranted());
    }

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

    @Test
    void handlesConcurrentTokenRefreshesWithoutRaceConditionsOrStaleClaims() throws Exception {
        String hotelId = UUID.randomUUID().toString();
        String userId = "MGRCON01";
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-03T09:00:00Z"), ZoneOffset.UTC);

        CurrentHotel tenant = mock(CurrentHotel.class);
        Jwt jwt = Jwt.withTokenValue("pos-jwt").header("alg", "RS256").subject(userId).build();
        when(tenant.hotelId(jwt)).thenReturn(hotelId);
        when(tenant.userId(jwt)).thenReturn(userId);

        CentrifugoTokenService tokenService = new CentrifugoTokenService(new ObjectMapper(), SECRET, 300, fixedClock);
        RealtimeTokenController controller = new RealtimeTokenController(tenant, tokenService);

        ExecutorService pool = Executors.newFixedThreadPool(8);
        try {
            List<Callable<RealtimeTokenController.RealtimeTokenResponse>> tasks = new ArrayList<>();
            for (int i = 0; i < 16; i++) {
                tasks.add(() -> controller.renew(jwt));
            }
            for (Future<RealtimeTokenController.RealtimeTokenResponse> future : pool.invokeAll(tasks)) {
                RealtimeTokenController.RealtimeTokenResponse res = future.get();
                assertEquals("hotel:" + hotelId + ":orders", res.channel());
                assertEquals("hotel:" + hotelId + ":catalog", res.catalogChannel());
                assertEquals(Instant.parse("2026-12-03T09:05:00Z"), res.expiresAt());
                assertNotNull(res.connectionToken());
                assertNotNull(res.subscriptionToken());
                assertNotNull(res.catalogSubscriptionToken());
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void isolatesCentrifugoChannelsStrictlyToAuthenticatedHotel() {
        String hotelA = UUID.randomUUID().toString();
        String hotelB = UUID.randomUUID().toString();
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-03T09:00:00Z"), ZoneOffset.UTC);

        CurrentHotel tenant = mock(CurrentHotel.class);
        Jwt jwtA = Jwt.withTokenValue("jwt-a").header("alg", "RS256").subject("MGR-A").build();
        Jwt jwtB = Jwt.withTokenValue("jwt-b").header("alg", "RS256").subject("MGR-B").build();
        when(tenant.hotelId(jwtA)).thenReturn(hotelA);
        when(tenant.userId(jwtA)).thenReturn("MGR-A");
        when(tenant.role(jwtA)).thenReturn("ROLE_MANAGER");
        when(tenant.hotelId(jwtB)).thenReturn(hotelB);
        when(tenant.userId(jwtB)).thenReturn("MGR-B");
        when(tenant.role(jwtB)).thenReturn("ROLE_CASHIER");

        CentrifugoTokenService tokenService = new CentrifugoTokenService(new ObjectMapper(), SECRET, 300, fixedClock);
        RealtimeTokenController controller = new RealtimeTokenController(tenant, tokenService);

        RealtimeTokenController.RealtimeTokenResponse resA = controller.renew(jwtA);
        RealtimeTokenController.RealtimeTokenResponse resB = controller.renew(jwtB);

        assertEquals("hotel:" + hotelA + ":orders", resA.channel());
        assertEquals("hotel:" + hotelA + ":catalog", resA.catalogChannel());
        assertNotNull(resA.kitchenChannel());
        assertNotNull(resB.channel());
        assertNotNull(resB.catalogChannel());
        assertNull(resB.kitchenChannel());
        assertNotEquals(resA.channel(), resB.channel());
        assertNotEquals(resA.catalogChannel(), resB.catalogChannel());
        assertNotEquals(resA.subscriptionToken(), resB.subscriptionToken());
        assertNotEquals(resA.catalogSubscriptionToken(), resB.catalogSubscriptionToken());
    }
}
