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
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/** Exercises the Swagger-published API over HTTP against disposable database and cache containers. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers(disabledWithoutDocker = true)
class PaymentSwaggerHttpEndToEndTest {
    private static final String PLATFORM_USERNAME = "payment-e2e-platform";
    private static final String PLATFORM_PASSWORD = "temporary-platform-password";
    private static final String APP_PASSWORD = "temporary-app-password";
    private static final String PAYMENT_WEBHOOK_SECRET = "payment-webhook-e2e-secret-at-least-32-bytes";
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
        registry.add("CENTRIFUGO_TOKEN_SECRET", () -> "payment-swagger-test-centri-token-secret-2026-strong");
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

        JsonNode cookRole = postJson(base, "/api/v1/roles", managerToken, Map.of("name", "COOK"), 200);
        String cookUsername = "payment-e2e-cook-" + suffix + "@example.test";
        String cookPassword = "CookPassword#2026";
        postJson(base, "/api/v1/users", managerToken,
                Map.of("username", cookUsername, "password", cookPassword, "roleId", cookRole.path("id").asText()),
                201);
        String cookToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", cookUsername, "password", cookPassword), 200).path("accessToken").asText();

        JsonNode waiterRole = postJson(base, "/api/v1/roles", managerToken, Map.of("name", "WAITER"), 200);
        String waiterUsername = "payment-e2e-waiter-" + suffix + "@example.test";
        String waiterPassword = "WaiterPassword#2026";
        String waiterUserId = postJson(base, "/api/v1/users", managerToken,
                Map.of("username", waiterUsername, "password", waiterPassword, "roleId", waiterRole.path("id").asText()),
                201).path("id").asText();
        String waiterToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", waiterUsername, "password", waiterPassword), 200).path("accessToken").asText();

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

        ChairQr chairQr = createChairQr(base, managerToken);
        HttpRequest assignReq = HttpRequest.newBuilder(base.resolve("/api/v1/chairs/" + chairQr.chairCode() + "/assignment"))
                .header("Authorization", "Bearer " + managerToken)
                .header("Content-Type", "application/json")
                .PUT(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(
                        Map.of("waiterId", waiterUserId))))
                .build();
        assertEquals(200, http.send(assignReq, HttpResponse.BodyHandlers.ofString()).statusCode());

        for (String method : List.of("CASH", "CARD", "UPI")) {
            JsonNode order = postJson(base, "/api/v1/orders", managerToken, Map.of(
                    "items", List.of(Map.of("menuItemId", itemId, "quantity", 1)),
                    "payments", List.of(), "chairCode", chairQr.chairCode()), 201);
            String orderId = order.path("id").asText();
            assertTrue(order.path("paymentMethod").isNull());
            assertEquals("UNPAID", order.path("paymentStatus").asText());
            markOrderServed(base, orderId, cookToken, waiterToken);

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
            postJson(base, "/api/v1/chairs/" + chairQr.chairCode() + "/vacate", managerToken, Map.of(), 403);
            vacateChair(base, chairQr.chairCode(), waiterToken);
        }

        String hotelId = provisioned.path("hotelId").asText();
        JsonNode partialOrder = postJson(base, "/api/v1/orders", managerToken,
                Map.of("items", List.of(Map.of("menuItemId", itemId, "quantity", 1)),
                        "chairCode", chairQr.chairCode()), 201);
        String partialOrderId = partialOrder.path("id").asText();
        markOrderServed(base, partialOrderId, cookToken, waiterToken);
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
                Map.of("items", List.of(Map.of("menuItemId", itemId, "quantity", 1)),
                        "chairCode", chairQr.chairCode()), 201);
        String paidOrderId = paidOrder.path("id").asText();
        markOrderServed(base, paidOrderId, cookToken, waiterToken);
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

        java.time.ZoneId ist = java.time.ZoneId.of("Asia/Kolkata");
        java.time.LocalDate businessDate = java.time.LocalTime.now(ist)
                        .isBefore(java.time.LocalTime.of(4, 0))
                ? java.time.LocalDate.now(ist).minusDays(1)
                : java.time.LocalDate.now(ist);
        String salesDate = businessDate.toString();
        JsonNode dailySales = getJson(base, "/api/v1/reports/daily-sales?date=" + salesDate, managerToken);
        assertEquals(2, dailySales.path("cancelledOrders").asInt());
        assertEquals(145.00, dailySales.path("refundedAmount").asDouble(), 0.001);
        assertEquals(315.00, dailySales.path("totalPayments").asDouble(), 0.001);

        String qrOrdersPath = chairQr.orderPath();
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
        markOrderServed(base, qrOrderId, cookToken, waiterToken);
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

    @Test
    void customerPaymentWebhookAndFeedbackFlowWorksOverHttp() throws Exception {
        URI base = URI.create("http://127.0.0.1:" + port);
        JsonNode openApi = getJson(base, "/v3/api-docs", null);
        assertTrue(openApi.path("paths").path("/api/v1/public/orders/{orderId}/payment-intent").has("post"));
        assertTrue(openApi.path("paths").path("/api/v1/webhooks/payments").has("post"));
        assertTrue(openApi.path("paths").path("/api/v1/public/orders/{orderId}/feedback").has("post"));
        assertTrue(openApi.path("paths").path("/api/v1/reports/feedback").has("get"));

        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String platformToken = postJson(base, "/api/v1/platform/auth/login", null,
                Map.of("username", PLATFORM_USERNAME, "password", PLATFORM_PASSWORD), 200)
                .path("accessToken").asText();
        String managerUsername = "payment-feedback-" + suffix + "@example.test";
        String managerPassword = "ManagerPassword@123";
        JsonNode hotel = postJson(base, "/api/v1/platform/hotels", platformToken, Map.of(
                "hotelName", "Customer Payment E2E " + suffix,
                "currency", "INR",
                "timezone", "Asia/Kolkata",
                "dayCutoff", "04:00:00",
                "receiptDetails", Map.of(),
                "managerUsername", managerUsername,
                "managerPassword", managerPassword,
                "countryCode", "IN",
                "stateCode", "KA"), 201);
        String hotelId = hotel.path("hotelId").asText();
        String managerToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", managerUsername, "password", managerPassword), 200)
                .path("accessToken").asText();
        JsonNode cookRole = postJson(base, "/api/v1/roles", managerToken, Map.of("name", "COOK"), 200);
        String cookUsername = "pf-cook-" + suffix + "@example.test";
        String cookPassword = "CookPassword#2026";
        postJson(base, "/api/v1/users", managerToken,
                Map.of("username", cookUsername, "password", cookPassword, "roleId", cookRole.path("id").asText()),
                201);
        String cookToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", cookUsername, "password", cookPassword), 200).path("accessToken").asText();
        JsonNode waiterRole = postJson(base, "/api/v1/roles", managerToken, Map.of("name", "WAITER"), 200);
        String waiterUsername = "pf-waiter-" + suffix + "@example.test";
        String waiterPassword = "WaiterPassword#2026";
        String waiterUserId = postJson(base, "/api/v1/users", managerToken,
                Map.of("username", waiterUsername, "password", waiterPassword, "roleId", waiterRole.path("id").asText()),
                201).path("id").asText();
        String waiterToken = postJson(base, "/api/v1/auth/login", null,
                Map.of("username", waiterUsername, "password", waiterPassword), 200).path("accessToken").asText();
        String categoryId = postJson(base, "/api/v1/menu/categories", managerToken,
                Map.of("name", "Payment Feedback " + suffix), 200).path("id").asText();
        String itemId = postJson(base, "/api/v1/menu/items", managerToken, Map.of(
                "categoryId", categoryId,
                "name", "Payment Feedback Item " + suffix,
                "price", new BigDecimal("100.00"),
                "discountPercent", BigDecimal.ZERO,
                "cgstRate", new BigDecimal("2.50"),
                "sgstRate", new BigDecimal("2.50"),
                "vatRate", BigDecimal.ZERO), 200).path("id").asText();
        ChairQr chairQr = createChairQr(base, managerToken);
        HttpRequest assignReq = HttpRequest.newBuilder(base.resolve("/api/v1/chairs/" + chairQr.chairCode() + "/assignment"))
                .header("Authorization", "Bearer " + managerToken)
                .header("Content-Type", "application/json")
                .PUT(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(
                        Map.of("waiterId", waiterUserId))))
                .build();
        assertEquals(200, http.send(assignReq, HttpResponse.BodyHandlers.ofString()).statusCode());
        String qrOrdersPath = chairQr.orderPath();

        JsonNode upiQrOrder = postJson(base, qrOrdersPath, null, Map.of(
                "customerName", "UPI Guest",
                "items", List.of(Map.of("menuItemId", itemId, "quantity", 1))), 201);
        String upiOrderId = upiQrOrder.path("orderId").asText();
        String upiTrackingToken = upiQrOrder.path("trackingToken").asText();
        markOrderServed(base, upiOrderId, cookToken, waiterToken);
        String idempotencyKey = "upi-intent-" + UUID.randomUUID();
        JsonNode upiIntent = createPaymentIntent(base, upiOrderId, upiTrackingToken, "UPI", idempotencyKey, 200);
        JsonNode upiIntentReplay = createPaymentIntent(base, upiOrderId, upiTrackingToken, "UPI", idempotencyKey, 200);
        assertEquals(upiIntent.path("intentId").asText(), upiIntentReplay.path("intentId").asText());
        assertEquals("PENDING", upiIntent.path("status").asText());
        assertEquals("INR", upiIntent.path("currency").asText());
        assertEquals("UPI", upiIntent.path("method").asText());
        assertEquals(10500, upiIntent.path("amountPaise").asLong());
        assertTrue(upiIntent.path("upiUrl").asText().startsWith("https://"));
        assertTrue(upiIntent.path("providerTransactionId").asText().startsWith("test_"));
        createPaymentIntent(base, upiOrderId, upiTrackingToken, "CARD", idempotencyKey, 409);

        String upiProviderPaymentId = "upi-provider-" + UUID.randomUUID();
        String upiCaptureBody = objectMapper.writeValueAsString(Map.of(
                "event", "payment.captured",
                "payload", Map.of("payment", Map.of("entity", Map.of(
                        "id", upiProviderPaymentId,
                        "amount", upiIntent.path("amountPaise").asLong(),
                        "method", "upi",
                        "payment_link_id", upiIntent.path("providerTransactionId").asText(),
                        "notes", Map.of("urqr_intent_id", upiIntent.path("intentId").asText(),
                                "urqr_order_id", upiOrderId))))));
        assertEquals(401, postPaymentWebhook(base, upiCaptureBody, null).statusCode());
        assertEquals(403, postPaymentWebhook(base, upiCaptureBody, "0".repeat(64)).statusCode());
        String upiSignature = "sha256=" + signWebhook(upiCaptureBody);
        HttpResponse<String> upiCapture = postPaymentWebhook(base, upiCaptureBody, upiSignature);
        assertEquals(200, upiCapture.statusCode(), upiCapture.body());
        assertEquals("CAPTURED", objectMapper.readTree(upiCapture.body()).path("status").asText());
        assertFalse(objectMapper.readTree(upiCapture.body()).path("duplicate").asBoolean());
        HttpResponse<String> upiDuplicate = postPaymentWebhook(base, upiCaptureBody, upiSignature);
        assertEquals(200, upiDuplicate.statusCode(), upiDuplicate.body());
        assertTrue(objectMapper.readTree(upiDuplicate.body()).path("duplicate").asBoolean());
        assertPersistedPayment(hotelId, upiOrderId, "UPI");
        assertCaptureOutboxEvents(hotelId, upiOrderId);

        JsonNode paidGuestOrder = getJson(base,
                "/api/v1/public/orders/" + upiOrderId + "?token=" + upiTrackingToken, null);
        assertEquals("PAID", paidGuestOrder.path("paymentStatus").asText());
        assertEquals("UPI", paidGuestOrder.path("paymentMethod").asText());
        assertFalse(paidGuestOrder.path("receiptNumber").asText().isBlank());
        assertFalse(paidGuestOrder.path("receiptCreatedAt").asText().isBlank());

        String feedbackPath = "/api/v1/public/orders/" + upiOrderId + "/feedback?token=" + upiTrackingToken;
        postJson(base, feedbackPath, null, Map.of("rating", 6, "tags", List.of("Fast Service")), 400);
        postJson(base, feedbackPath, null,
                Map.of("rating", 5, "tags", List.of("Fast Service", "Great Taste")), 200);
        JsonNode feedbackUpdated = postJson(base, feedbackPath, null,
                Map.of("rating", 4, "tags", List.of("Fast Service")), 200);
        assertTrue(feedbackUpdated.path("saved").asBoolean());
        postJson(base, "/api/v1/public/orders/" + upiOrderId + "/feedback?token=invalid-token", null,
                Map.of("rating", 3, "tags", List.of()), 401);
        assertPersistedFeedback(hotelId, upiOrderId, 4, "[\"Fast Service\"]");

        JsonNode managerFeedback = getJson(base, "/api/v1/reports/feedback", managerToken);
        assertEquals(1, managerFeedback.path("totalFeedback").asInt());
        assertEquals(4.0, managerFeedback.path("averageRating").asDouble(), 0.001);
        assertEquals(1, managerFeedback.path("ratingCounts").path("4").asInt());
        assertEquals(1, managerFeedback.path("tagCounts").path("Fast Service").asInt());
        JsonNode platformFeedback = getJson(base, "/api/v1/reports/feedback", platformToken);
        assertTrue(platformFeedback.path("allHotels").asBoolean());
        assertEquals(1, platformFeedback.path("totalFeedback").asInt());
        JsonNode publicWithFeedback = getJson(base, "/api/v1/public/orders/" + upiOrderId + "?token=" + upiTrackingToken, null);
        assertEquals(4, publicWithFeedback.path("feedbackRating").asInt());
        JsonNode managerOrderWithFeedback = getJson(base, "/api/v1/orders/" + upiOrderId, managerToken);
        assertEquals(4, managerOrderWithFeedback.path("feedbackRating").asInt());
        postJson(base, "/api/v1/chairs/" + chairQr.chairCode() + "/vacate", managerToken, Map.of(), 403);
        vacateChair(base, chairQr.chairCode(), waiterToken);

        String refundBody = objectMapper.writeValueAsString(Map.of(
                "event", "refund.processed",
                "payload", Map.of("refund", Map.of("entity", Map.of(
                        "id", "rfnd-" + UUID.randomUUID(),
                        "payment_id", upiProviderPaymentId,
                        "amount", upiIntent.path("amountPaise").asLong())))));
        String refundSignature = signWebhook(refundBody);
        HttpResponse<String> refund = postPaymentWebhook(base, refundBody, refundSignature);
        assertEquals(200, refund.statusCode(), refund.body());
        assertEquals("REFUNDED", objectMapper.readTree(refund.body()).path("status").asText());
        HttpResponse<String> duplicateRefund = postPaymentWebhook(base, refundBody, refundSignature);
        assertEquals(200, duplicateRefund.statusCode(), duplicateRefund.body());
        assertTrue(objectMapper.readTree(duplicateRefund.body()).path("duplicate").asBoolean());

        JsonNode failedQrOrder = postJson(base, qrOrdersPath, null, Map.of(
                "customerName", "Failed Payment Guest",
                "items", List.of(Map.of("menuItemId", itemId, "quantity", 1))), 201);
        String chairSessionToken = failedQrOrder.path("chairSessionToken").asText();
        assertFalse(chairSessionToken.isBlank(), "First chair order must issue a chairSessionToken");
        postJson(base, qrOrdersPath, null, Map.of(
                "customerName", "Intruder Guest",
                "items", List.of(Map.of("menuItemId", itemId, "quantity", 1))), 409);
        HttpResponse<String> blockedMenu = http.send(
                HttpRequest.newBuilder(base.resolve(qrOrdersPath.replace("/orders", "/menu"))).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(409, blockedMenu.statusCode(), blockedMenu.body());
        HttpResponse<String> allowedMenu = http.send(
                HttpRequest.newBuilder(base.resolve(qrOrdersPath.replace("/orders", "/menu")))
                        .header("X-Chair-Session", chairSessionToken).GET().build(),
                HttpResponse.BodyHandlers.ofString());
        assertEquals(200, allowedMenu.statusCode(), allowedMenu.body());
        String failedOrderId = failedQrOrder.path("orderId").asText();
        markOrderServed(base, failedOrderId, cookToken, waiterToken);
        JsonNode failedIntent = createPaymentIntent(base, failedOrderId,
                failedQrOrder.path("trackingToken").asText(), "UPI",
                "failed-intent-" + UUID.randomUUID(), 200);
        String failedPaymentBody = objectMapper.writeValueAsString(Map.of(
                "event", "payment.failed",
                "payload", Map.of("payment", Map.of("entity", Map.of(
                        "id", "pay-failed-" + UUID.randomUUID(),
                        "amount", failedIntent.path("amountPaise").asLong(),
                        "method", "upi",
                        "payment_link_id", failedIntent.path("providerTransactionId").asText(),
                        "notes", Map.of("urqr_intent_id", failedIntent.path("intentId").asText(),
                                "urqr_order_id", failedOrderId))))));
        String failedSignature = signWebhook(failedPaymentBody);
        HttpResponse<String> failedPayment = postPaymentWebhook(base, failedPaymentBody, failedSignature);
        assertEquals(200, failedPayment.statusCode(), failedPayment.body());
        assertEquals("PAYMENT_FAILED", objectMapper.readTree(failedPayment.body()).path("status").asText());
        HttpResponse<String> duplicateFailedPayment = postPaymentWebhook(base, failedPaymentBody, failedSignature);
        assertEquals(200, duplicateFailedPayment.statusCode(), duplicateFailedPayment.body());
        assertTrue(objectMapper.readTree(duplicateFailedPayment.body()).path("duplicate").asBoolean());
        JsonNode unpaidGuestOrder = getJson(base,
                "/api/v1/public/orders/" + failedOrderId + "?token="
                        + failedQrOrder.path("trackingToken").asText(), null);
        assertEquals("UNPAID", unpaidGuestOrder.path("paymentStatus").asText());

        JsonNode cancelledQrOrder = postJsonWithChairSession(base, qrOrdersPath, chairSessionToken, Map.of(
                "customerName", "Cancelled Guest",
                "items", List.of(Map.of("menuItemId", itemId, "quantity", 1))), 201);
        String cancelledOrderId = cancelledQrOrder.path("orderId").asText();
        markOrderServed(base, cancelledOrderId, cookToken, waiterToken);
        JsonNode cancelledIntent = createPaymentIntent(base, cancelledOrderId,
                cancelledQrOrder.path("trackingToken").asText(), "CARD",
                "cancelled-intent-" + UUID.randomUUID(), 200);
        postJson(base, "/api/v1/orders/" + cancelledOrderId + "/cancel", managerToken,
                Map.of("reason", "Guest cancelled before card capture"), 200);
        String cancelledCaptureBody = objectMapper.writeValueAsString(Map.of(
                "event", "CAPTURED",
                "intentId", cancelledIntent.path("intentId").asText(),
                "orderId", cancelledOrderId,
                "providerPaymentId", "cancelled-provider-" + UUID.randomUUID(),
                "amountPaise", cancelledIntent.path("amountPaise").asLong()));
        HttpResponse<String> cancelledCapture = postPaymentWebhook(base, cancelledCaptureBody,
                signWebhook(cancelledCaptureBody));
        assertEquals(409, cancelledCapture.statusCode(), cancelledCapture.body());

        JsonNode cardQrOrder = postJsonWithChairSession(base, qrOrdersPath, chairSessionToken, Map.of(
                "customerName", "Card Guest",
                "items", List.of(Map.of("menuItemId", itemId, "quantity", 1))), 201);
        String cardOrderId = cardQrOrder.path("orderId").asText();
        String cardToken = cardQrOrder.path("trackingToken").asText();
        markOrderServed(base, cardOrderId, cookToken, waiterToken);
        JsonNode cardIntent = createPaymentIntent(base, cardOrderId, cardToken, "CARD",
                "card-intent-" + UUID.randomUUID(), 200);
        String cardCaptureBody = objectMapper.writeValueAsString(Map.of(
                "event", "CAPTURED",
                "intentId", cardIntent.path("intentId").asText(),
                "orderId", cardOrderId,
                "providerPaymentId", "card-provider-" + UUID.randomUUID(),
                "amountPaise", cardIntent.path("amountPaise").asLong()));
        HttpResponse<String> cardCapture = postPaymentWebhook(base, cardCaptureBody, signWebhook(cardCaptureBody));
        assertEquals(200, cardCapture.statusCode(), cardCapture.body());
        assertPersistedPayment(hotelId, cardOrderId, "CARD");
    }

    private JsonNode createPaymentIntent(URI base, String orderId, String trackingToken,
            String method, String idempotencyKey, int expectedStatus) throws Exception {
        String path = "/api/v1/public/orders/" + orderId + "/payment-intent?token=" + trackingToken;
        HttpRequest request = HttpRequest.newBuilder(base.resolve(path))
                .header("Content-Type", "application/json")
                .header("Idempotency-Key", idempotencyKey)
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(Map.of("method", method))))
                .build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, response.statusCode(), path + " response: " + response.body());
        return objectMapper.readTree(response.body());
    }

    private HttpResponse<String> postPaymentWebhook(URI base, String body, String signature) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(base.resolve("/api/v1/webhooks/payments"))
                .header("Content-Type", "application/json");
        if (signature != null) request.header("X-Razorpay-Signature", signature);
        return http.send(request.POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private static String signWebhook(String body) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(PAYMENT_WEBHOOK_SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
    }

    private void assertPersistedFeedback(String hotelId, String orderId, int rating, String tagsJson)
            throws Exception {
        try (var connection = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
                PreparedStatement statement = connection.prepareStatement(
                        "SELECT rating, tags::text FROM order_feedback WHERE hotel_id = ? AND order_id = ?")) {
            statement.setString(1, hotelId);
            statement.setString(2, orderId);
            try (ResultSet rows = statement.executeQuery()) {
                assertTrue(rows.next(), "Expected feedback row was not persisted");
                assertEquals(rating, rows.getInt("rating"));
                assertEquals(tagsJson, rows.getString("tags"));
                assertFalse(rows.next(), "Feedback upsert created duplicate rows");
            }
        }
    }

    private void assertCaptureOutboxEvents(String hotelId, String orderId) throws Exception {
        try (var connection = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
                PreparedStatement statement = connection.prepareStatement("""
                        SELECT COUNT(*) FROM outbox_events
                         WHERE hotel_id = ? AND aggregate_id = ?
                           AND event_type IN ('ORDER_PAID', 'PAYMENT_RECORDED', 'CUSTOMER_ORDER_STATUS_CHANGED')
                        """)) {
            statement.setString(1, hotelId);
            statement.setString(2, orderId);
            try (ResultSet rows = statement.executeQuery()) {
                assertTrue(rows.next());
                assertTrue(rows.getInt(1) >= 3);
            }
        }
    }

    private JsonNode getJson(URI base, String path, String token) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(base.resolve(path)).GET();
        if (token != null) request.header("Authorization", "Bearer " + token);
        HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(200, response.statusCode(), response.body());
        return objectMapper.readTree(response.body());
    }

    private JsonNode postJsonWithChairSession(URI base, String path, String chairSessionToken,
            Object body, int expectedStatus) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(base.resolve(path))
                .header("Content-Type", "application/json")
                .header("Idempotency-Key", "payment-swagger-e2e-" + UUID.randomUUID())
                .header("X-Chair-Session", chairSessionToken)
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                .build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, response.statusCode(), path + " response: " + response.body());
        return objectMapper.readTree(response.body());
    }

    private JsonNode postJson(URI base, String path, String token, Object body, int expectedStatus) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(base.resolve(path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
        if (token != null) request.header("Authorization", "Bearer " + token);
        if ("/api/v1/orders".equals(path)
                || path.startsWith("/api/v1/public/c/") && path.contains("/orders")) {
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

    private void markOrderServed(URI base, String orderId, String cookToken, String waiterToken) throws Exception {
        JsonNode order = getJson(base, "/api/v1/orders/" + orderId, waiterToken);
        if ("QUEUED".equals(order.path("kitchenStatus").asText())) {
            patchJson(base, "/api/v1/kitchen/orders/" + orderId + "/status", cookToken,
                    Map.of("kitchenStatus", "PREPARING"), 200);
        }
        patchJson(base, "/api/v1/kitchen/orders/" + orderId + "/status", cookToken,
                Map.of("kitchenStatus", "READY"), 200);
        for (JsonNode item : order.path("items")) {
            JsonNode served = patchJson(base,
                    "/api/v1/kitchen/orders/" + orderId + "/items/" + item.path("id").asText() + "/status",
                    waiterToken, Map.of("kitchenStatus", "SERVED"), 200);
            assertEquals("SERVED", served.path("kitchenStatus").asText());
        }
    }

    private void vacateChair(URI base, String chairCode, String token) throws Exception {
        postJson(base, "/api/v1/chairs/" + chairCode + "/vacate", token, Map.of(), 200);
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

    private ChairQr createChairQr(URI base, String managerToken) throws Exception {
        postJson(base, "/api/v1/hotel/chair-code", managerToken,
                Map.of("chairCode", randomChairPrefix()), 200);
        JsonNode chairs = postJson(base, "/api/v1/chairs/bulk",
                managerToken, Map.of("section", "A", "firstNumber", 1, "lastNumber", 1), 201);
        JsonNode chair = chairs.get(0);
        String chairCode = chair.path("chairCode").asText();
        String token = extractQrToken(chair.path("qrUrl").asText());
        return new ChairQr(chairCode, "/api/v1/public/c/" + chairCode + "/orders?t=" + token);
    }

    private static String extractQrToken(String qrUrl) {
        int idx = qrUrl.indexOf("?t=");
        assertTrue(idx >= 0, "Chair qrUrl should include t query parameter: " + qrUrl);
        return qrUrl.substring(idx + "?t=".length());
    }

    private static String randomChairPrefix() {
        String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        String hex = UUID.randomUUID().toString().replace("-", "");
        return new String(new char[] {alphabet.charAt(Character.digit(hex.charAt(0), 16)),
                alphabet.charAt(Character.digit(hex.charAt(1), 16)),
                alphabet.charAt(Character.digit(hex.charAt(2), 16))});
    }

    private record ChairQr(String chairCode, String orderPath) { }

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
