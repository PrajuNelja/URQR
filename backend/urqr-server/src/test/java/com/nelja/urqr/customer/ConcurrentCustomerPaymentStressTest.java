package com.nelja.urqr.customer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.IntFunction;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Multi-threaded 100-chair concurrency stress test covering customer ordering, kitchen delivery,
 * self-pay UPI/Card (plus method switching), and waiter Cash/UPI/Card settlement under full load.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers(disabledWithoutDocker = true)
class ConcurrentCustomerPaymentStressTest {
    private static final int CHAIR_COUNT = 100;
    private static final String PLATFORM_USERNAME = "stress100-platform";
    private static final String PLATFORM_PASSWORD = "temporary-platform-password";
    private static final String APP_PASSWORD = "temporary-app-password";
    private static final String PAYMENT_WEBHOOK_SECRET = "stress-100-webhook-secret-at-least-32-bytes";
    private static final KeyPair JWT_KEYS = generateKeyPair();

    @Container
    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:18.7-alpine")
            .withDatabaseName("urqr")
            .withUsername("urqr")
            .withPassword("temporary-migration-password");

    @Container
    private static final GenericContainer<?> REDIS = new GenericContainer<>("redis:8.2.11-alpine")
            .withExposedPorts(6379);

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("DB_URL", POSTGRES::getJdbcUrl);
        registry.add("DB_MIGRATION_USER", POSTGRES::getUsername);
        registry.add("DB_MIGRATION_PASSWORD", POSTGRES::getPassword);
        registry.add("APP_DB_USER", () -> "urqr_app");
        registry.add("APP_DB_PASSWORD", () -> APP_PASSWORD);
        registry.add("JWT_PRIVATE_KEY", () -> encode(JWT_KEYS.getPrivate().getEncoded()));
        registry.add("JWT_PUBLIC_KEY", () -> encode(JWT_KEYS.getPublic().getEncoded()));
        registry.add("CENTRIFUGO_TOKEN_SECRET", () -> "stress-100-centrifugo-token-secret-2026-strong");
        registry.add("PLATFORM_ADMIN_USERNAME", () -> PLATFORM_USERNAME);
        registry.add("PLATFORM_ADMIN_PASSWORD", () -> PLATFORM_PASSWORD);
        registry.add("PAYMENT_WEBHOOK_SECRET", () -> PAYMENT_WEBHOOK_SECRET);
        registry.add("REDIS_URL", () -> "redis://" + REDIS.getHost() + ":" + REDIS.getMappedPort(6379) + "/0");
        registry.add("CENTRIFUGO_API_URL", () -> "http://127.0.0.1:1/api");
        registry.add("CENTRIFUGO_API_KEY", () -> "unused-in-this-test");
        registry.add("OUTBOX_ENABLED", () -> "false");
    }

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private ObjectMapper objectMapper;

    private final HttpClient http = HttpClient.newBuilder().build();

    @Test
    void hundredConcurrentChairsCompleteSelfPayAndWaiterMixesWithZeroFailures() throws Exception {
        URI base = URI.create("http://127.0.0.1:" + port);
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String platformToken = postJson(base, "/api/v1/platform/auth/login", null,
                Map.of("username", PLATFORM_USERNAME, "password", PLATFORM_PASSWORD), 200)
                .path("accessToken").asText();

        String managerUsername = "stress-mgr-" + suffix + "@example.test";
        String managerPassword = "ManagerPassword@123";
        JsonNode provisioned = postJson(base, "/api/v1/platform/hotels", platformToken, Map.of(
                "hotelName", "Stress 100 Hotel " + suffix,
                "currency", "INR",
                "timezone", "Asia/Kolkata",
                "dayCutoff", "04:00:00",
                "receiptDetails", Map.of(),
                "managerUsername", managerUsername,
                "managerPassword", managerPassword,
                "countryCode", "IN",
                "stateCode", "KA"), 201);
        String hotelId = provisioned.path("hotelId").asText();

        String managerToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", managerUsername, "password", managerPassword), 200)
                .path("accessToken").asText();

        JsonNode cookRole = postJson(base, "/api/v1/roles", managerToken, Map.of("name", "COOK"), 200);
        String cookUsername = "stress-cook-" + suffix + "@example.test";
        String cookPassword = "CookPassword#2026";
        postJson(base, "/api/v1/users", managerToken,
                Map.of("username", cookUsername, "password", cookPassword, "roleId", cookRole.path("id").asText()),
                201);
        String cookToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", cookUsername, "password", cookPassword), 200)
                .path("accessToken").asText();

        JsonNode waiterRole = postJson(base, "/api/v1/roles", managerToken, Map.of("name", "WAITER"), 200);
        String waiterUsername = "stress-waiter-" + suffix + "@example.test";
        String waiterPassword = "WaiterPassword#2026";
        String waiterUserId = postJson(base, "/api/v1/users", managerToken,
                Map.of("username", waiterUsername, "password", waiterPassword, "roleId", waiterRole.path("id").asText()),
                201).path("id").asText();
        String waiterToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", waiterUsername, "password", waiterPassword), 200)
                .path("accessToken").asText();

        String categoryId = postJson(base, "/api/v1/menu/categories", managerToken,
                Map.of("name", "Stress Mains " + suffix), 200).path("id").asText();
        String biryaniId = postJson(base, "/api/v1/menu/items", managerToken, Map.of(
                "categoryId", categoryId,
                "name", "Stress Biryani " + suffix,
                "price", new BigDecimal("100.00"),
                "discountPercent", BigDecimal.ZERO,
                "cgstRate", new BigDecimal("2.50"),
                "sgstRate", new BigDecimal("2.50"),
                "vatRate", BigDecimal.ZERO), 200).path("id").asText();
        String kebabId = postJson(base, "/api/v1/menu/items", managerToken, Map.of(
                "categoryId", categoryId,
                "name", "Stress Kebab " + suffix,
                "price", new BigDecimal("200.00"),
                "discountPercent", BigDecimal.ZERO,
                "cgstRate", new BigDecimal("2.50"),
                "sgstRate", new BigDecimal("2.50"),
                "vatRate", BigDecimal.ZERO), 200).path("id").asText();

        postJson(base, "/api/v1/hotel/chair-code", managerToken, Map.of("chairCode", "STR"), 200);
        JsonNode createdChairs = postJson(base, "/api/v1/chairs/bulk", managerToken,
                Map.of("section", "A", "firstNumber", 1, "lastNumber", CHAIR_COUNT), 201);
        assertEquals(CHAIR_COUNT, createdChairs.size());

        List<ChairTarget> chairs = new ArrayList<>(CHAIR_COUNT);
        for (int i = 0; i < createdChairs.size(); i++) {
            JsonNode chair = createdChairs.get(i);
            String chairCode = chair.path("chairCode").asText();
            String qrUrl = chair.path("qrUrl").asText();
            int tokenIdx = qrUrl.indexOf("?t=");
            assertTrue(tokenIdx > 0, qrUrl);
            chairs.add(new ChairTarget(i, chairCode, qrUrl.substring(tokenIdx + 3)));
        }
        postJson(base, "/api/v1/chairs/assignments", managerToken,
                Map.of("fromChairCode", chairs.get(0).chairCode(),
                        "toChairCode", chairs.get(CHAIR_COUNT - 1).chairCode(),
                        "waiterId", waiterUserId),
                200);

        ExecutorService pool = Executors.newFixedThreadPool(CHAIR_COUNT);
        try {
            // Round 1: 100 concurrent Self-Pay UPI checkouts
            runSelfPayRound(base, pool, hotelId, chairs, biryaniId, kebabId, cookToken, waiterToken,
                    i -> "UPI", false);

            // Round 2: 100 concurrent Self-Pay Card checkouts (including UPI->Card switches)
            runSelfPayRound(base, pool, hotelId, chairs, biryaniId, kebabId, cookToken, waiterToken,
                    i -> "CARD", true);

            // Round 3: 50% Self-Pay UPI + 50% Self-Pay Card concurrently across 100 chairs
            runSelfPayRound(base, pool, hotelId, chairs, biryaniId, kebabId, cookToken, waiterToken,
                    i -> i < 50 ? "UPI" : "CARD", false);

            // Round 4: 100 concurrent Pay-via-Waiter mix (Cash / UPI / Card)
            postJson(base, "/api/v1/cashier-shifts", waiterToken,
                    Map.of("drawerCode", "MAIN", "openingFloat", 100), 200);
            runWaiterPayRound(base, pool, hotelId, chairs, biryaniId, kebabId, cookToken, waiterToken,
                    i -> i % 3 == 0 ? "CASH" : (i % 3 == 1 ? "UPI" : "CARD"));
        } finally {
            pool.shutdownNow();
        }
    }

    private void runSelfPayRound(URI base, ExecutorService pool, String hotelId, List<ChairTarget> chairs,
            String biryaniId, String kebabId, String cookToken, String waiterToken,
            IntFunction<String> methodByChair, boolean switchUpiToCardFirst) throws Exception {
        List<OrderReceipt> orders = placeServeAllChairs(
                base, pool, chairs, biryaniId, kebabId, cookToken, waiterToken);

        List<String> failures = Collections.synchronizedList(new ArrayList<>());
        runBarrierTasks(pool, CHAIR_COUNT, idx -> {
            ChairTarget chair = chairs.get(idx);
            OrderReceipt order = orders.get(idx);
            String finalMethod = methodByChair.apply(idx);

            if (switchUpiToCardFirst) {
                JsonNode initialIntent = createPaymentIntent(
                        base, order.orderId(), order.trackingToken(), "UPI", "sw-upi-" + idx + "-" + UUID.randomUUID());
                assertEquals(order.expectedPaise(), initialIntent.path("amountPaise").asLong());
            }

            JsonNode intent = createPaymentIntent(
                    base, order.orderId(), order.trackingToken(), finalMethod,
                    "sp-" + finalMethod + "-" + idx + "-" + UUID.randomUUID());
            if (intent.path("amountPaise").asLong() != order.expectedPaise()) {
                failures.add(chair.chairCode() + " intent paise mismatch: " + intent.path("amountPaise").asLong());
            }

            String webhookBody = objectMapper.writeValueAsString(Map.of(
                    "event", "CAPTURED",
                    "intentId", intent.path("intentId").asText(),
                    "orderId", order.orderId(),
                    "providerPaymentId", "prov-" + finalMethod + "-" + UUID.randomUUID(),
                    "amountPaise", order.expectedPaise()));
            HttpResponse<String> hookRes = postWebhook(base, webhookBody, signWebhook(webhookBody));
            if (hookRes.statusCode() != 200) {
                failures.add(chair.chairCode() + " webhook status=" + hookRes.statusCode() + " body=" + hookRes.body());
            }

            JsonNode tracked = getJson(base,
                    "/api/v1/public/orders/" + order.orderId() + "?token=" + order.trackingToken(), null);
            if (!"PAID".equals(tracked.path("paymentStatus").asText())
                    || !finalMethod.equals(tracked.path("paymentMethod").asText())
                    || tracked.path("totalPaise").asLong() != order.expectedPaise()) {
                failures.add(chair.chairCode() + " tracked state mismatch: " + tracked);
            }
            vacateChair(base, chair.chairCode(), waiterToken);
            return null;
        });

        assertEquals(List.of(), failures, "Self-pay round failures: " + failures);
        assertPersistedExactPayments(hotelId, orders, methodByChair);
    }

    private void runWaiterPayRound(URI base, ExecutorService pool, String hotelId, List<ChairTarget> chairs,
            String biryaniId, String kebabId, String cookToken, String waiterToken,
            IntFunction<String> methodByChair) throws Exception {
        List<OrderReceipt> orders = placeServeAllChairs(
                base, pool, chairs, biryaniId, kebabId, cookToken, waiterToken);

        List<String> failures = Collections.synchronizedList(new ArrayList<>());
        runBarrierTasks(pool, CHAIR_COUNT, idx -> {
            ChairTarget chair = chairs.get(idx);
            OrderReceipt order = orders.get(idx);
            String method = methodByChair.apply(idx);

            JsonNode call = postJson(base,
                    "/api/v1/public/c/" + chair.chairCode() + "/service-requests?t=" + chair.qrSecret(), null,
                    Map.of("requestType", "BILL_SETTLEMENT", "message", "Pay via Waiter requested"), 201);
            if (call.path("id").asText().isBlank()) {
                failures.add(chair.chairCode() + " missing service request id");
            }

            putJson(base, "/api/v1/orders/waiter-payment-selection", waiterToken,
                    Map.of("orderIds", List.of(order.orderId()), "method", method), 200);

            JsonNode customerSynced = getJson(base,
                    "/api/v1/public/orders/" + order.orderId() + "?token=" + order.trackingToken(), null);
            if (!method.equals(customerSynced.path("waiterPaymentMode").asText())
                    || customerSynced.path("waiterPaymentAmountPaise").asLong() != order.expectedPaise()) {
                failures.add(chair.chairCode() + " waiter selection sync mismatch: " + customerSynced);
            }

            BigDecimal expectedAmount = BigDecimal.valueOf(order.expectedPaise(), 2);
            JsonNode settled = postJson(base, "/api/v1/orders/" + order.orderId() + "/payments", waiterToken,
                    Map.of("method", method, "amount", expectedAmount,
                            "referenceNo", "STRESS-" + method + "-" + idx), 201);
            if (!"PAID".equals(settled.path("paymentStatus").asText())
                    || !method.equals(settled.path("method").asText())) {
                failures.add(chair.chairCode() + " settlement mismatch: " + settled);
            }

            vacateChair(base, chair.chairCode(), waiterToken);
            return null;
        });

        assertEquals(List.of(), failures, "Waiter-pay round failures: " + failures);
        assertPersistedExactPayments(hotelId, orders, methodByChair);
    }

    private List<OrderReceipt> placeServeAllChairs(URI base, ExecutorService pool, List<ChairTarget> chairs,
            String biryaniId, String kebabId, String cookToken, String waiterToken) throws Exception {
        List<OrderReceipt> orders = runBarrierTasks(pool, CHAIR_COUNT, idx -> {
            ChairTarget chair = chairs.get(idx);
            boolean useKebab = idx % 2 == 1;
            int qty = (idx % 3) + 1;
            String itemId = useKebab ? kebabId : biryaniId;
            long expectedPaise = (useKebab ? 21000L : 10500L) * qty;

            JsonNode created = postJson(base,
                    "/api/v1/public/c/" + chair.chairCode() + "/orders?t=" + chair.qrSecret(),
                    null,
                    Map.of("customerName", "Customer " + chair.chairCode(),
                            "items", List.of(Map.of("menuItemId", itemId, "quantity", qty))),
                    201);
            long actualPaise = created.path("totalPaise").asLong();
            assertEquals(expectedPaise, actualPaise, "Order total mismatch for " + chair.chairCode());

            String orderId = created.path("orderId").asText();
            String trackingToken = created.path("trackingToken").asText();
            String chairSessionToken = created.path("chairSessionToken").asText();

            JsonNode orderDetail = getJson(base, "/api/v1/orders/" + orderId, waiterToken);
            patchJson(base, "/api/v1/kitchen/orders/" + orderId + "/status", cookToken,
                    Map.of("kitchenStatus", "PREPARING"), 200);
            patchJson(base, "/api/v1/kitchen/orders/" + orderId + "/status", cookToken,
                    Map.of("kitchenStatus", "READY"), 200);
            for (JsonNode itemNode : orderDetail.path("items")) {
                patchJson(base,
                        "/api/v1/kitchen/orders/" + orderId + "/items/" + itemNode.path("id").asText() + "/status",
                        waiterToken, Map.of("kitchenStatus", "SERVED"), 200);
            }

            HttpResponse<String> activeRes = http.send(HttpRequest.newBuilder(base.resolve(
                    "/api/v1/public/c/" + chair.chairCode() + "/active-orders?t=" + chair.qrSecret()))
                    .header("X-Chair-Session", chairSessionToken)
                    .GET().build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(200, activeRes.statusCode(), activeRes.body());
            JsonNode active = objectMapper.readTree(activeRes.body());
            assertEquals(1, active.path("orders").size(), "Active order count mismatch for " + chair.chairCode());
            assertEquals(orderId, active.path("orders").get(0).path("orderId").asText());

            return new OrderReceipt(idx, chair.chairCode(), orderId, trackingToken, expectedPaise);
        });

        Set<String> uniqueOrderIds = ConcurrentHashMap.newKeySet();
        for (OrderReceipt receipt : orders) {
            assertTrue(uniqueOrderIds.add(receipt.orderId()), "Duplicate orderId generated: " + receipt.orderId());
        }
        assertEquals(CHAIR_COUNT, uniqueOrderIds.size());
        return orders;
    }

    private void assertPersistedExactPayments(String hotelId, List<OrderReceipt> orders,
            IntFunction<String> methodByChair) throws Exception {
        try (var connection = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             PreparedStatement stmt = connection.prepareStatement(
                     "SELECT method, amount FROM payment WHERE hotel_id = ? AND order_id = ?")) {
            for (OrderReceipt order : orders) {
                stmt.setString(1, hotelId);
                stmt.setString(2, order.orderId());
                try (ResultSet rows = stmt.executeQuery()) {
                    assertTrue(rows.next(), "Missing payment row for " + order.orderId());
                    assertEquals(methodByChair.apply(order.idx()), rows.getString("method"));
                    assertEquals(0, BigDecimal.valueOf(order.expectedPaise(), 2).compareTo(rows.getBigDecimal("amount")));
                    assertFalse(rows.next(), "Duplicate payment row for " + order.orderId());
                }
            }
        }
    }

    private <T> List<T> runBarrierTasks(ExecutorService pool, int count, IndexedTask<T> task) throws Exception {
        CountDownLatch ready = new CountDownLatch(count);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<T>> futures = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            final int idx = i;
            Callable<T> callable = () -> {
                ready.countDown();
                go.await();
                return task.run(idx);
            };
            futures.add(pool.submit(callable));
        }
        ready.await();
        go.countDown();
        List<T> results = new ArrayList<>(count);
        for (Future<T> future : futures) {
            results.add(future.get());
        }
        return results;
    }

    @FunctionalInterface
    private interface IndexedTask<T> {
        T run(int idx) throws Exception;
    }

    private record ChairTarget(int idx, String chairCode, String qrSecret) { }

    private record OrderReceipt(int idx, String chairCode, String orderId, String trackingToken, long expectedPaise) { }

    private JsonNode createPaymentIntent(URI base, String orderId, String trackingToken,
            String method, String idempotencyKey) throws Exception {
        String path = "/api/v1/public/orders/" + orderId + "/payment-intent?token=" + trackingToken;
        HttpRequest request = HttpRequest.newBuilder(base.resolve(path))
                .header("Content-Type", "application/json")
                .header("Idempotency-Key", idempotencyKey)
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(Map.of("method", method))))
                .build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode(), path + " response: " + response.body());
        return objectMapper.readTree(response.body());
    }

    private HttpResponse<String> postWebhook(URI base, String body, String signature) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(base.resolve("/api/v1/webhooks/payments"))
                .header("Content-Type", "application/json")
                .header("X-Razorpay-Signature", signature)
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                .build();
        return http.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private static String signWebhook(String body) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(PAYMENT_WEBHOOK_SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
    }

    private JsonNode getJson(URI base, String path, String token) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(base.resolve(path)).GET();
        if (token != null) request.header("Authorization", "Bearer " + token);
        HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode(), path + " response: " + response.body());
        return objectMapper.readTree(response.body());
    }

    private JsonNode postJson(URI base, String path, String token, Object body, int expectedStatus) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(base.resolve(path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
        if (token != null) request.header("Authorization", "Bearer " + token);
        if ("/api/v1/orders".equals(path) || path.contains("/orders")) {
            request.header("Idempotency-Key", "stress100-" + UUID.randomUUID());
        }
        HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, response.statusCode(), path + " response: " + response.body());
        return objectMapper.readTree(response.body());
    }

    private JsonNode putJson(URI base, String path, String token, Object body, int expectedStatus) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(base.resolve(path))
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "application/json")
                .PUT(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
        HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, response.statusCode(), path + " response: " + response.body());
        return response.body().isBlank() ? objectMapper.createObjectNode() : objectMapper.readTree(response.body());
    }

    private JsonNode patchJson(URI base, String path, String token, Object body, int expectedStatus) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(base.resolve(path))
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "application/json")
                .method("PATCH", HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                .build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, response.statusCode(), path + " response: " + response.body());
        return objectMapper.readTree(response.body());
    }

    private void vacateChair(URI base, String chairCode, String waiterToken) throws Exception {
        postJson(base, "/api/v1/chairs/" + chairCode + "/vacate", waiterToken, Map.of(), 200);
    }

    private static String encode(byte[] key) {
        return Base64.getEncoder().encodeToString(key);
    }

    private static KeyPair generateKeyPair() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (Exception exception) {
            throw new ExceptionInInitializerError(exception);
        }
    }
}
