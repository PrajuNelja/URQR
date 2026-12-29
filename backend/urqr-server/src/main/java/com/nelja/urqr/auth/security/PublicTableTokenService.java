package com.nelja.urqr.auth.security;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.common.realtime.CentrifugoChannels;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Issues opaque, order-scoped customer tracking and read-only Centrifugo credentials. */
@Service
public class PublicTableTokenService {

    private static final String HMAC_ALGORITHM = "HmacSHA256";
    private static final String TOKEN_TYPE = "customer_tracking";
    private static final String SPLIT_JOIN_TOKEN_TYPE = "chair_split_pay_only";
    private static final Base64.Encoder BASE64_URL = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder BASE64_URL_DECODER = Base64.getUrlDecoder();
    private static final TypeReference<Map<String, Object>> CLAIMS_TYPE = new TypeReference<>() { };

    private final ObjectMapper objectMapper;
    private final byte[] secret;
    private final Duration trackingTtl;
    private final Duration realtimeTtl;
    private final Clock clock;
    private final HotelRepository hotels;
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final CentrifugoTokenService centrifugoTokens;

    @Autowired
    public PublicTableTokenService(ObjectMapper objectMapper,
            @Value("${app.centrifugo.token-hmac-secret:}") String hmacSecret,
            @Value("${app.security.public-api.tracking-token-ttl-seconds:86400}") long trackingTtlSeconds,
            @Value("${app.security.public-api.realtime-token-ttl-seconds:300}") long realtimeTtlSeconds,
            HotelRepository hotels, JdbcTemplate jdbc, HotelRlsContext rls,
            CentrifugoTokenService centrifugoTokens) {
        this(objectMapper, hmacSecret, trackingTtlSeconds, realtimeTtlSeconds, Clock.systemUTC(),
                hotels, jdbc, rls, centrifugoTokens);
    }

    PublicTableTokenService(ObjectMapper objectMapper, String hmacSecret, long trackingTtlSeconds,
            long realtimeTtlSeconds, Clock clock) {
        this(objectMapper, hmacSecret, trackingTtlSeconds, realtimeTtlSeconds, clock,
                null, null, null, null);
    }

    PublicTableTokenService(ObjectMapper objectMapper, String hmacSecret, long trackingTtlSeconds,
            long realtimeTtlSeconds, Clock clock, HotelRepository hotels, JdbcTemplate jdbc,
            HotelRlsContext rls, CentrifugoTokenService centrifugoTokens) {
        if (trackingTtlSeconds < 60 || trackingTtlSeconds > 2_592_000) {
            throw new IllegalArgumentException("Customer tracking token TTL must be from 60 to 2592000 seconds");
        }
        if (realtimeTtlSeconds < 30 || realtimeTtlSeconds > 3600) {
            throw new IllegalArgumentException("Customer realtime token TTL must be from 30 to 3600 seconds");
        }
        this.objectMapper = objectMapper;
        this.secret = hmacSecret == null ? new byte[0] : hmacSecret.getBytes(StandardCharsets.UTF_8);
        this.trackingTtl = Duration.ofSeconds(trackingTtlSeconds);
        this.realtimeTtl = Duration.ofSeconds(realtimeTtlSeconds);
        this.clock = clock;
        this.hotels = hotels;
        this.jdbc = jdbc;
        this.rls = rls;
        this.centrifugoTokens = centrifugoTokens;
    }

    /** Resolves an active hotel's active dining table, requiring a matching QR secret. */
    @Transactional(readOnly = true)
    public ResolvedTable resolveTable(String hotelCode, String tableCode, String qrToken) {
        if (hotels == null || jdbc == null || rls == null) {
            throw new IllegalStateException("Public table resolution is not configured");
        }
        if (hotelCode == null || hotelCode.isBlank() || hotelCode.length() > 64
                || tableCode == null || tableCode.isBlank() || tableCode.length() > 32
                || qrToken == null || qrToken.isBlank() || qrToken.length() > 128
                || qrToken.chars().anyMatch(Character::isISOControl)) {
            throw tableNotFound();
        }
        Hotel hotel = hotels.findByIdAndStatus(hotelCode, "ACTIVE").orElseThrow(PublicTableTokenService::tableNotFound);
        rls.bindHotel(hotel.getId());
        String sql = "SELECT id, table_code, label FROM dining_table WHERE hotel_id = ? AND table_code = ? "
                + "AND qr_token = ? AND active = TRUE";
        List<ResolvedTable> tables = jdbc.query(sql, (rs, row) -> new ResolvedTable(hotel.getId(), rs.getString("id"),
                rs.getString("table_code"), rs.getString("label")), hotel.getId(), tableCode, qrToken);
        return tables.stream().findFirst().orElseThrow(PublicTableTokenService::tableNotFound);
    }

    public String issueTrackingToken(String hotelId, String orderId) {
        return issueTrackingToken(hotelId, orderId, now(), UUID.randomUUID().toString());
    }

    /** Deterministic token issuance for replaying an idempotent order response. */
    public String issueTrackingToken(String hotelId, String orderId, Instant issuedAt, String tokenId) {
        requireIdentifier(hotelId, "hotelId");
        requireIdentifier(orderId, "orderId");
        requireIdentifier(tokenId, "tokenId");
        if (issuedAt == null) throw new IllegalArgumentException("issuedAt is required");
        issuedAt = issuedAt.truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("typ", TOKEN_TYPE);
        claims.put("sub", "guest:" + orderId);
        claims.put("hotel_id", hotelId);
        claims.put("order_id", orderId);
        claims.put("jti", tokenId);
        claims.put("iat", issuedAt.getEpochSecond());
        claims.put("exp", issuedAt.plus(trackingTtl).getEpochSecond());
        return sign(claims);
    }

    /** Returns the hotel claim only when the token is valid for the supplied order. */
    public String hotelIdForTrackingToken(String token, String orderId) {
        if (token == null || orderId == null || token.length() > 2048) return null;
        try {
            Map<String, Object> claims = verify(token);
            Object hotelClaim = claims.get("hotel_id");
            if (!(hotelClaim instanceof String hotelId)
                    || !isValidTrackingToken(token, hotelId, orderId)) return null;
            return hotelId;
        } catch (RuntimeException | GeneralSecurityException | IOException exception) {
            return null;
        }
    }

    public boolean isValidTrackingToken(String token, String hotelId, String orderId) {
        if (token == null || hotelId == null || orderId == null || token.length() > 2048) return false;
        try {
            Map<String, Object> claims = verify(token);
            long issuedAt = number(claims.get("iat"));
            long expiresAt = number(claims.get("exp"));
            long now = now().getEpochSecond();
            return TOKEN_TYPE.equals(claims.get("typ"))
                    && hotelId.equals(claims.get("hotel_id"))
                    && orderId.equals(claims.get("order_id"))
                    && ("guest:" + orderId).equals(claims.get("sub"))
                    && claims.get("jti") instanceof String jti && !jti.isBlank()
                    && issuedAt <= now + 30 && expiresAt > now && expiresAt > issuedAt
                    && expiresAt - issuedAt <= trackingTtl.toSeconds();
        } catch (RuntimeException | GeneralSecurityException | IOException exception) {
            return false;
        }
    }

    /** Issues a Pay-Only split pass bound to the chair's active session lock timestamp (vacate invalidates it). */
    public String issueChairSplitJoinToken(String hotelId, String chairId, String chairCode, Instant sessionLockedAt) {
        requireIdentifier(hotelId, "hotelId");
        requireIdentifier(chairId, "chairId");
        requireIdentifier(chairCode, "chairCode");
        Instant lockedAt = (sessionLockedAt == null ? now() : sessionLockedAt)
                .truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        Instant issuedAt = now();
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("typ", SPLIT_JOIN_TOKEN_TYPE);
        claims.put("sub", "chair_split:" + chairId);
        claims.put("hotel_id", hotelId);
        claims.put("chair_id", chairId);
        claims.put("chair_code", chairCode);
        claims.put("lock_iat", lockedAt.getEpochSecond());
        claims.put("iat", issuedAt.getEpochSecond());
        claims.put("exp", issuedAt.plus(Duration.ofHours(12)).getEpochSecond());
        return sign(claims);
    }

    /** Verifies that a Pay-Only split token is cryptographically valid and still bound to the current chair lock. */
    public boolean isValidChairSplitJoinToken(String token, String hotelId, String chairId,
            Instant currentSessionLockedAt) {
        if (token == null || hotelId == null || chairId == null || currentSessionLockedAt == null
                || token.length() > 2048) {
            return false;
        }
        try {
            Map<String, Object> claims = verify(token);
            long issuedAt = number(claims.get("iat"));
            long expiresAt = number(claims.get("exp"));
            long lockClaim = number(claims.get("lock_iat"));
            long currentLockEpoch = currentSessionLockedAt
                    .truncatedTo(java.time.temporal.ChronoUnit.SECONDS).getEpochSecond();
            long now = now().getEpochSecond();
            return SPLIT_JOIN_TOKEN_TYPE.equals(claims.get("typ"))
                    && hotelId.equals(claims.get("hotel_id"))
                    && chairId.equals(claims.get("chair_id"))
                    && ("chair_split:" + chairId).equals(claims.get("sub"))
                    && lockClaim == currentLockEpoch
                    && issuedAt <= now + 30
                    && expiresAt > now;
        } catch (RuntimeException | GeneralSecurityException | IOException exception) {
            return false;
        }
    }

    /** Hash to persist on pos_order; never store a usable customer bearer token. */
    public String hashTrackingToken(String token) {
        if (token == null || token.isBlank()) throw new IllegalArgumentException("Tracking token is required");
        try {
            return java.util.HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }

    public boolean matchesTrackingTokenHash(String token, String storedHash) {
        if (token == null || storedHash == null || !storedHash.matches("[0-9a-f]{64}")) return false;
        return MessageDigest.isEqual(hashTrackingToken(token).getBytes(StandardCharsets.US_ASCII),
                storedHash.getBytes(StandardCharsets.US_ASCII));
    }

    /** Verifies the signed tracking token for QR orders or chair-scoped Waiter/POS orders. */
    @Transactional(readOnly = true)
    public String verifyOrderTrackingToken(String orderId, String trackingToken) {
        String hotelId = hotelIdForTrackingToken(trackingToken, orderId);
        if (hotelId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired order tracking token");
        }
        if (jdbc == null || rls == null) {
            throw new IllegalStateException("Customer order token verification is not configured");
        }
        rls.bindHotel(hotelId);
        List<TrackedOrderTokenRow> rows = jdbc.query("""
                SELECT order_source, chair_id, tracking_token_hash FROM pos_order
                 WHERE id = ? AND hotel_id = ? AND (order_source = 'QR_CUSTOMER' OR chair_id IS NOT NULL)
                """, (rs, row) -> new TrackedOrderTokenRow(
                rs.getString("order_source"),
                rs.getString("chair_id"),
                rs.getString("tracking_token_hash")), orderId, hotelId);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired order tracking token");
        }
        TrackedOrderTokenRow matched = rows.getFirst();
        if ("QR_CUSTOMER".equals(matched.orderSource())) {
            if (!matchesTrackingTokenHash(trackingToken, matched.trackingTokenHash())) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired order tracking token");
            }
            return hotelId;
        }
        if (matched.chairId() == null || !isChairDerivedTrackingToken(trackingToken, orderId)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired order tracking token");
        }
        return hotelId;
    }

    private boolean isChairDerivedTrackingToken(String token, String orderId) {
        try {
            Map<String, Object> claims = verify(token);
            return ("chair:" + orderId).equals(claims.get("jti"));
        } catch (RuntimeException | GeneralSecurityException | IOException exception) {
            return false;
        }
    }

    private record TrackedOrderTokenRow(String orderSource, String chairId, String trackingTokenHash) {}

    /** The returned JWT is a Centrifugo subscribe token for exactly one guest order channel. */
    public GuestRealtimeToken issueGuestRealtimeToken(String trackingToken, String hotelId, String orderId) {
        if (!isValidTrackingToken(trackingToken, hotelId, orderId)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired order tracking token");
        }
        if (centrifugoTokens != null) {
            CentrifugoTokenService.GuestOrderToken guest = centrifugoTokens.issueGuestOrderCredentials(hotelId, orderId);
            return new GuestRealtimeToken(guest.subscriptionToken(), guest.channel(), guest.expiresAt());
        }
        Instant issuedAt = now();
        Instant expiresAt = issuedAt.plus(realtimeTtl);
        String channel = CentrifugoChannels.orderChannel(hotelId, orderId);
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("sub", "guest:" + orderId);
        claims.put("channel", channel);
        claims.put("iat", issuedAt.getEpochSecond());
        claims.put("exp", expiresAt.getEpochSecond());
        return new GuestRealtimeToken(sign(claims), channel, expiresAt);
    }

    public static String orderChannel(String hotelId, String orderId) {
        requireIdentifier(hotelId, "hotelId");
        requireIdentifier(orderId, "orderId");
        return CentrifugoChannels.orderChannel(hotelId, orderId);
    }

    private Map<String, Object> verify(String token)
            throws GeneralSecurityException, IOException {
        if (secret.length < 32) throw invalidConfiguration();
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3) throw new IllegalArgumentException("Invalid token format");
        Map<String, Object> header = objectMapper.readValue(BASE64_URL_DECODER.decode(parts[0]), CLAIMS_TYPE);
        if (!"HS256".equals(header.get("alg")) || !"JWT".equals(header.get("typ"))) {
            throw new IllegalArgumentException("Unsupported token algorithm");
        }
        byte[] expected = signature(parts[0] + "." + parts[1]);
        byte[] actual = BASE64_URL_DECODER.decode(parts[2]);
        if (!MessageDigest.isEqual(expected, actual)) throw new IllegalArgumentException("Invalid token signature");
        return objectMapper.readValue(BASE64_URL_DECODER.decode(parts[1]), CLAIMS_TYPE);
    }

    private String sign(Map<String, Object> claims) {
        if (secret.length < 32) throw invalidConfiguration();
        try {
            String header = BASE64_URL.encodeToString(objectMapper.writeValueAsBytes(Map.of("alg", "HS256", "typ", "JWT")));
            String payload = BASE64_URL.encodeToString(objectMapper.writeValueAsBytes(claims));
            String signingInput = header + "." + payload;
            return signingInput + "." + BASE64_URL.encodeToString(signature(signingInput));
        } catch (JsonProcessingException | GeneralSecurityException exception) {
            throw new IllegalStateException("Customer token could not be signed", exception);
        }
    }

    private byte[] signature(String input) throws GeneralSecurityException {
        Mac mac = Mac.getInstance(HMAC_ALGORITHM);
        mac.init(new SecretKeySpec(secret, HMAC_ALGORITHM));
        return mac.doFinal(input.getBytes(StandardCharsets.US_ASCII));
    }

    private Instant now() {
        return clock.instant().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
    }

    private static long number(Object value) {
        if (value instanceof Number number) return number.longValue();
        throw new IllegalArgumentException("Invalid token timestamp");
    }

    private static void requireIdentifier(String value, String name) {
        if (value == null || value.isBlank() || value.length() > 96
                || value.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException(name + " must be non-empty, at most 96 characters, and contain no controls");
        }
    }

    private static ResponseStatusException invalidConfiguration() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Public customer token signing is not configured with a strong secret");
    }

    private static ResponseStatusException tableNotFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel or dining table not found");
    }

    public record ResolvedTable(String hotelId, String tableId, String tableCode, String tableLabel) { }
    public record GuestRealtimeToken(String subscriptionToken, String channel, Instant expiresAt) { }
}
