package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataRetrievalFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.filter.CorsFilter;

class PublicRateLimitFilterTest {

    private static final String CLIENT_IP = "198.51.100.24";

    private StringRedisTemplate redis;
    private Map<String, AtomicInteger> counters;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        redis = mock(StringRedisTemplate.class);
        counters = new ConcurrentHashMap<>();
        doAnswer(invocation -> {
            @SuppressWarnings("unchecked")
            List<String> keys = invocation.getArgument(1);
            return (long) counters.computeIfAbsent(keys.get(0), ignored -> new AtomicInteger()).incrementAndGet();
        }).when(redis).execute(any(DefaultRedisScript.class), anyList(), any());
    }

    @Test
    void allowsSixtyPublicRequestsAndRejectsTheSixtyFirstWithRetryAfter() throws Exception {
        PublicRateLimitFilter filter = filter(true);
        AtomicInteger allowed = new AtomicInteger();

        for (int requestNumber = 1; requestNumber <= 60; requestNumber++) {
            MockHttpServletResponse response = request(filter, "GET", "/api/v1/public/menu", CLIENT_IP,
                    allowed);
            assertEquals(200, response.getStatus(), "request " + requestNumber + " should be allowed");
        }

        MockHttpServletResponse rejected = request(filter, "GET", "/api/v1/public/menu", CLIENT_IP, allowed);

        assertEquals(60, allowed.get());
        assertEquals(429, rejected.getStatus());
        assertEquals("60", rejected.getHeader("Retry-After"));
        assertEquals("60", rejected.getHeader("X-RateLimit-Limit"));
        assertEquals("0", rejected.getHeader("X-RateLimit-Remaining"));
        assertTrue(rejected.getContentAsString().contains("RATE_LIMITED"));

        MockHttpServletResponse otherIp = request(filter, "GET", "/api/v1/public/menu",
                "198.51.100.25", allowed);
        assertEquals(200, otherIp.getStatus(), "a separate forwarded client IP gets its own budget");
    }

    @Test
    void allowsFifteenLoginRequestsAndRejectsTheSixteenth() throws Exception {
        PublicRateLimitFilter filter = filter(true);
        AtomicInteger allowed = new AtomicInteger();

        for (int requestNumber = 1; requestNumber <= 15; requestNumber++) {
            MockHttpServletResponse response = request(filter, "POST", "/api/v1/auth/login", CLIENT_IP,
                    allowed);
            assertEquals(200, response.getStatus(), "login request " + requestNumber + " should be allowed");
        }

        MockHttpServletResponse rejected = request(filter, "POST", "/api/v1/auth/login", CLIENT_IP, allowed);

        assertEquals(15, allowed.get());
        assertEquals(429, rejected.getStatus());
        assertEquals("60", rejected.getHeader("Retry-After"));
        assertEquals("15", rejected.getHeader("X-RateLimit-Limit"));
        assertTrue(rejected.getContentAsString().contains("RATE_LIMITED"));
    }

    @Test
    void skipsCorsPreflightWithoutCallingRedis() throws Exception {
        PublicRateLimitFilter filter = filter(true);
        MockHttpServletRequest request = new MockHttpServletRequest("OPTIONS", "/api/v1/public/menu");
        request.addHeader("Origin", "https://order.neljatech.in");
        request.addHeader("Access-Control-Request-Method", "GET");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, (servletRequest, servletResponse) -> { });

        assertEquals(200, response.getStatus());
        verifyNoInteractions(redis);
    }

    @Test
    void acceptsOrderPortalCorsPreflight() throws Exception {
        SecurityConfig security = new SecurityConfig(
                mock(JsonAuthenticationEntryPoint.class),
                mock(JsonAccessDeniedHandler.class),
                mock(HotelJwtAuthenticationConverter.class),
                mock(TenantFilter.class),
                mock(OrderIdempotencyFilter.class),
                filter(true),
                mock(PublicApiRateLimitFilter.class));
        CorsFilter corsFilter = new CorsFilter(
                security.corsConfigurationSource("https://order.neljatech.in"));
        MockHttpServletRequest request = new MockHttpServletRequest("OPTIONS", "/api/v1/public/menu");
        request.addHeader("Origin", "https://order.neljatech.in");
        request.addHeader("Access-Control-Request-Method", "GET");
        request.addHeader("Access-Control-Request-Headers", "content-type,idempotency-key");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean chainCalled = new AtomicBoolean();

        corsFilter.doFilter(request, response, (servletRequest, servletResponse) -> chainCalled.set(true));

        assertEquals(200, response.getStatus());
        assertEquals("https://order.neljatech.in", response.getHeader("Access-Control-Allow-Origin"));
        assertTrue(response.getHeader("Access-Control-Allow-Methods").contains("GET"));
        assertFalse(chainCalled.get(), "CORS preflight should be handled before the application chain");
    }

    @Test
    @SuppressWarnings("unchecked")
    void failsOpenOnRedisOutageWhenConfiguredForDevelopment() throws Exception {
        when(redis.execute(any(DefaultRedisScript.class), anyList(), any()))
                .thenThrow(new DataRetrievalFailureException("simulated Redis outage"));
        PublicRateLimitFilter filter = filter(true);
        AtomicInteger allowed = new AtomicInteger();

        MockHttpServletResponse response = request(filter, "GET", "/api/v1/public/menu", CLIENT_IP, allowed);

        assertEquals(200, response.getStatus());
        assertEquals(1, allowed.get());
    }

    @Test
    @SuppressWarnings("unchecked")
    void failsClosedOnRedisOutageWhenConfiguredForProduction() throws Exception {
        when(redis.execute(any(DefaultRedisScript.class), anyList(), any()))
                .thenThrow(new DataRetrievalFailureException("simulated Redis outage"));
        PublicRateLimitFilter filter = filter(false);
        AtomicInteger allowed = new AtomicInteger();

        MockHttpServletResponse response = request(filter, "GET", "/api/v1/public/menu", CLIENT_IP, allowed);

        assertEquals(503, response.getStatus());
        assertEquals(0, allowed.get());
        assertTrue(response.getContentAsString().contains("RATE_LIMIT_UNAVAILABLE"));
    }

    @Test
    void separatesPublicGetPollingFromOrderCreationWrites() throws Exception {
        PublicRateLimitFilter filter = filter(true);
        AtomicInteger allowed = new AtomicInteger();

        for (int requestNumber = 1; requestNumber <= 61; requestNumber++) {
            request(filter, "GET", "/api/v1/public/c/GRHA4/active-orders", CLIENT_IP, allowed);
        }

        MockHttpServletResponse postOrderResponse = request(filter, "POST", "/api/v1/public/c/GRHA4/orders",
                CLIENT_IP, allowed);

        assertEquals(200, postOrderResponse.getStatus(),
                "GET polling exhaustion must not block POST /orders from placing an order");
        assertEquals(61, allowed.get());
    }

    private PublicRateLimitFilter filter(boolean failOpen) {
        return new PublicRateLimitFilter(redis, 60, 15, 60, failOpen, true);
    }

    private static MockHttpServletResponse request(PublicRateLimitFilter filter, String method, String path,
            String forwardedIp, AtomicInteger allowed) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest(method, path);
        request.setRemoteAddr("10.0.0.10");
        request.addHeader("X-Forwarded-For", forwardedIp + ", 10.0.0.1");
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, (servletRequest, servletResponse) -> allowed.incrementAndGet());
        return response;
    }
}
