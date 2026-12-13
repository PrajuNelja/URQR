package com.nelja.urqr.billing.outbox;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.health.contributor.Status;

class CentrifugoHealthIndicatorTest {

    @Test
    void reportsUpWhenAdminHealthReturns200() throws Exception {
        try (TestServer server = new TestServer(200)) {
            CentrifugoHealthIndicator indicator = new CentrifugoHealthIndicator(
                    "http://127.0.0.1:8000/api", server.baseUrl(), Duration.ofSeconds(2));

            assertThat(indicator.health().getStatus()).isEqualTo(Status.UP);
        }
    }

    @Test
    void reportsDownWhenAdminHealthReturns5xx() throws Exception {
        try (TestServer server = new TestServer(503)) {
            CentrifugoHealthIndicator indicator = new CentrifugoHealthIndicator(
                    "http://127.0.0.1:8000/api", server.baseUrl(), Duration.ofSeconds(2));

            assertThat(indicator.health().getStatus()).isEqualTo(Status.DOWN);
        }
    }

    @Test
    void reportsDownWhenAdminHealthIsUnreachable() throws Exception {
        String baseUrl;
        try (TestServer server = new TestServer(200)) {
            baseUrl = server.baseUrl();
        }

        CentrifugoHealthIndicator indicator = new CentrifugoHealthIndicator(
                "http://127.0.0.1:8000/api", baseUrl, Duration.ofMillis(500));

        assertThat(indicator.health().getStatus()).isEqualTo(Status.DOWN);
    }

    @Test
    void derivesAdminHealthUrlFromApiUrlAndHonorsOverride() {
        assertThat(CentrifugoHealthIndicator.resolveHealthUri("http://centrifugo:8000/api", ""))
                .isEqualTo(URI.create("http://centrifugo:9000/health"));
        assertThat(CentrifugoHealthIndicator.resolveHealthUri(
                "http://centrifugo:8000/api", "http://centrifugo-admin:9000"))
                .isEqualTo(URI.create("http://centrifugo-admin:9000/health"));
    }

    private static final class TestServer implements AutoCloseable {
        private final HttpServer server;

        private TestServer(int status) throws Exception {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/health", exchange -> {
                byte[] body = "{}".getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(status, body.length);
                exchange.getResponseBody().write(body);
                exchange.close();
            });
            server.start();
        }

        private String baseUrl() {
            return "http://127.0.0.1:" + server.getAddress().getPort();
        }

        @Override
        public void close() {
            server.stop(0);
        }
    }
}
