package com.nelja.urqr.billing.outbox;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

/** Reports Centrifugo admin-server reachability through Spring Boot Actuator. */
@Component
public class CentrifugoHealthIndicator implements HealthIndicator {

    private final HttpClient client;
    private final URI healthUri;
    private final Duration timeout;

    @Autowired
    public CentrifugoHealthIndicator(
            @Value("${app.centrifugo.api-url:}") String apiUrl,
            @Value("${app.centrifugo.admin-url:}") String adminUrl) {
        this(apiUrl, adminUrl, Duration.ofSeconds(2));
    }

    CentrifugoHealthIndicator(String apiUrl, String adminUrl, Duration timeout) {
        this.timeout = timeout;
        this.client = HttpClient.newBuilder().connectTimeout(timeout).build();
        this.healthUri = resolveHealthUri(apiUrl, adminUrl);
    }

    @Override
    public Health health() {
        if (healthUri == null) {
            return Health.unknown().withDetail("reason", "Centrifugo health URL is not configured").build();
        }
        try {
            HttpRequest request = HttpRequest.newBuilder(healthUri)
                    .timeout(timeout)
                    .GET()
                    .build();
            HttpResponse<Void> response = client.send(request, HttpResponse.BodyHandlers.discarding());
            if (response.statusCode() == 200) {
                return Health.up().withDetail("httpStatus", response.statusCode()).build();
            }
            return Health.down().withDetail("httpStatus", response.statusCode()).build();
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            return Health.down(exception).build();
        } catch (Exception exception) {
            return Health.down().withDetail("error", exception.getClass().getSimpleName()).build();
        }
    }

    static URI resolveHealthUri(String apiUrl, String adminUrl) {
        try {
            if (adminUrl != null && !adminUrl.isBlank()) {
                URI uri = parseUri(adminUrl.trim());
                if (uri == null || uri.getHost() == null) return null;
                String path = uri.getPath() == null ? "" : uri.getPath();
                if (path.isBlank() || "/".equals(path)) {
                    path = "/health";
                } else if (!path.endsWith("/health")) {
                    path = path.endsWith("/") ? path + "health" : path + "/health";
                }
                return new URI(uri.getScheme(), uri.getUserInfo(), uri.getHost(), uri.getPort(), path, null, null);
            }

            String effectiveApiUrl = apiUrl == null || apiUrl.isBlank()
                    ? "http://localhost:8000/api" : apiUrl.trim();
            URI uri = parseUri(effectiveApiUrl);
            if (uri == null || uri.getHost() == null) return null;
            String scheme = uri.getScheme() == null || uri.getScheme().isBlank() ? "http" : uri.getScheme();
            return new URI(scheme, uri.getUserInfo(), uri.getHost(), 9000, "/health", null, null);
        } catch (Exception exception) {
            return null;
        }
    }

    private static URI parseUri(String value) {
        try {
            URI uri = URI.create(value);
            if (uri.getHost() != null) return uri;
            return URI.create("http://" + value);
        } catch (Exception exception) {
            return null;
        }
    }
}
