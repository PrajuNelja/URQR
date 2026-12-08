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
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Applies shared Redis-backed request limits to the unauthenticated customer API. */
@Component
public class PublicApiRateLimitFilter extends OncePerRequestFilter {

    private static final String PREFIX = "urqr:public:rate:";
    private static final Pattern TABLE_PATH = Pattern.compile(
            "^/api/v1/public/h/([^/]+)/t/([^/]+)/orders$");
    private static final DefaultRedisScript<Long> INCREMENT_WINDOW = new DefaultRedisScript<>(
            "local count = redis.call('incr', KEYS[1]); "
                    + "if count == 1 then redis.call('expire', KEYS[1], ARGV[1]); end; "
                    + "return count",
            Long.class);

    private final StringRedisTemplate redis;
    private final int ipLimit;
    private final int tableLimit;
    private final Duration window;

    public PublicApiRateLimitFilter(StringRedisTemplate redis,
            @Value("${app.security.public-api.ip-limit-per-minute:120}") int ipLimit,
            @Value("${app.security.public-api.table-limit-per-minute:30}") int tableLimit,
            @Value("${app.security.public-api.rate-window-seconds:60}") long windowSeconds) {
        if (ipLimit < 1 || tableLimit < 1 || windowSeconds < 1 || windowSeconds > 3600) {
            throw new IllegalArgumentException("Public API rate limits and window must be positive and bounded");
        }
        this.redis = redis;
        this.ipLimit = ipLimit;
        this.tableLimit = tableLimit;
        this.window = Duration.ofSeconds(windowSeconds);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !"POST".equalsIgnoreCase(request.getMethod())
                || !TABLE_PATH.matcher(request.getRequestURI().substring(request.getContextPath().length())).matches();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain chain) throws ServletException, IOException {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        try {
            String ip = request.getRemoteAddr();
            if (ip == null || ip.isBlank() || !withinLimit("ip", ip, ipLimit)) {
                reject(response, request, HttpStatus.TOO_MANY_REQUESTS, "PUBLIC_RATE_LIMITED",
                        "The public API request limit was exceeded");
                return;
            }

            Matcher tablePath = TABLE_PATH.matcher(path);
            if (tablePath.matches()) {
                String tableKey = tablePath.group(1) + ":" + tablePath.group(2);
                if (!withinLimit("table", tableKey, tableLimit)) {
                    reject(response, request, HttpStatus.TOO_MANY_REQUESTS, "TABLE_RATE_LIMITED",
                            "The table request limit was exceeded");
                    return;
                }
            }
        } catch (DataAccessException exception) {
            logger.error("Redis unavailable while enforcing the public API rate limit", exception);
            reject(response, request, HttpStatus.SERVICE_UNAVAILABLE, "PUBLIC_RATE_LIMIT_UNAVAILABLE",
                    "The public API is temporarily unavailable");
            return;
        }
        chain.doFilter(request, response);
    }

    private boolean withinLimit(String dimension, String identity, int limit) {
        String key = PREFIX + dimension + ":" + digest(identity);
        Long count = redis.execute(INCREMENT_WINDOW, List.of(key), Long.toString(window.toSeconds()));
        return count != null && count <= limit;
    }

    private static String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }

    private static void reject(HttpServletResponse response, HttpServletRequest request, HttpStatus status,
            String code, String message) throws IOException {
        response.setStatus(status.value());
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setHeader("Retry-After", "60");
        String correlationId = (String) request.getAttribute(RequestIdFilter.ATTRIBUTE);
        response.getWriter().write("{\"status\":" + status.value() + ",\"code\":\"" + code
                + "\",\"message\":\"" + message + "\",\"correlationId\":"
                + (correlationId == null ? "null" : "\"" + correlationId + "\"") + "}");
    }
}
