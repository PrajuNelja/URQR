package com.nelja.urqr.auth.security;

import com.nelja.urqr.common.exception.RequestIdFilter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataRetrievalFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Redis-backed per-IP limits for unauthenticated public endpoints and staff login. */
@Component
public class PublicRateLimitFilter extends OncePerRequestFilter {

    private static final String KEY_PREFIX = "urqr:request-limit:v1:";
    private static final String PUBLIC_PATH_PREFIX = "/api/v1/public/";
    private static final String LOGIN_PATH = "/api/v1/auth/login";
    private static final String PLATFORM_LOGIN_PATH = "/api/v1/platform/auth/login";
    private static final Pattern NUMERIC_IP = Pattern.compile("[0-9a-fA-F:.]{1,64}");
    private static final DefaultRedisScript<Long> INCREMENT_WINDOW = new DefaultRedisScript<>(
            "local count = redis.call('INCR', KEYS[1]); "
                    + "if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; "
                    + "return count",
            Long.class);

    private final StringRedisTemplate redis;
    private final int publicLimit;
    private final int loginLimit;
    private final long windowSeconds;
    private final boolean failOpen;
    private final boolean trustForwardedFor;

    public PublicRateLimitFilter(
            StringRedisTemplate redis,
            @Value("${app.security.rate-limit.public-per-minute:2000}") int publicLimit,
            @Value("${app.security.rate-limit.login-per-minute:15}") int loginLimit,
            @Value("${app.security.rate-limit.window-seconds:60}") long windowSeconds,
            @Value("${app.security.rate-limit.fail-open:true}") boolean failOpen,
            @Value("${app.security.rate-limit.trust-forwarded-for:false}") boolean trustForwardedFor) {
        if (publicLimit < 1 || loginLimit < 1 || windowSeconds < 1 || windowSeconds > 3600) {
            throw new IllegalArgumentException("Rate-limit thresholds and window must be positive and bounded");
        }
        this.redis = redis;
        this.publicLimit = publicLimit;
        this.loginLimit = loginLimit;
        this.windowSeconds = windowSeconds;
        this.failOpen = failOpen;
        this.trustForwardedFor = trustForwardedFor;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        String path = path(request);
        return !(path.equals("/api/v1/public") || path.startsWith(PUBLIC_PATH_PREFIX)
                || (isLoginPath(path) && "POST".equalsIgnoreCase(request.getMethod())));
    }

    private static boolean isLoginPath(String path) {
        return LOGIN_PATH.equals(path) || PLATFORM_LOGIN_PATH.equals(path);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String path = path(request);
        boolean login = isLoginPath(path);
        int limit = login ? loginLimit : publicLimit;
        boolean readMethod = "GET".equalsIgnoreCase(request.getMethod())
                || "HEAD".equalsIgnoreCase(request.getMethod());
        // Separate public GET polling from public mutations so background status checks cannot starve Place Order / Payment.
        String dimension = PLATFORM_LOGIN_PATH.equals(path)
                ? "platform_login"
                : LOGIN_PATH.equals(path)
                        ? "login"
                        : readMethod ? "public_read" : "public_write";
        String redisKey = KEY_PREFIX + dimension + ":" + hash(clientIp(request));

        try {
            Long count = redis.execute(INCREMENT_WINDOW, List.of(redisKey), Long.toString(windowSeconds));
            if (count == null) {
                throw new DataRetrievalFailureException("Redis returned no rate-limit counter value");
            }
            response.setHeader("X-RateLimit-Limit", Integer.toString(limit));
            response.setHeader("X-RateLimit-Remaining", Long.toString(Math.max(0L, (long) limit - count)));
            if (count > limit) {
                reject(response, request, HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED",
                        "The request limit was exceeded", true);
                return;
            }
        } catch (DataAccessException exception) {
            if (failOpen) {
                logger.warn("Redis unavailable; allowing request because rate-limit fail-open is enabled", exception);
                chain.doFilter(request, response);
                return;
            }
            logger.error("Redis unavailable while enforcing request limits", exception);
            reject(response, request, HttpStatus.SERVICE_UNAVAILABLE, "RATE_LIMIT_UNAVAILABLE",
                    "The service is temporarily unavailable", false);
            return;
        }
        chain.doFilter(request, response);
    }

    private String clientIp(HttpServletRequest request) {
        if (trustForwardedFor) {
            String forwardedFor = request.getHeader("X-Forwarded-For");
            if (forwardedFor != null && !forwardedFor.isBlank()) {
                String candidate = forwardedFor.split(",", 2)[0].trim();
                if (NUMERIC_IP.matcher(candidate).matches()) {
                    return candidate.toLowerCase(java.util.Locale.ROOT);
                }
            }
        }
        String remoteAddress = request.getRemoteAddr();
        return remoteAddress == null || remoteAddress.isBlank() ? "unknown" : remoteAddress;
    }

    private static String path(HttpServletRequest request) {
        return request.getRequestURI().substring(request.getContextPath().length());
    }

    private static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }

    private void reject(HttpServletResponse response, HttpServletRequest request, HttpStatus status,
            String code, String message, boolean retryableRateLimit) throws IOException {
        response.setStatus(status.value());
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        if (retryableRateLimit) {
            response.setHeader("Retry-After", Long.toString(windowSeconds));
        }
        String correlationId = (String) request.getAttribute(RequestIdFilter.ATTRIBUTE);
        response.getWriter().write("{\"status\":" + status.value() + ",\"code\":\"" + code
                + "\",\"message\":\"" + message + "\",\"correlationId\":"
                + (correlationId == null ? "null" : "\"" + correlationId + "\"") + "}");
    }
}
