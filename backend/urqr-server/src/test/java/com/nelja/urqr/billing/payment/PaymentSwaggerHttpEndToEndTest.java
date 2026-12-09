package com.nelja.urqr.billing.payment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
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
        registry.add("CENTRIFUGO_TOKEN_SECRET", () -> "payment-swagger-test-centri-token-secret-2026-strong");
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
        assertEquals("boolean",
                openApi.at("/components/schemas/CancelRequest/properties/refundConfirmed/type").asText());
        assertTrue(openApi.toString().contains("\"refundStatus\""));
        assertTrue(openApi.toString().contains("\"REFUNDED\""));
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
        String cashierUsername = "payment-e2e-cashier-" + suffix + "@example.test";
        String cashierPassword = "CashierPassword@123";
        postJson(base, "/api/v1/platform/hotels/" + provisioned.path("hotelId").asText() + "/users",
                platformToken, Map.of("username", cashierUsername, "password", cashierPassword, "role", "CASHIER"), 201);
        JsonNode cashierLogin = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", cashierUsername, "password", cashierPassword), 200);
        String cashierToken = cashierLogin.path("accessToken").asText();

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
        }

        String hotelId = provisioned.path("hotelId").asText();
        JsonNode partialOrder = postJson(base, "/api/v1/orders", managerToken,
                Map.of("items", List.of(Map.of("menuItemId", itemId, "quantity", 1))), 201);
        String partialOrderId = partialOrder.path("id").asText();
        JsonNode partialPayment = postJson(base, "/api/v1/orders/" + partialOrderId + "/payments", managerToken,
                Map.of("method", "UPI", "amount", new BigDecimal("40.00"), "referenceNo", "PARTIAL-UPI-" + suffix),
                201);
        assertEquals("PARTIAL", partialPayment.path("paymentStatus").asText());

        postJson(base, "/api/v1/orders/" + partialOrderId + "/cancel", managerToken,
                Map.of("reason", "Guest left after partial payment"), 400);
        JsonNode partialBeforeRefund = getJson(base, "/api/v1/orders/" + partialOrderId, managerToken);
        assertEquals("OPEN", partialBeforeRefund.path("status").asText());
        assertEquals("NONE", partialBeforeRefund.path("refundStatus").asText());
        assertRefundStatus(hotelId, partialOrderId, "NONE", null);

        JsonNode cancelledPartial = postJson(base, "/api/v1/orders/" + partialOrderId + "/cancel", managerToken,
                Map.of("reason", "Guest left after partial payment", "refundConfirmed", true), 200);
        assertEquals("CANCELLED", cancelledPartial.path("status").asText());
        assertEquals("PARTIAL", cancelledPartial.path("paymentStatus").asText());
        assertEquals("REFUNDED", cancelledPartial.path("refundStatus").asText());
        assertEquals(40.00, cancelledPartial.path("refundedAmount").asDouble(), 0.001);
        assertRefundStatus(hotelId, partialOrderId, "REFUNDED", new BigDecimal("40.00"));
        postJson(base, "/api/v1/orders/" + partialOrderId + "/payments", managerToken,
                Map.of("method", "CARD", "amount", new BigDecimal("65.00"), "referenceNo", "LATE-PAY-" + suffix),
                409);

        JsonNode paidOrder = postJson(base, "/api/v1/orders", managerToken,
                Map.of("items", List.of(Map.of("menuItemId", itemId, "quantity", 1))), 201);
        String paidOrderId = paidOrder.path("id").asText();
        postJson(base, "/api/v1/orders/" + paidOrderId + "/payments", managerToken,
                Map.of("method", "CARD", "amount", new BigDecimal("105.00"), "referenceNo", "PAID-CARD-" + suffix),
                201);
        JsonNode originalReceipt = getJson(base, "/api/v1/orders/" + paidOrderId + "/receipt", managerToken);
        assertEquals("COMPLETED", originalReceipt.path("orderStatus").asText());
        assertEquals("NONE", originalReceipt.path("refundStatus").asText());

        postJson(base, "/api/v1/orders/" + paidOrderId + "/cancel", cashierToken,
                Map.of("reason", "Wrong order paid at counter", "refundConfirmed", true), 403);
        JsonNode paidBeforeManagerAction = getJson(base, "/api/v1/orders/" + paidOrderId, managerToken);
        assertEquals("COMPLETED", paidBeforeManagerAction.path("status").asText());
        assertEquals("NONE", paidBeforeManagerAction.path("refundStatus").asText());

        JsonNode cancelledPaid = postJson(base, "/api/v1/orders/" + paidOrderId + "/cancel", managerToken,
                Map.of("reason", "Wrong order paid at counter", "refundConfirmed", true), 200);
        assertEquals("CANCELLED", cancelledPaid.path("status").asText());
        assertEquals("PAID", cancelledPaid.path("paymentStatus").asText());
        assertEquals("REFUNDED", cancelledPaid.path("refundStatus").asText());
        assertEquals(105.00, cancelledPaid.path("refundedAmount").asDouble(), 0.001);
        assertRefundStatus(hotelId, paidOrderId, "REFUNDED", new BigDecimal("105.00"));

        JsonNode cancelledReceipt = getJson(base, "/api/v1/orders/" + paidOrderId + "/receipt", managerToken);
        assertEquals("CANCELLED", cancelledReceipt.path("orderStatus").asText());
        assertEquals("REFUNDED", cancelledReceipt.path("refundStatus").asText());
        assertEquals(105.00, cancelledReceipt.path("refundedAmount").asDouble(), 0.001);
        assertEquals(105.00, cancelledReceipt.path("snapshot").path("grandTotal").asDouble(), 0.001);

        String salesDate = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).toString();
        JsonNode dailySales = getJson(base, "/api/v1/reports/daily-sales?date=" + salesDate, managerToken);
        assertEquals(2, dailySales.path("cancelledOrders").asInt());
        assertEquals(145.00, dailySales.path("refundedAmount").asDouble(), 0.001);
        assertEquals(315.00, dailySales.path("totalPayments").asDouble(), 0.001);

        String tableCode = "QR" + suffix.replace("-", "");
        postJson(base, "/api/v1/tables", managerToken,
                Map.of("tableCode", tableCode, "label", "Task 4 QR Table"), 201);
        JsonNode cookRole = postJson(base, "/api/v1/roles", managerToken, Map.of("name", "COOK"), 200);
        String cookUsername = "payment-e2e-cook-" + suffix + "@example.test";
        String cookPassword = "CookPassword#2026";
        postJson(base, "/api/v1/users", managerToken,
                Map.of("username", cookUsername, "password", cookPassword, "roleId", cookRole.path("id").asText()),
                201);
        String cookToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", cookUsername, "password", cookPassword), 200).path("accessToken").asText();

        String qrOrdersPath = "/api/v1/public/h/" + hotelId + "/t/" + tableCode + "/orders";
        JsonNode qrOrder = postJson(base, qrOrdersPath, null, Map.of(
                "customerName", "Task 4 Guest",
                "items", List.of(Map.of("menuItemId", itemId, "quantity", 1,
                        "notes", "No onion", "addons", List.of("Extra cheese")))), 201);
        String qrOrderId = qrOrder.path("orderId").asText();
        String trackingToken = qrOrder.path("trackingToken").asText();
        assertEquals(10500, qrOrder.path("totalPaise").asLong());
        assertQrCustomerOrderHasNoStaffCreator(hotelId, qrOrderId);

        JsonNode customerOrder = getJson(base,
                "/api/v1/public/orders/" + qrOrderId + "?token=" + trackingToken, null);
        assertEquals("QUEUED", customerOrder.path("status").asText());
        assertEquals("No onion", customerOrder.path("items").get(0).path("notes").asText());
        assertEquals("Extra cheese", customerOrder.path("items").get(0).path("addons").get(0).asText());

        JsonNode kitchenOrders = getJson(base, "/api/v1/kitchen/orders", cookToken);
        JsonNode qrTicket = null;
        for (JsonNode ticket : kitchenOrders) {
            if (qrOrderId.equals(ticket.path("id").asText())) {
                qrTicket = ticket;
                break;
            }
        }
        assertNotNull(qrTicket, "The persisted QR order must appear in the kitchen ticket list");
        assertEquals("QR_CUSTOMER", qrTicket.path("orderSource").asText());
        assertEquals("No onion", qrTicket.path("items").get(0).path("notes").asText());
        assertEquals("Extra cheese", qrTicket.path("items").get(0).path("addons").get(0).asText());

        JsonNode advancedTicket = patchJson(base, "/api/v1/kitchen/orders/" + qrOrderId + "/status", cookToken,
                Map.of("kitchenStatus", "PREPARING"), 200);
        assertEquals("PREPARING", advancedTicket.path("kitchenStatus").asText());
        JsonNode settledQrOrder = postJson(base, "/api/v1/orders/" + qrOrderId + "/payments", cashierToken,
                Map.of("method", "CASH", "amount", new BigDecimal("105.00"),
                        "referenceNo", "QR-CASH-" + suffix), 201);
        assertEquals("PAID", settledQrOrder.path("paymentStatus").asText());

        JsonNode cancelledQrOrder = postJson(base, "/api/v1/orders/" + qrOrderId + "/cancel", managerToken,
                Map.of("reason", "Task 4 QR regression", "refundConfirmed", true), 200);
        assertEquals("CANCELLED", cancelledQrOrder.path("status").asText());
        assertEquals("REFUNDED", cancelledQrOrder.path("refundStatus").asText());
        assertRefundStatus(hotelId, qrOrderId, "REFUNDED", new BigDecimal("105.00"));
        assertEquals("CANCELLED", getJson(base,
                "/api/v1/public/orders/" + qrOrderId + "?token=" + trackingToken, null)
                .path("status").asText());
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
        if ("/api/v1/orders".equals(path)
                || path.startsWith("/api/v1/public/h/") && path.endsWith("/orders")) {
            request.header("Idempotency-Key", "payment-swagger-e2e-" + UUID.randomUUID());
        }
        HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, response.statusCode(), path + " response: " + response.body());
        return objectMapper.readTree(response.body());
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

    private void assertQrCustomerOrderHasNoStaffCreator(String hotelId, String orderId) throws Exception {
        try (var connection = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
                PreparedStatement statement = connection.prepareStatement(
                        "select created_by, order_source from pos_order where hotel_id = ? and id = ?")) {
            statement.setString(1, hotelId);
            statement.setString(2, orderId);
            try (ResultSet rows = statement.executeQuery()) {
                assertTrue(rows.next(), "The customer QR order must be persisted");
                assertEquals(null, rows.getString("created_by"));
                assertEquals("QR_CUSTOMER", rows.getString("order_source"));
            }
        }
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

    private void assertRefundStatus(String hotelId, String orderId, String expectedStatus,
            BigDecimal expectedRefundedAmount) throws Exception {
        try (var connection = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
                PreparedStatement statement = connection.prepareStatement("""
                        select p.refund_status, p.refunded_at, p.amount, o.refund_status as order_refund_status,
                               o.refunded_amount
                        from payment p
                        join pos_order o on o.hotel_id=p.hotel_id and o.id=p.order_id
                        where p.hotel_id = ? and p.order_id = ?
                        """)) {
            statement.setString(1, hotelId);
            statement.setString(2, orderId);
            try (ResultSet rows = statement.executeQuery()) {
                assertTrue(rows.next(), "No payment row persisted for cancelled order");
                assertEquals(expectedStatus, rows.getString("refund_status"));
                assertEquals(expectedStatus, rows.getString("order_refund_status"));
                if (expectedRefundedAmount == null) {
                    assertEquals(null, rows.getTimestamp("refunded_at"));
                    assertEquals(0, new BigDecimal("0.00").compareTo(rows.getBigDecimal("refunded_amount")));
                } else {
                    assertTrue(rows.getTimestamp("refunded_at") != null);
                    assertEquals(0, expectedRefundedAmount.compareTo(rows.getBigDecimal("amount")));
                    assertEquals(0, expectedRefundedAmount.compareTo(rows.getBigDecimal("refunded_amount")));
                }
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
