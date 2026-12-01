package com.nelja.urqr.billing.payment;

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
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/** Exercises the Swagger-published API over HTTP against disposable database and cache containers. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers(disabledWithoutDocker = true)
class PaymentSwaggerHttpEndToEndTest {
    private static final String PLATFORM_USERNAME = "payment-e2e-platform";
    private static final String PLATFORM_PASSWORD = "temporary-platform-password";
    private static final String APP_PASSWORD = "temporary-app-password";
    private static final KeyPair JWT_KEYS = generateKeyPair();

    @Container
    private static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:18.7-alpine")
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
        registry.add("PLATFORM_ADMIN_USERNAME", () -> PLATFORM_USERNAME);
        registry.add("PLATFORM_ADMIN_PASSWORD", () -> PLATFORM_PASSWORD);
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
    void swaggerHttpFlowAcceptsCashCardAndUpiAndReturnsSavedReceipts() throws Exception {
        URI base = URI.create("http://127.0.0.1:" + port);
        HttpResponse<String> swaggerUi = http.send(HttpRequest.newBuilder(base.resolve("/swagger-ui/index.html"))
                .GET().build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, swaggerUi.statusCode(), swaggerUi.body());
        assertTrue(swaggerUi.body().toLowerCase().contains("swagger"));

        JsonNode openApi = getJson(base, "/v3/api-docs", null);
        assertTrue(openApi.path("paths").path("/api/v1/orders/{orderId}/payments").has("post"));
        List<String> methods = objectMapper.convertValue(
                openApi.at("/components/schemas/PaymentRequest/properties/method/enum"),
                objectMapper.getTypeFactory().constructCollectionType(List.class, String.class));
        assertTrue(methods.containsAll(List.of("CASH", "CARD", "UPI")), "Published payment methods: " + methods);

        String suffix = UUID.randomUUID().toString().substring(0, 8);
        JsonNode platformLogin = postJson(base, "/api/v1/platform/auth/login", null,
                Map.of("username", PLATFORM_USERNAME, "password", PLATFORM_PASSWORD), 200);
        String platformToken = platformLogin.path("accessToken").asText();

        String managerUsername = "payment-e2e-" + suffix + "@example.test";
        String managerPassword = "ManagerPassword@123";
        JsonNode provisioned = postJson(base, "/api/v1/platform/hotels", platformToken, Map.of(
                "hotelName", "Payment API E2E " + suffix,
                "currency", "INR",
                "timezone", "Asia/Kolkata",
                "dayCutoff", "04:00:00",
                "receiptDetails", Map.of(),
                "managerUsername", managerUsername,
                "managerPassword", managerPassword,
                "countryCode", "IN",
                "stateCode", "KA"), 201);
        assertFalse(provisioned.path("hotelId").asText().isBlank());

        JsonNode managerLogin = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", managerUsername, "password", managerPassword), 200);
        String managerToken = managerLogin.path("accessToken").asText();

        JsonNode category = postJson(base, "/api/v1/menu/categories", managerToken,
                Map.of("name", "Payment E2E " + suffix), 200);
        String categoryId = category.path("id").asText();
        JsonNode item = postJson(base, "/api/v1/menu/items", managerToken, Map.of(
                "categoryId", categoryId,
                "name", "Payment E2E Item " + suffix,
                "price", new BigDecimal("100.00"),
                "discountPercent", BigDecimal.ZERO,
                "cgstRate", new BigDecimal("2.50"),
                "sgstRate", new BigDecimal("2.50"),
                "vatRate", BigDecimal.ZERO), 200);
        String itemId = item.path("id").asText();
        assertTrue(getJson(base, "/api/v1/menu/items", managerToken).toString().contains(itemId));

        for (String method : List.of("CASH", "CARD", "UPI")) {
            JsonNode order = postJson(base, "/api/v1/orders", managerToken, Map.of(
                    "items", List.of(Map.of("menuItemId", itemId, "quantity", 1)),
                    "payments", List.of()), 201);
            String orderId = order.path("id").asText();
            assertTrue(order.path("paymentMethod").isNull());
            assertEquals("UNPAID", order.path("paymentStatus").asText());

            JsonNode payment = postJson(base, "/api/v1/orders/" + orderId + "/payments", managerToken,
                    Map.of("method", method, "amount", new BigDecimal("105.00"), "referenceNo", "E2E-" + method), 201);
            assertEquals(method, payment.path("method").asText());
            assertEquals("PAID", payment.path("paymentStatus").asText());
            assertEquals("CASH".equals(method), payment.path("openCashDrawer").asBoolean());

            JsonNode receipt = getJson(base, "/api/v1/orders/" + orderId + "/receipt", managerToken);
            assertEquals(method, receipt.path("paymentMethod").asText());
            assertEquals("CASH".equals(method), receipt.path("openCashDrawer").asBoolean());
            assertEquals(105.0, receipt.path("snapshot").path("grandTotal").asDouble(), 0.001);
            assertEquals(5.0, receipt.path("snapshot").path("taxTotal").asDouble(), 0.001);
            assertPersistedPayment(provisioned.path("hotelId").asText(), orderId, method);
            System.out.printf("PAYMENT_E2E method=%s orderId=%s status=PAID receipt=%s drawer=%s%n",
                    method, orderId, receipt.path("receiptNumber").asText(), receipt.path("openCashDrawer").asBoolean());
        }
        System.out.printf("SWAGGER_UI_URL=http://127.0.0.1:%d/swagger-ui/index.html%n", port);
        System.out.printf("OPENAPI_URL=http://127.0.0.1:%d/v3/api-docs%n", port);
    }

    private JsonNode getJson(URI base, String path, String token) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(base.resolve(path)).GET();
        if (token != null) request.header("Authorization", "Bearer " + token);
        HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode(), response.body());
        return objectMapper.readTree(response.body());
    }

    private JsonNode postJson(URI base, String path, String token, Object body, int expectedStatus) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(base.resolve(path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
        if (token != null) request.header("Authorization", "Bearer " + token);
        if ("/api/v1/orders".equals(path)) {
            request.header("Idempotency-Key", "payment-swagger-e2e-" + UUID.randomUUID());
        }
        HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, response.statusCode(), path + " response: " + response.body());
        return objectMapper.readTree(response.body());
    }

    private void assertPersistedPayment(String hotelId, String orderId, String expectedMethod) throws Exception {
        try (var connection = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             PreparedStatement statement = connection.prepareStatement(
                     "select method, amount from payment where hotel_id = ? and order_id = ?")) {
            statement.setString(1, hotelId);
            statement.setString(2, orderId);
            try (ResultSet rows = statement.executeQuery()) {
                assertTrue(rows.next(), "No payment row persisted for " + expectedMethod);
                assertEquals(expectedMethod, rows.getString("method"));
                assertEquals(0, new BigDecimal("105.00").compareTo(rows.getBigDecimal("amount")));
                assertFalse(rows.next(), "Unexpected additional payment row");
            }
        }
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
