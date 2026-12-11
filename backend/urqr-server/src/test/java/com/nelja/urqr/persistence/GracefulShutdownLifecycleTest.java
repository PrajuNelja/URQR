package com.nelja.urqr.persistence;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.ApplicationListener;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

class GracefulShutdownLifecycleTest {

    private static final CountDownLatch REQUEST_STARTED = new CountDownLatch(1);
    private static final CountDownLatch RELEASE_REQUEST = new CountDownLatch(1);
    private static final CountDownLatch SHUTDOWN_STARTED = new CountDownLatch(1);

    @Test
    void gracefulShutdownCompletesAnInFlightHttpRequestBeforeClosing() throws Exception {
        ConfigurableApplicationContext server = new SpringApplicationBuilder(MinimalServer.class)
                .web(WebApplicationType.SERVLET)
                .run("--spring.config.location=optional:classpath:/graceful-shutdown-test.yml",
                        "--server.port=0", "--server.shutdown=graceful",
                        "--spring.lifecycle.timeout-per-shutdown-phase=5s");
        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            Integer port = server.getEnvironment().getProperty("local.server.port", Integer.class);
            assertNotNull(port, "The test server should bind to a random HTTP port");
            HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
            Future<HttpResponse<String>> request = executor.submit(() -> client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/in-flight"))
                            .timeout(Duration.ofSeconds(10)).GET().build(),
                    HttpResponse.BodyHandlers.ofString()));

            assertTrue(REQUEST_STARTED.await(3, TimeUnit.SECONDS), "The request should enter its handler");
            Future<?> shutdown = executor.submit(server::close);
            assertTrue(SHUTDOWN_STARTED.await(3, TimeUnit.SECONDS), "The application context should begin closing");
            Thread.sleep(100);
            assertFalse(shutdown.isDone(), "Shutdown should wait while the request remains active");
            RELEASE_REQUEST.countDown();

            assertEquals(200, request.get(8, TimeUnit.SECONDS).statusCode());
            assertTrue(shutdown.isDone() || waitForShutdown(shutdown),
                    "Graceful shutdown should finish after the active request completes");
        } finally {
            RELEASE_REQUEST.countDown();
            server.close();
            executor.shutdownNow();
        }
    }

    private static boolean waitForShutdown(Future<?> shutdown) throws Exception {
        shutdown.get(8, TimeUnit.SECONDS);
        return true;
    }

    @SpringBootConfiguration
    @EnableAutoConfiguration(excludeName = {
            "org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration",
            "org.springframework.boot.hibernate.autoconfigure.HibernateJpaAutoConfiguration"
    })
    @Import({InFlightController.class, PermitAllSecurityConfiguration.class})
    static class MinimalServer { }

    @RestController
    static class InFlightController implements ApplicationListener<ContextClosedEvent> {

        @GetMapping("/in-flight")
        String holdRequest() throws InterruptedException {
            REQUEST_STARTED.countDown();
            if (!RELEASE_REQUEST.await(5, TimeUnit.SECONDS)) {
                throw new IllegalStateException("The test did not release the in-flight request");
            }
            return "completed";
        }

        @Override
        public void onApplicationEvent(ContextClosedEvent event) {
            SHUTDOWN_STARTED.countDown();
        }
    }

    static class PermitAllSecurityConfiguration {

        @Bean
        SecurityFilterChain testSecurityFilterChain(HttpSecurity http) throws Exception {
            return http.csrf(csrf -> csrf.disable())
                    .authorizeHttpRequests(authorize -> authorize.anyRequest().permitAll())
                    .build();
        }
    }
}
