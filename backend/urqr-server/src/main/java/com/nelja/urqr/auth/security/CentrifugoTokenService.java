package com.nelja.urqr.auth.security;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.common.realtime.CentrifugoChannels;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.List;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** Issues Centrifugo connection and single-channel subscription JWTs signed with HS256. */
@Service
public class CentrifugoTokenService {

    private static final String HMAC_ALGORITHM = "HmacSHA256";
    private static final Base64.Encoder BASE64_URL = Base64.getUrlEncoder().withoutPadding();

    private final ObjectMapper objectMapper;
    private final String hmacSecret;
    private final Duration tokenTtl;
    private final Clock clock;

    @Autowired
    public CentrifugoTokenService(ObjectMapper objectMapper,
            @Value("${app.centrifugo.token-hmac-secret:}") String hmacSecret,
            @Value("${app.centrifugo.token-ttl-seconds:300}") long tokenTtlSeconds) {
        this(objectMapper, hmacSecret, tokenTtlSeconds, Clock.systemUTC());
    }

    CentrifugoTokenService(ObjectMapper objectMapper, String hmacSecret, long tokenTtlSeconds, Clock clock) {
        if (tokenTtlSeconds < 30 || tokenTtlSeconds > 3600) {
            throw new IllegalArgumentException("CENTRIFUGO_TOKEN_TTL_SECONDS must be from 30 to 3600");
        }
        this.objectMapper = objectMapper;
        this.hmacSecret = hmacSecret == null ? "" : hmacSecret;
        this.tokenTtl = Duration.ofSeconds(tokenTtlSeconds);
        this.clock = clock;
    }

    public TokenPair issueOrderCredentials(String hotelId, String userId) {
        return issueCredentials(hotelId, userId, "CASHIER");
    }

    public TokenPair issueCredentials(String hotelId, String userId, String role) {
        return issueCredentials(hotelId, userId, role, List.of());
    }

    public TokenPair issueCredentials(String hotelId, String userId, String role, List<String> assignedChairCodes) {
        if (hotelId == null || userId == null) {
            throw new IllegalArgumentException("Hotel and user IDs are required for realtime credentials");
        }
        byte[] secret = hmacSecret.getBytes(StandardCharsets.UTF_8);
        if (secret.length < 32) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Centrifugo token signing is not configured with a strong secret");
        }

        Instant issuedAt = clock.instant().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        Instant expiresAt = issuedAt.plus(tokenTtl);
        String subject = userId;
        String normalizedRole = normalizeRole(role);
        boolean waiter = "WAITER".equals(normalizedRole);
        boolean orderAccess = "MANAGER".equals(normalizedRole) || "CASHIER".equals(normalizedRole);
        boolean catalogAccess = orderAccess || waiter || "COOK".equals(normalizedRole);
        boolean kitchenAccess = "MANAGER".equals(normalizedRole) || "COOK".equals(normalizedRole);
        String ordersChannel = orderAccess ? CentrifugoChannels.orders(hotelId) : null;
        String catalogChannel = catalogAccess ? CentrifugoChannels.catalog(hotelId) : null;
        String kitchenChannel = kitchenAccess ? CentrifugoChannels.kitchen(hotelId) : null;
        List<ChairSubscription> chairSubscriptions = waiter && assignedChairCodes != null
                ? assignedChairCodes.stream().distinct().sorted().map(chairCode -> {
                    String channel = CentrifugoChannels.chair(hotelId, chairCode);
                    return new ChairSubscription(chairCode,
                            signSubscription(subject, channel, issuedAt, expiresAt, secret), channel);
                }).toList()
                : List.of();

        Map<String, Object> connectionClaims = new LinkedHashMap<>();
        connectionClaims.put("sub", subject);
        connectionClaims.put("hotel_id", hotelId.toString());
        connectionClaims.put("iat", issuedAt.getEpochSecond());
        connectionClaims.put("exp", expiresAt.getEpochSecond());

        return new TokenPair(sign(connectionClaims, secret),
                ordersChannel == null ? null : signSubscription(subject, ordersChannel, issuedAt, expiresAt, secret),
                ordersChannel,
                catalogChannel == null ? null : signSubscription(subject, catalogChannel, issuedAt, expiresAt, secret),
                catalogChannel,
                kitchenChannel == null ? null : signSubscription(subject, kitchenChannel, issuedAt, expiresAt, secret),
                kitchenChannel, expiresAt, chairSubscriptions);
    }

    /** Issues a read-only subscription credential for one verified customer order channel. */
    public GuestOrderToken issueGuestOrderCredentials(String hotelId, String orderId) {
        if (hotelId == null || hotelId.isBlank() || hotelId.length() > 64
                || orderId == null || orderId.isBlank() || orderId.length() > 96
                || hotelId.chars().anyMatch(Character::isISOControl)
                || orderId.chars().anyMatch(Character::isISOControl)) {
            throw new IllegalArgumentException("Hotel and order IDs are required for guest realtime credentials");
        }
        byte[] secret = hmacSecret.getBytes(StandardCharsets.UTF_8);
        if (secret.length < 32) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Centrifugo token signing is not configured with a strong secret");
        }
        Instant issuedAt = clock.instant().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        Instant expiresAt = issuedAt.plus(tokenTtl);
        String channel = CentrifugoChannels.orderChannel(hotelId, orderId);
        String subject = "guest:" + orderId;
        Map<String, Object> connectionClaims = new LinkedHashMap<>();
        connectionClaims.put("sub", subject);
        connectionClaims.put("hotel_id", hotelId);
        connectionClaims.put("iat", issuedAt.getEpochSecond());
        connectionClaims.put("exp", expiresAt.getEpochSecond());
        return new GuestOrderToken(
                sign(connectionClaims, secret),
                signSubscription(subject, channel, issuedAt, expiresAt, secret),
                channel, expiresAt);
    }

    public static String ordersChannel(String hotelId) {

        return CentrifugoChannels.orders(hotelId);
    }

    public static String catalogChannel(String hotelId) {
        return CentrifugoChannels.catalog(hotelId);
    }

    public static String kitchenChannel(String hotelId) {
        return CentrifugoChannels.kitchen(hotelId);
    }

    private static String normalizeRole(String role) {
        // Older controller callers may not supply a role; keep their historical cashier scope.
        if (role == null || role.isBlank()) {
            return "CASHIER";
        }
        String normalized = role.trim().toUpperCase(Locale.ROOT);
        return normalized.startsWith("ROLE_") ? normalized.substring("ROLE_".length()) : normalized;
    }

    private String signSubscription(String subject, String channel, Instant issuedAt, Instant expiresAt,
            byte[] secret) {
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("sub", subject);
        claims.put("channel", channel);
        claims.put("iat", issuedAt.getEpochSecond());
        claims.put("exp", expiresAt.getEpochSecond());
        return sign(claims, secret);
    }

    private String sign(Map<String, Object> claims, byte[] secret) {
        try {
            String header = BASE64_URL.encodeToString(objectMapper.writeValueAsBytes(
                    Map.of("alg", "HS256", "typ", "JWT")));
            String payload = BASE64_URL.encodeToString(objectMapper.writeValueAsBytes(claims));
            String signingInput = header + "." + payload;
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(secret, HMAC_ALGORITHM));
            String signature = BASE64_URL.encodeToString(mac.doFinal(signingInput.getBytes(StandardCharsets.US_ASCII)));
            return signingInput + "." + signature;
        } catch (JsonProcessingException | GeneralSecurityException exception) {
            throw new IllegalStateException("Centrifugo token could not be signed", exception);
        }
    }

    public record TokenPair(String connectionToken, String subscriptionToken, String channel,
            String catalogSubscriptionToken, String catalogChannel, String kitchenSubscriptionToken,
            String kitchenChannel, Instant expiresAt, List<ChairSubscription> chairSubscriptions) {
        public TokenPair(String connectionToken, String subscriptionToken, String channel,
                String catalogSubscriptionToken, String catalogChannel, String kitchenSubscriptionToken,
                String kitchenChannel, Instant expiresAt) {
            this(connectionToken, subscriptionToken, channel, catalogSubscriptionToken, catalogChannel,
                    kitchenSubscriptionToken, kitchenChannel, expiresAt, List.of());
        }
    }

    public record ChairSubscription(String chairCode, String subscriptionToken, String channel) { }

    public record GuestOrderToken(String connectionToken, String subscriptionToken, String channel,
            Instant expiresAt) { }
}
