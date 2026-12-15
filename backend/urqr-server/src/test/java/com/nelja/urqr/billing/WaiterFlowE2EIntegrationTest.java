package com.nelja.urqr.billing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.security.JwtService;
import com.nelja.urqr.auth.security.StaffPrincipal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/** Runs real HTTP requests through Spring Security, PostgreSQL RLS, Redis auth, and the outbox. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers(disabledWithoutDocker = true)
class WaiterFlowE2EIntegrationTest {

    private static final String APP_DB_PASSWORD = "e2e-app-password";
    private static final String CENTRIFUGO_SECRET = "waiter-e2e-centrifugo-secret-at-least-32-bytes";
    private static final String HOTEL_ID = UUID.randomUUID().toString();
    private static final String WAITER_ID = "WTRETE01";
    private static final String COOK_ID = "COOKETE01";
    private static final String CASHIER_ID = "CASHETE01";
    private static final String WAITER_ROLE_ID = "ROLEWTRETE01";
    private static final String COOK_ROLE_ID = "ROLECKRETE01";
    private static final String CASHIER_ROLE_ID = "ROLECAETE01";
    private static final String CATEGORY_ID = "CATETE001";
    private static final String MENU_ITEM_ID = "CRIETE0001";
    private static final String TABLE_ID = "TBL-E2E-01";
    private static final String QR_ORDER_ID = "ETE-QR-E2E-01";
    private static final String QR_ORDER_ITEM_ID = "ETE-QR-LINE-01";
    private static final String PASSWORD_HASH_UNUSED = "unused-by-token-based-e2e";
    private static final KeyPair JWT_KEY_PAIR = generateJwtKeyPair();

    @Container
    private static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:18.7-alpine")
            .withDatabaseName("urqr")
            .withUsername("urqr")
            .withPassword("e2e-migration-password");

    @Container
    private static final GenericContainer<?> REDIS = new GenericContainer<>("redis:8.2.11-alpine")
            .withExposedPorts(6379);

    @DynamicPropertySource
    static void integrationProperties(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", () -> "urqr_app");
        properties.add("spring.datasource.password", () -> APP_DB_PASSWORD);
        properties.add("spring.flyway.url", POSTGRES::getJdbcUrl);
        properties.add("spring.flyway.user", POSTGRES::getUsername);
        properties.add("spring.flyway.password", POSTGRES::getPassword);
        properties.add("spring.flyway.placeholders.appDbPassword", () -> APP_DB_PASSWORD);
        properties.add("spring.data.redis.host", REDIS::getHost);
        properties.add("spring.data.redis.port", REDIS::getFirstMappedPort);
        properties.add("app.jwt.rsa.private-key", () -> Base64.getEncoder().encodeToString(
                JWT_KEY_PAIR.getPrivate().getEncoded()));
        properties.add("app.jwt.rsa.public-key", () -> Base64.getEncoder().encodeToString(
                JWT_KEY_PAIR.getPublic().getEncoded()));
        properties.add("app.centrifugo.token-hmac-secret", () -> CENTRIFUGO_SECRET);
        properties.add("app.outbox.enabled", () -> "false");
        properties.add("spring.datasource.hikari.maximum-pool-size", () -> "5");
    }

    @Autowired private JwtService jwtService;
    private final HttpClient http = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper();
    @LocalServerPort private int port;
    private JdbcTemplate ownerJdbc;
    private String waiterToken;
    private String cookToken;
    private String cashierToken;

    @BeforeEach
    void seedHotelAndStaff() {
        ownerJdbc = new JdbcTemplate(new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()));
        ownerJdbc.update("""
                INSERT INTO hotel (id, name, currency_code, timezone, day_cutoff, status, created_at)
                VALUES (?, 'E2E Test Hotel', 'INR', 'Asia/Kolkata', '00:00', 'ACTIVE', now())
                """, HOTEL_ID);
        ownerJdbc.update("INSERT INTO hotel_role (id, hotel_id, name) VALUES (?, ?, 'WAITER')",
                WAITER_ROLE_ID, HOTEL_ID);
        ownerJdbc.update("INSERT INTO hotel_role (id, hotel_id, name) VALUES (?, ?, 'COOK')",
                COOK_ROLE_ID, HOTEL_ID);
        ownerJdbc.update("INSERT INTO hotel_role (id, hotel_id, name) VALUES (?, ?, 'CASHIER')",
                CASHIER_ROLE_ID, HOTEL_ID);
        insertStaff(WAITER_ID, "waiter-e2e", WAITER_ROLE_ID);
        insertStaff(COOK_ID, "cook-e2e", COOK_ROLE_ID);
        insertStaff(CASHIER_ID, "cashier-e2e", CASHIER_ROLE_ID);
        ownerJdbc.update("INSERT INTO menu_category (id, hotel_id, name, active) VALUES (?, ?, 'Meals', true)",
                CATEGORY_ID, HOTEL_ID);
        ownerJdbc.update("""
                INSERT INTO menu_item (id, hotel_id, category_id, name, price, available, active)
                VALUES (?, ?, ?, 'Crispy Dosa', 100.00, true, true)
                """, MENU_ITEM_ID, HOTEL_ID, CATEGORY_ID);
        ownerJdbc.update("""
                INSERT INTO dining_table (id, hotel_id, table_code, label, qr_token, active)
                VALUES (?, ?, 'T1', 'Table 1', ?, true)
                """, TABLE_ID, HOTEL_ID, UUID.randomUUID().toString());

        waiterToken = jwtService.issue(new StaffPrincipal(WAITER_ID, HOTEL_ID, "waiter-e2e",
                PASSWORD_HASH_UNUSED, "WAITER", true));
        cookToken = jwtService.issue(new StaffPrincipal(COOK_ID, HOTEL_ID, "cook-e2e",
                PASSWORD_HASH_UNUSED, "COOK", true));
        cashierToken = jwtService.issue(new StaffPrincipal(CASHIER_ID, HOTEL_ID, "cashier-e2e",
                PASSWORD_HASH_UNUSED, "CASHIER", true));
    }

    @Test
    void waiterTableOrderKitchenAndQrTrackingFlowWorksOverHttp() throws Exception {
        HttpResponse<String> realtimeCredentials = send("GET", "/api/v1/realtime/token", waiterToken, null, null);
        assertEquals(200, realtimeCredentials.statusCode(), realtimeCredentials.body());
        Map<String, Object> realtime = jsonMap(realtimeCredentials.body());
        assertEquals("hotel:" + HOTEL_ID + ":orders", realtime.get("channel"));
        assertEquals("hotel:" + HOTEL_ID + ":catalog", realtime.get("catalogChannel"));
        assertEquals("hotel:" + HOTEL_ID + ":kitchen", realtime.get("kitchenChannel"));
        assertNotNull(realtime.get("connectionToken"));
        assertNotNull(realtime.get("subscriptionToken"));
        assertNotNull(realtime.get("catalogSubscriptionToken"));
        assertNotNull(realtime.get("kitchenSubscriptionToken"));

        HttpResponse<String> apiDocs = send("GET", "/v3/api-docs", null, null, null);
        assertEquals(200, apiDocs.statusCode(), apiDocs.body());
        assertTrue(apiDocs.body().contains("/api/v1/tables/live"));

        HttpResponse<String> initialTables = send("GET", "/api/v1/tables/live", waiterToken, null, null);
        assertEquals(200, initialTables.statusCode());
        assertEquals("FREE", jsonList(initialTables.body()).getFirst().get("floorState"));

        HttpResponse<String> invalidTable = send("POST", "/api/v1/orders", waiterToken,
                orderRequest("NOT-A-TABLE"), "bad-table-key");
        assertEquals(400, invalidTable.statusCode());

        HttpResponse<String> created = send("POST", "/api/v1/orders", waiterToken,
                orderRequest("T1"), "waiter-order-create");
        assertEquals(201, created.statusCode());
        Map<String, Object> createdOrder = jsonMap(created.body());
        String orderId = (String) createdOrder.get("id");
        assertNotNull(orderId);
        assertEquals("T1", createdOrder.get("tableCode"));
        HttpResponse<String> cookingTables = send("GET", "/api/v1/tables/live", waiterToken, null, null);
        assertEquals(200, cookingTables.statusCode(), cookingTables.body());
        Map<String, Object> cookingTable = jsonList(cookingTables.body()).stream()
                .filter(table -> "T1".equals(table.get("tableCode")))
                .findFirst().orElseThrow();
        assertEquals("COOKING", cookingTable.get("floorState"));
        assertEquals("DINE_IN", ownerJdbc.queryForObject(
                "SELECT order_type FROM pos_order WHERE id = ? AND hotel_id = ?", String.class, orderId, HOTEL_ID));

        HttpResponse<String> waiterPayment = send("POST", "/api/v1/orders/" + orderId + "/payments", waiterToken,
                Map.of("method", "CASH", "amount", 50, "referenceNo", "WAITER-PAYMENT"), null);
        assertEquals(201, waiterPayment.statusCode(), waiterPayment.body());
        HttpResponse<String> waiterCancel = send("POST", "/api/v1/orders/" + orderId + "/cancel", waiterToken,
                Map.of("reason", "Waiter cancellation must be denied"), null);
        assertEquals(409, waiterCancel.statusCode(),
                "Waiter cancellation reaches the endpoint but cannot refund a partially paid order");

        HttpResponse<String> partialPayment = send("POST", "/api/v1/orders/" + orderId + "/payments", cashierToken,
                Map.of("method", "CASH", "amount", 50, "referenceNo", "E2E-PARTIAL"), null);
        assertEquals(201, partialPayment.statusCode(), partialPayment.body());

        HttpResponse<String> liveTables = send("GET", "/api/v1/tables/live", waiterToken, null, null);
        Map<String, Object> liveTable = jsonList(liveTables.body()).getFirst();
        assertEquals(orderId, liveTable.get("activeOrderId"));
        assertEquals("COOKING", liveTable.get("floorState"));
        assertEquals("PARTIAL", liveTable.get("paymentStatus"));
        assertEquals(100.0, ((Number) liveTable.get("balanceDue")).doubleValue());
        assertEquals(2, ((Number) liveTable.get("itemCount")).intValue());
        assertEquals(200.0, ((Number) liveTable.get("grandTotal")).doubleValue());

        HttpResponse<String> kitchenTickets = send("GET", "/api/v1/kitchen/orders", waiterToken, null, null);
        assertEquals(200, kitchenTickets.statusCode());
        assertTrue(jsonList(kitchenTickets.body()).stream().anyMatch(ticket -> orderId.equals(ticket.get("id"))));

        HttpResponse<String> waiterPrep = send("PATCH", "/api/v1/kitchen/orders/" + orderId + "/status",
                waiterToken, Map.of("kitchenStatus", "PREPARING"), null);
        assertEquals(403, waiterPrep.statusCode());
        assertKitchenStatus(orderId, "PREPARING", cookToken);
        assertKitchenStatus(orderId, "READY", cookToken);
        assertKitchenStatus(orderId, "SERVED", waiterToken);
        Map<String, Object> servedTable = jsonList(send("GET", "/api/v1/tables/live", waiterToken, null, null).body()).getFirst();
        assertEquals("BILL_DUE", servedTable.get("floorState"));

        HttpResponse<String> cookTableRead = send("GET", "/api/v1/tables/live", cookToken, null, null);
        assertEquals(403, cookTableRead.statusCode());

        seedQrOrder();
        HttpResponse<String> qrAppend = send("PATCH", "/api/v1/orders/" + QR_ORDER_ID,
                waiterToken, orderRequest("T1"), null);
        assertEquals(200, qrAppend.statusCode());
        assertEquals("QR_CUSTOMER", jsonMap(qrAppend.body()).get("orderSource"));
        assertEquals(1, ownerJdbc.queryForObject("""
                SELECT count(*) FROM outbox_events
                 WHERE hotel_id = ? AND aggregate_id = ? AND event_type = 'CUSTOMER_ORDER_STATUS_CHANGED'
                """, Integer.class, HOTEL_ID, QR_ORDER_ID));
        HttpResponse<String> liveAfterQrOrder = send("GET", "/api/v1/tables/live", waiterToken, null, null);
        assertEquals(200, liveAfterQrOrder.statusCode());
        assertEquals(orderId, jsonList(liveAfterQrOrder.body()).getFirst().get("activeOrderId"),
                "An older active QR order must not replace the latest table order");
        assertTrue(ownerJdbc.queryForObject("""
                SELECT count(*) FROM outbox_events
                 WHERE hotel_id = ? AND aggregate_id = ? AND event_type = 'KITCHEN_STATUS_CHANGED'
                """, Integer.class, HOTEL_ID, orderId) >= 3);
    }

    private void assertKitchenStatus(String orderId, String target, String token) throws Exception {
        HttpResponse<String> response = send("PATCH", "/api/v1/kitchen/orders/" + orderId + "/status",
                token, Map.of("kitchenStatus", target), null);
        assertEquals(200, response.statusCode());
        assertEquals(target, jsonMap(response.body()).get("kitchenStatus"));
    }

    private void insertStaff(String id, String username, String roleId) {
        ownerJdbc.update("""
                INSERT INTO staff_user (id, hotel_id, username, password_hash, role_id, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'ACTIVE', now())
                """, id, HOTEL_ID, username, PASSWORD_HASH_UNUSED, roleId);
    }

    private void seedQrOrder() {
        Instant createdAt = Instant.now().minusSeconds(86_400);
        ownerJdbc.update("""
                INSERT INTO pos_order (id, hotel_id, order_number, status, payment_status,
                    subtotal, discount_total, tax_total, grand_total, created_by, created_at, updated_at,
                    order_source, table_id, customer_name, tracking_token_hash,
                    idempotency_key_hash, idempotency_request_hash, order_type)
                VALUES (?, ?, 'ORD-QR-E2E-01', 'OPEN', 'UNPAID', 100, 0, 0, 100, ?, ?, ?,
                    'QR_CUSTOMER', ?, 'Guest', repeat('a', 64), repeat('b', 64), repeat('c', 64), 'DINE_IN')
                """, QR_ORDER_ID, HOTEL_ID, WAITER_ID, Timestamp.from(createdAt), Timestamp.from(createdAt), TABLE_ID);
        ownerJdbc.update("""
                INSERT INTO order_item (id, hotel_id, order_id, menu_item_id, name_snapshot,
                    price_snapshot, quantity, line_total, customer_note, addons)
                VALUES (?, ?, ?, ?, 'Crispy Dosa', 100, 1, 100, null, '[]'::jsonb)
                """, QR_ORDER_ITEM_ID, HOTEL_ID, QR_ORDER_ID, MENU_ITEM_ID);
    }

    private Map<String, Object> orderRequest(String tableCode) {
        return Map.of("items", List.of(Map.of("menuItemId", MENU_ITEM_ID, "quantity", 2)),
                "tableCode", tableCode);
    }

    private HttpResponse<String> send(String method, String path, String token, Object body,
            String idempotencyKey) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url(path)))
                .header("Accept", "application/json");
        if (token != null) request.header("Authorization", "Bearer " + token);
        if (body == null) {
            request.method(method, HttpRequest.BodyPublishers.noBody());
        } else {
            request.header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
        }
        if (idempotencyKey != null) request.header("Idempotency-Key", idempotencyKey);
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private List<Map<String, Object>> jsonList(String json) throws Exception {
        return objectMapper.readValue(json, new TypeReference<>() { });
    }

    private Map<String, Object> jsonMap(String json) throws Exception {
        return objectMapper.readValue(json, new TypeReference<>() { });
    }

    private String url(String path) {
        return "http://localhost:" + port + path;
    }

    private static KeyPair generateJwtKeyPair() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (Exception failure) {
            throw new ExceptionInInitializerError(failure);
        }
    }
}

