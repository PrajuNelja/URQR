package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.common.realtime.CentrifugoChannels;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;

class CustomerSecurityTest {

    private static final String SECRET = "this-secret-is-at-least-thirty-two-bytes-long";
    private static final Instant NOW = Instant.parse("2026-12-08T10:00:00Z");
    private static final String HOTEL = "HOT202612080001";
    private static final String ORDER = "ORD202612080001";
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void trackingTokenIsSignedHashedAndBoundToOneHotelAndOrder() {
        PublicTableTokenService tokens = tokens(Clock.fixed(NOW, ZoneOffset.UTC));
        String token = tokens.issueTrackingToken(HOTEL, ORDER);

        assertTrue(tokens.isValidTrackingToken(token, HOTEL, ORDER));
        assertFalse(tokens.isValidTrackingToken(token, "ANOTHER-HOTEL", ORDER));
        assertFalse(tokens.isValidTrackingToken(token, HOTEL, "ANOTHER-ORDER"));
        assertFalse(tokens.isValidTrackingToken(token + "x", HOTEL, ORDER));
        assertTrue(tokens.matchesTrackingTokenHash(token, tokens.hashTrackingToken(token)));
        assertFalse(tokens.matchesTrackingTokenHash("different-token", tokens.hashTrackingToken(token)));
        assertNotEquals(tokens.issueTrackingToken(HOTEL, ORDER), token,
                "Each QR order token must include independent entropy");
    }

    @Test
    void expiredTrackingTokenCannotBeUsedToReadAnOrder() {
        String token = tokens(Clock.fixed(NOW, ZoneOffset.UTC)).issueTrackingToken(HOTEL, ORDER);
        Clock expired = Clock.fixed(NOW.plusSeconds(86_401), ZoneOffset.UTC);

        assertFalse(tokens(expired).isValidTrackingToken(token, HOTEL, ORDER));
    }

    @Test
    void guestRealtimeTokenIsReadOnlyAndScopedToExactlyOneOrderChannel() throws Exception {
        PublicTableTokenService tokens = tokens(Clock.fixed(NOW, ZoneOffset.UTC));
        String trackingToken = tokens.issueTrackingToken(HOTEL, ORDER);

        PublicTableTokenService.GuestRealtimeToken realtime =
                tokens.issueGuestRealtimeToken(trackingToken, HOTEL, ORDER);
        Map<String, Object> claims = decodeAndVerify(realtime.subscriptionToken());
        String expectedChannel = "hotel:" + HOTEL + ":order:" + ORDER;

        assertEquals(expectedChannel, realtime.channel());
        assertEquals(expectedChannel, claims.get("channel"));
        assertEquals("guest:" + ORDER, claims.get("sub"));
        assertFalse(claims.containsKey("channels"));
        assertFalse(claims.containsKey("allow"));
        assertEquals(300L, ((Number) claims.get("exp")).longValue()
                - ((Number) claims.get("iat")).longValue());
    }

    @Test
    void centrifugoGuestCredentialContainsOnlyTheOrderChannel() throws Exception {
        CentrifugoTokenService centrifugo = new CentrifugoTokenService(objectMapper, SECRET, 300,
                Clock.fixed(NOW, ZoneOffset.UTC));

        CentrifugoTokenService.GuestOrderToken token = centrifugo.issueGuestOrderCredentials(HOTEL, ORDER);
        Map<String, Object> claims = decodeAndVerify(token.subscriptionToken());
        String expectedChannel = CentrifugoChannels.orderChannel(HOTEL, ORDER);

        assertEquals(expectedChannel, token.channel());
        assertEquals(expectedChannel, claims.get("channel"));
        assertEquals("guest:" + ORDER, claims.get("sub"));
        assertFalse(claims.containsKey("channels"));
        assertFalse(claims.containsKey("allow"));
    }

    @Test
    void invalidTrackingTokenCannotMintGuestRealtimeCredentials() {
        PublicTableTokenService tokens = tokens(Clock.fixed(NOW, ZoneOffset.UTC));

        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> tokens.issueGuestRealtimeToken("invalid", HOTEL, ORDER));
    }

    @Test
    void publicApiRateLimitAppliesBothIpAndTableBudgets() throws Exception {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        doAnswer(invocation -> {
            @SuppressWarnings("unchecked") List<String> keys = invocation.getArgument(1);
            return keys.get(0).contains(":table:") ? 2L : 1L;
        }).when(redis).execute(org.mockito.ArgumentMatchers.<RedisScript<Long>>any(), anyList(), any());
        PublicApiRateLimitFilter filter = new PublicApiRateLimitFilter(redis, 10, 1, 60);
        MockHttpServletRequest request = new MockHttpServletRequest("POST",
                "/api/v1/public/h/" + HOTEL + "/t/TABLE-1/orders");
        request.setRemoteAddr("192.0.2.10");
        MockHttpServletResponse response = new MockHttpServletResponse();
        boolean[] continued = {false};

        filter.doFilter(request, response, (servletRequest, servletResponse) -> continued[0] = true);

        assertEquals(429, response.getStatus());
        assertTrue(response.getContentAsString().contains("TABLE_RATE_LIMITED"));
        assertFalse(continued[0]);
    }

    @Test
    void publicApiFilterDoesNotLimitUnrelatedRoutes() throws Exception {
        PublicApiRateLimitFilter filter = new PublicApiRateLimitFilter(mock(StringRedisTemplate.class), 10, 1, 60);
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/menu/categories");
        MockHttpServletResponse response = new MockHttpServletResponse();
        boolean[] continued = {false};

        filter.doFilter(request, response, (servletRequest, servletResponse) -> continued[0] = true);

        assertTrue(continued[0]);
        assertEquals(200, response.getStatus());
    }

    @Test
    void verifyOrderTrackingTokenAcceptsChairScopedWaiterOrderWithNullHash() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        HotelRlsContext rls = mock(HotelRlsContext.class);
        PublicTableTokenService service = new PublicTableTokenService(
                objectMapper, SECRET, 86_400, 300,
                Clock.fixed(NOW, ZoneOffset.UTC),
                mock(com.nelja.urqr.auth.hotel.HotelRepository.class),
                jdbc,
                rls,
                new CentrifugoTokenService(objectMapper, SECRET, 300, Clock.fixed(NOW, ZoneOffset.UTC)));
        String waiterToken = service.issueTrackingToken(HOTEL, ORDER, NOW, "chair:" + ORDER);
        String wrongJtiToken = service.issueTrackingToken(HOTEL, ORDER, NOW, "arbitrary-jti");

        org.mockito.Mockito.when(jdbc.query(
                ArgumentMatchers.anyString(),
                ArgumentMatchers.<RowMapper<Object>>any(),
                ArgumentMatchers.eq(ORDER),
                ArgumentMatchers.eq(HOTEL)))
                .thenAnswer(invocation -> {
                    RowMapper<?> mapper = invocation.getArgument(1);
                    ResultSet rs = mock(ResultSet.class);
                    org.mockito.Mockito.when(rs.getString("order_source")).thenReturn("WAITER");
                    org.mockito.Mockito.when(rs.getString("chair_id")).thenReturn("chair-grha2");
                    org.mockito.Mockito.when(rs.getString("tracking_token_hash")).thenReturn(null);
                    return List.of(mapper.mapRow(rs, 0));
                });

        assertEquals(HOTEL, service.verifyOrderTrackingToken(ORDER, waiterToken));
        assertThrows(ResponseStatusException.class,
                () -> service.verifyOrderTrackingToken(ORDER, wrongJtiToken));
    }

    private PublicTableTokenService tokens(Clock clock) {
        return new PublicTableTokenService(objectMapper, SECRET, 86_400, 300, clock);
    }

    private Map<String, Object> decodeAndVerify(String token) throws Exception {
        String[] parts = token.split("\\.");
        assertEquals(3, parts.length);
        Map<String, Object> header = objectMapper.readValue(Base64.getUrlDecoder().decode(parts[0]),
                new TypeReference<>() { });
        assertEquals("HS256", header.get("alg"));
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] signature = mac.doFinal((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        assertTrue(java.security.MessageDigest.isEqual(signature, Base64.getUrlDecoder().decode(parts[2])));
        return objectMapper.readValue(Base64.getUrlDecoder().decode(parts[1]), new TypeReference<>() { });
    }
}
