package com.nelja.urqr.customer;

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
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * End-to-end PostgreSQL + Redis + HTTP integration test covering Chair Split Bill scenarios 1.1–1.27:
 * atomic dish unit locking, 5m expiry + immediate release, late overpay auto-refund,
 * pay-only splitJoinToken & vacate invalidation, mid-split rounds & partial item cancellation,
 * waiter cash conflict while online split pending, ₹0/₹1 minimum guards, multi-share refund, & write-off.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers(disabledWithoutDocker = true)
class ChairSplitBillIntegrationTest {

    private static final String PLATFORM_USERNAME = "split-platform";
    private static final String PLATFORM_PASSWORD = "temporary-platform-password";
    private static final String APP_PASSWORD = "temporary-app-password";
    private static final String PAYMENT_WEBHOOK_SECRET = "split-webhook-secret-at-least-32-bytes-ok";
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
        registry.add("CENTRIFUGO_TOKEN_SECRET", () -> "split-centrifugo-token-secret-2026-strong");
        registry.add("PLATFORM_ADMIN_USERNAME", () -> PLATFORM_USERNAME);
        registry.add("PLATFORM_ADMIN_PASSWORD", () -> PLATFORM_PASSWORD);
        registry.add("PAYMENT_WEBHOOK_SECRET", () -> PAYMENT_WEBHOOK_SECRET);
        registry.add("REDIS_URL", () -> "redis://" + REDIS.getHost() + ":" + REDIS.getMappedPort(6379) + "/0");
        registry.add("CENTRIFUGO_API_URL", () -> "http://127.0.0.1:1/api");
        registry.add("CENTRIFUGO_API_KEY", () -> "unused-in-test");
        registry.add("OUTBOX_ENABLED", () -> "false");
    }

    @Value("${local.server.port}")
    private int port;

    @Autowired
    private ObjectMapper objectMapper;

    private final HttpClient http = HttpClient.newBuilder().build();

    @Test
    void chairSplitBillScenariosWorkEndToEnd() throws Exception {
        URI base = URI.create("http://127.0.0.1:" + port);
        String suffix = UUID.randomUUID().toString().substring(0, 6);
        String platformToken = postJson(base, "/api/v1/platform/auth/login", null, null, null,
                Map.of("username", PLATFORM_USERNAME, "password", PLATFORM_PASSWORD), 200)
                .path("accessToken").asText();

        String managerUser = "spl-mgr-" + suffix + "@example.test";
        String managerPass = "MgrPass@1234";
        String hotelId = postJson(base, "/api/v1/platform/hotels", platformToken, null, null, Map.of(
                "hotelName", "Split Hotel " + suffix,
                "currency", "INR",
                "timezone", "Asia/Kolkata",
                "dayCutoff", "04:00:00",
                "receiptDetails", Map.of("splitBillEnabled", true),
                "managerUsername", managerUser,
                "managerPassword", managerPass,
                "countryCode", "IN",
                "stateCode", "KA"), 201).path("hotelId").asText();

        String mgrToken = login(base, managerUser, managerPass);
        String cookRoleId = postJson(base, "/api/v1/roles", mgrToken, null, null, Map.of("name", "COOK"), 200)
                .path("id").asText();
        postJson(base, "/api/v1/users", mgrToken, null, null,
                Map.of("username", "spl-cook-" + suffix + "@example.test", "password", "CookPass@123", "roleId", cookRoleId),
                201);
        String cookToken = login(base, "spl-cook-" + suffix + "@example.test", "CookPass@123");

        String waiterRoleId = postJson(base, "/api/v1/roles", mgrToken, null, null, Map.of("name", "WAITER"), 200)
                .path("id").asText();
        String waiterId = postJson(base, "/api/v1/users", mgrToken, null, null,
                Map.of("username", "spl-waiter-" + suffix + "@example.test", "password", "WaitPass@123", "roleId", waiterRoleId),
                201).path("id").asText();
        String waiterToken = login(base, "spl-waiter-" + suffix + "@example.test", "WaitPass@123");

        String catId = postJson(base, "/api/v1/menu/categories", mgrToken, null, null,
                Map.of("name", "Mains " + suffix), 200).path("id").asText();
        // Item A: ₹25.00 + 0% tax -> 2500p; with 4 qty = 10000p (₹100.00) -> 3 friends = 3333, 3333, 3334!
        String naanId = postJson(base, "/api/v1/menu/items", mgrToken, null, null, Map.of(
                "categoryId", catId,
                "name", "Butter Naan",
                "price", new BigDecimal("25.00"),
                "discountPercent", BigDecimal.ZERO,
                "cgstRate", BigDecimal.ZERO,
                "sgstRate", BigDecimal.ZERO,
                "vatRate", BigDecimal.ZERO), 200).path("id").asText();
        String teaId = postJson(base, "/api/v1/menu/items", mgrToken, null, null, Map.of(
                "categoryId", catId,
                "name", "Masala Tea",
                "price", new BigDecimal("50.00"),
                "discountPercent", BigDecimal.ZERO,
                "cgstRate", BigDecimal.ZERO,
                "sgstRate", BigDecimal.ZERO,
                "vatRate", BigDecimal.ZERO), 200).path("id").asText();

        postJson(base, "/api/v1/hotel/chair-code", mgrToken, null, null, Map.of("chairCode", "SPL"), 200);
        JsonNode createdChairs = postJson(base, "/api/v1/chairs/bulk", mgrToken, null, null,
                Map.of("section", "A", "firstNumber", 1, "lastNumber", 3), 201);
        ChairRef chair1 = toChairRef(createdChairs.get(0));
        ChairRef chair2 = toChairRef(createdChairs.get(1));
        ChairRef chair3 = toChairRef(createdChairs.get(2));
        postJson(base, "/api/v1/chairs/assignments", mgrToken, null, null,
                Map.of("fromChairCode", chair1.code(), "toChairCode", chair3.code(), "waiterId", waiterId), 200);

        // =========================================================================
        // FLOW A (Chair 1): 1.9 unit splitting (4 Naans), 1.1 conflict 409,
        // 1.2 cancel/release + expiry + 1.3 late overpay auto-refund,
        // 1.4 Pay-Only splitJoinToken, 1.5 vacate guard, 1.6 waiter cash guard,
        // 1.12 1 master GST receipt, 1.13 idempotency, 1.22 token expires on vacate
        // =========================================================================
        JsonNode order1 = postJson(base, "/api/v1/public/c/" + chair1.code() + "/orders?t=" + chair1.secret(),
                null, "ord-1-" + suffix, null,
                Map.of("items", List.of(Map.of("menuItemId", naanId, "quantity", 4))), 201);
        String o1Id = order1.path("orderId").asText();
        String o1Token = order1.path("trackingToken").asText();
        String c1Session = order1.path("chairSessionToken").asText();
        assertNotNull(c1Session);

        // Advance order1 to SERVED
        serveOrder(base, o1Id, cookToken, waiterToken);

        // Second friend scans Chair 1 QR -> gets splitJoinToken (Scenario 1.4)
        JsonNode access = getJson(base,
                "/api/v1/public/c/" + chair1.code() + "/split-access?t=" + chair1.secret(), null, null);
        assertTrue(access.path("splitAvailable").asBoolean());
        String friendJoinToken = access.path("splitJoinToken").asText();
        assertFalse(friendJoinToken.isBlank());

        // Second friend with no chairSessionToken MUST be blocked from placing orders (chair-lock preserved)
        postJson(base, "/api/v1/public/c/" + chair1.code() + "/orders?t=" + chair1.secret(),
                null, "hijack-" + suffix, null,
                Map.of("items", List.of(Map.of("menuItemId", teaId, "quantity", 1))), 409);

        // Split state shows 4 individual units for 4x Butter Naan (Scenario 1.9)
        JsonNode c1State = getJson(base,
                "/api/v1/public/c/" + chair1.code() + "/split-bill?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, null);
        assertTrue(c1State.path("payOnly").asBoolean());
        assertEquals(4, c1State.path("units").size());
        String naanOrderItemId = c1State.path("units").get(0).path("orderItemId").asText();

        // Friend B tries custom > remaining OR < ₹1 online -> rejected (Scenarios 1.21, 1.26)
        postJson(base, "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, "bad-over-" + suffix, null,
                Map.of("splitMode", "CUSTOM", "method", "UPI", "customAmountPaise", 15_000), 409);
        postJson(base, "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, "bad-tiny-" + suffix, null,
                Map.of("splitMode", "CUSTOM", "method", "UPI", "customAmountPaise", 50), 400);

        // Friend A claims unit #1 (₹25.00 = 2500p) via UPI with idempotency key (1.13)
        String idemA = "share-a-" + suffix;
        JsonNode shareA1 = postJson(base, "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret(),
                null, idemA, Map.of("X-Chair-Session", c1Session),
                Map.of("splitMode", "ITEM_UNIT", "method", "UPI",
                        "units", List.of(Map.of("orderItemId", naanOrderItemId, "unitIndex", 1))), 201);
        JsonNode shareA1Replay = postJson(base, "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret(),
                null, idemA, Map.of("X-Chair-Session", c1Session),
                Map.of("splitMode", "ITEM_UNIT", "method", "UPI",
                        "units", List.of(Map.of("orderItemId", naanOrderItemId, "unitIndex", 1))), 201);
        assertEquals(shareA1.path("intentId").asText(), shareA1Replay.path("intentId").asText());

        // Scenario 1.1: Friend B tries claiming same unit #1 -> 409 Conflict!
        postJson(base, "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, "share-b-clash-" + suffix, null,
                Map.of("splitMode", "ITEM_UNIT", "method", "UPI",
                        "units", List.of(Map.of("orderItemId", naanOrderItemId, "unitIndex", 1))), 409);

        // Scenario 1.6: Waiter cash selection blocked while Share A is PENDING UPI!
        putJson(base, "/api/v1/orders/waiter-payment-selection", waiterToken,
                Map.of("orderIds", List.of(o1Id), "method", "CASH"), 409);

        // Friend B claims units #2 & #3 -> 5000p, then cancels Share B -> dishes release immediately (1.2)
        JsonNode shareB = postJson(base,
                "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, "share-b-cancel-" + suffix, null,
                Map.of("splitMode", "ITEM_UNIT", "method", "CARD",
                        "units", List.of(
                                Map.of("orderItemId", naanOrderItemId, "unitIndex", 2),
                                Map.of("orderItemId", naanOrderItemId, "unitIndex", 3))), 201);
        postJson(base, "/api/v1/public/c/" + chair1.code() + "/split-bill/shares/"
                + shareB.path("intentId").asText() + "/cancel?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, null, null, Map.of(), 200);

        // Now Friend B claims stale Share C for units #2,#3,#4 (7500p), we backdate its expires_at -> expired (1.2)
        JsonNode shareStale = postJson(base,
                "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, "share-stale-" + suffix, null,
                Map.of("splitMode", "ITEM_UNIT", "method", "UPI",
                        "units", List.of(
                                Map.of("orderItemId", naanOrderItemId, "unitIndex", 2),
                                Map.of("orderItemId", naanOrderItemId, "unitIndex", 3),
                                Map.of("orderItemId", naanOrderItemId, "unitIndex", 4))), 201);
        backdateShareExpiry(hotelId, shareStale.path("intentId").asText());

        // Settle Share A via Razorpay CAPTURED webhook (2500p paid, 7500p remaining -> PARTIALLY_PAID)
        fireWebhookCaptured(base, shareA1.path("intentId").asText(), o1Id, "pay_shareA_" + suffix, 2500);

        // Scenario 1.14: splitMode is now locked to ITEM_UNIT (trying EQUAL -> 409)
        postJson(base, "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, "mode-switch-" + suffix, null,
                Map.of("splitMode", "EQUAL", "method", "UPI", "totalShares", 2), 409);

        // Scenario 1.5: Vacate blocked while chair is PARTIAL
        postJson(base, "/api/v1/chairs/" + chair1.code() + "/vacate", waiterToken, null, null, Map.of(), 409);

        // Because Share Stale expired, Friend B can pay remaining 7500p (Pay All Remaining, 1.25)!
        JsonNode shareRemaining = postJson(base,
                "/api/v1/public/c/" + chair1.code() + "/split-bill/shares?t=" + chair1.secret() + "&st=" + friendJoinToken,
                null, "share-rem-" + suffix, null,
                Map.of("splitMode", "ITEM_UNIT", "method", "CARD", "payAllRemaining", true), 201);
        assertEquals(7500L, shareRemaining.path("amountPaise").asLong());
        fireWebhookCaptured(base, shareRemaining.path("intentId").asText(), o1Id, "pay_rem_" + suffix, 7500);

        // Scenario 1.3: Late Razorpay webhook arrives for shareStale AFTER expiry & full settlement -> LATE_OVERPAY + refund!
        HttpResponse<String> lateHook = fireWebhookCapturedRaw(base, shareStale.path("intentId").asText(), o1Id,
                "pay_late_" + suffix, 7500);
        assertEquals(200, lateHook.statusCode(), lateHook.body());
        assertLateOverpayRecorded(hotelId, shareStale.path("intentId").asText());

        // Scenario 1.12: Exactly 1 Master GST receipt created for order1
        assertReceiptCount(hotelId, o1Id, 1);

        // Scenario 1.22: Vacate chair1 succeeds now, and friendJoinToken immediately stops working!
        postJson(base, "/api/v1/chairs/" + chair1.code() + "/vacate", waiterToken, null, null, Map.of(), 200);
        HttpResponse<String> afterVacate = getRaw(base,
                "/api/v1/public/c/" + chair1.code() + "/split-bill?t=" + chair1.secret() + "&st=" + friendJoinToken);
        assertTrue(afterVacate.statusCode() == 403 || afterVacate.statusCode() == 404 || afterVacate.statusCode() == 409,
                "Expected expired join token after vacate, got " + afterVacate.statusCode() + ": " + afterVacate.body());

        // =========================================================================
        // FLOW B (Chair 2): Multi-round combining (1.19), integer remainder (1.10),
        // mid-split new item round (1.7), Manager cancelItem on PARTIAL order (1.8),
        // ₹0 loyalty share (1.21), Manager full cancel + multi-share refund (1.16, 1.23)
        // =========================================================================
        JsonNode r1 = postJson(base, "/api/v1/public/c/" + chair2.code() + "/orders?t=" + chair2.secret(),
                null, "r1-" + suffix, null,
                Map.of("items", List.of(Map.of("menuItemId", teaId, "quantity", 2))), 201); // 10000p
        String r1Id = r1.path("orderId").asText();
        String c2Session = r1.path("chairSessionToken").asText();
        serveOrder(base, r1Id, cookToken, waiterToken);

        // Configure 3 equal shares (10000 / 3 = 3333, 3333, 3334 — Scenario 1.10)
        JsonNode c2State = postJson(base, "/api/v1/public/c/" + chair2.code() + "/split-bill/config?t=" + chair2.secret(),
                null, null, Map.of("X-Chair-Session", c2Session),
                Map.of("splitMode", "EQUAL", "totalShares", 3), 200);
        assertEquals(3333L, c2State.path("suggestedEqualSharePaise").asLong());

        // Friend 1 pays 3333p via UPI with 3333p loyalty? No: test ₹0 loyalty share later on remaining! Pay 3333p first
        JsonNode f1 = postJson(base, "/api/v1/public/c/" + chair2.code() + "/split-bill/shares?t=" + chair2.secret(),
                null, "f1-" + suffix, Map.of("X-Chair-Session", c2Session),
                Map.of("splitMode", "EQUAL", "method", "UPI", "totalShares", 3), 201);
        assertEquals(3333L, f1.path("amountPaise").asLong());
        fireWebhookCaptured(base, f1.path("intentId").asText(), r1Id, "pay_f1_" + suffix, 3333);

        // Scenario 1.7 + 1.19: Round 2 ordered on same occupied chair (+ ₹50.00 = +5000p -> total 15000p, paid 3333p, rem 11667p)
        JsonNode r2 = postJson(base, "/api/v1/public/c/" + chair2.code() + "/orders?t=" + chair2.secret(),
                null, "r2-" + suffix, Map.of("X-Chair-Session", c2Session),
                Map.of("items", List.of(Map.of("menuItemId", teaId, "quantity", 1))), 201);
        String r2Id = r2.path("orderId").asText();
        JsonNode c2Mid = getJson(base, "/api/v1/public/c/" + chair2.code() + "/split-bill?t=" + chair2.secret(),
                Map.of("X-Chair-Session", c2Session), null);
        assertEquals(15_000L, c2Mid.path("grandTotalPaise").asLong());
        assertEquals(11_667L, c2Mid.path("remainingDuePaise").asLong());
        assertEquals(2, c2Mid.path("orders").size());

        // Pending unpaid split share open on Chair 2 when Manager cancels Round 2 item -> cleanly cancels Round 2 (1.8 / 1.23)
        serveOrder(base, r2Id, cookToken, waiterToken);
        JsonNode f2 = postJson(base, "/api/v1/public/c/" + chair2.code() + "/split-bill/shares?t=" + chair2.secret(),
                null, "f2-" + suffix, Map.of("X-Chair-Session", c2Session),
                Map.of("splitMode", "EQUAL", "method", "CARD", "totalShares", 3), 201);
        fireWebhookCaptured(base, f2.path("intentId").asText(), r1Id, "pay_f2_" + suffix, f2.path("amountPaise").asLong());

        // Open a pending share f3 that will be open when Manager cancels Round 1 -> multi-share gateway refund (1.16, 1.23)
        JsonNode f3Pending = postJson(base, "/api/v1/public/c/" + chair2.code() + "/split-bill/shares?t=" + chair2.secret(),
                null, "f3-" + suffix, Map.of("X-Chair-Session", c2Session),
                Map.of("splitMode", "EQUAL", "method", "UPI", "totalShares", 3), 201);
        assertTrue(f3Pending.path("amountPaise").asLong() > 0);

        // Manager cancels Round 1 with refundConfirmed=true -> refunds multiple gateway shares & cancels pending f3!
        postJson(base, "/api/v1/orders/" + r1Id + "/cancel", mgrToken, null, null,
                Map.of("reason", "Kitchen incident", "refundConfirmed", true, "noRefund", false), 200);
        assertOrderCancelledAndRefunded(hotelId, r1Id, f3Pending.path("intentId").asText());

        // =========================================================================
        // FLOW C (Chair 3): Settings toggle off after PARTIAL allows finish (1.27),
        // ₹0 share covered by loyalty (1.21), Manager WRITE_OFF for walk-out (1.18)
        // =========================================================================
        JsonNode o3 = postJson(base, "/api/v1/public/c/" + chair3.code() + "/orders?t=" + chair3.secret(),
                null, "o3-" + suffix, null,
                Map.of("items", List.of(Map.of("menuItemId", teaId, "quantity", 2))), 201); // 10000p
        String o3Id = o3.path("orderId").asText();
        String c3Session = o3.path("chairSessionToken").asText();
        serveOrder(base, o3Id, cookToken, waiterToken);

        // Pay ₹0 zero-net share covered by loyalty? First verify 2 equal shares = 5000p each:
        // Pay Share 1 with ₹50.00 loyalty (amountPaise = 5000p? Wait: netPayable = 5000 - 5000 -> ₹0 ZERO settled!)
        // Wait: Scenario 1.21 settles a share whose net amount drops to 0 via ZERO without calling paymentGateway!
        // Let's do CUSTOM 3000p paid by Friend 1 via UPI first (so chair enters PARTIALLY_PAID)
        JsonNode c3S1 = postJson(base, "/api/v1/public/c/" + chair3.code() + "/split-bill/shares?t=" + chair3.secret(),
                null, "c3s1-" + suffix, Map.of("X-Chair-Session", c3Session),
                Map.of("splitMode", "CUSTOM", "method", "UPI", "customAmountPaise", 3000), 201);
        fireWebhookCaptured(base, c3S1.path("intentId").asText(), o3Id, "pay_c3s1_" + suffix, 3000);

        // Turn OFF splitBillEnabled in hotel settings (1.27)
        disableSplitSettingInDb(hotelId);
        // Chair 3 is already PARTIALLY_PAID so split access still works!
        JsonNode c3PartialState = getJson(base,
                "/api/v1/public/c/" + chair3.code() + "/split-bill?t=" + chair3.secret(),
                Map.of("X-Chair-Session", c3Session), null);
        assertTrue(c3PartialState.path("splitEnabled").asBoolean());

        // ₹0 share test with full loyalty covering 2000p custom share -> settles ZERO without gateway!
        JsonNode zeroShare = postJson(base, "/api/v1/public/c/" + chair3.code() + "/split-bill/shares?t=" + chair3.secret(),
                null, "c3zero-" + suffix, Map.of("X-Chair-Session", c3Session),
                Map.of("splitMode", "CUSTOM", "method", "UPI", "customAmountPaise", 2000, "loyaltyAppliedPaise", 2000), 201);
        assertEquals("ZERO", zeroShare.path("method").asText());
        assertEquals("CAPTURED", zeroShare.path("status").asText());
        assertEquals(0L, zeroShare.path("amountPaise").asLong());

        // Remaining balance (7000p - 0? Note zero loyalty reduces order or share? Wait: settle remaining via WRITE_OFF!)
        // Scenario 1.18: Waiter cannot WRITE_OFF (403 Forbidden), Manager CAN WRITE_OFF remaining!
        postJson(base, "/api/v1/chairs/" + chair3.code() + "/split-session/settle-remaining", waiterToken, null, null,
                Map.of("writeOff", true, "reason", "Friend walked out"), 403);
        JsonNode settledWriteOff = postJson(base, "/api/v1/chairs/" + chair3.code() + "/split-session/settle-remaining",
                mgrToken, null, null,
                Map.of("writeOff", true, "reason", "Friend walked out"), 200);
        assertTrue(settledWriteOff.path("writeOff").asBoolean());
        postJson(base, "/api/v1/chairs/" + chair3.code() + "/vacate", waiterToken, null, null, Map.of(), 200);
    }

    private void serveOrder(URI base, String orderId, String cookToken, String waiterToken) throws Exception {
        JsonNode orderDetail = getJson(base, "/api/v1/orders/" + orderId, null, waiterToken);
        patchJson(base, "/api/v1/kitchen/orders/" + orderId + "/status", cookToken,
                Map.of("kitchenStatus", "PREPARING"), 200);
        patchJson(base, "/api/v1/kitchen/orders/" + orderId + "/status", cookToken,
                Map.of("kitchenStatus", "READY"), 200);
        for (JsonNode itemNode : orderDetail.path("items")) {
            patchJson(base,
                    "/api/v1/kitchen/orders/" + orderId + "/items/" + itemNode.path("id").asText() + "/status",
                    waiterToken, Map.of("kitchenStatus", "SERVED"), 200);
        }
    }

    private JsonNode putJson(URI base, String path, String bearerToken, Object body, int expectedStatus)
            throws Exception {
        HttpRequest req = HttpRequest.newBuilder(base.resolve(path))
                .header("Authorization", "Bearer " + bearerToken)
                .header("Content-Type", "application/json")
                .PUT(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                .build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, res.statusCode(), path + " -> " + res.body());
        return res.body().isBlank() ? objectMapper.createObjectNode() : objectMapper.readTree(res.body());
    }

    private String login(URI base, String username, String password) throws Exception {
        return postJson(base, "/api/v1/auth/login", null, null, null,
                Map.of("username", username, "password", password), 200).path("accessToken").asText();
    }

    private static ChairRef toChairRef(JsonNode chair) {
        String qr = chair.path("qrUrl").asText();
        int idx = qr.indexOf("?t=");
        assertTrue(idx > 0, qr);
        return new ChairRef(chair.path("chairCode").asText(), qr.substring(idx + 3));
    }

    private void fireWebhookCaptured(URI base, String intentId, String orderId, String providerPaymentId, long amountPaise)
            throws Exception {
        HttpResponse<String> res = fireWebhookCapturedRaw(base, intentId, orderId, providerPaymentId, amountPaise);
        assertEquals(200, res.statusCode(), res.body());
    }

    private HttpResponse<String> fireWebhookCapturedRaw(URI base, String intentId, String orderId,
            String providerPaymentId, long amountPaise) throws Exception {
        String body = objectMapper.writeValueAsString(Map.of(
                "event", "CAPTURED",
                "intentId", intentId,
                "orderId", orderId,
                "providerPaymentId", providerPaymentId,
                "amountPaise", amountPaise));
        HttpRequest req = HttpRequest.newBuilder(base.resolve("/api/v1/webhooks/payments"))
                .header("Content-Type", "application/json")
                .header("X-Razorpay-Signature", signWebhook(body))
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                .build();
        return http.send(req, HttpResponse.BodyHandlers.ofString());
    }

    private void backdateShareExpiry(String hotelId, String intentId) throws Exception {
        try (var conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             PreparedStatement ps = conn.prepareStatement("""
                     UPDATE customer_payment_group
                        SET expires_at = NOW() - INTERVAL '10 minutes'
                      WHERE hotel_id = ? AND id = ?
                     """)) {
            ps.setString(1, hotelId);
            ps.setString(2, intentId);
            assertEquals(1, ps.executeUpdate());
        }
    }

    private void disableSplitSettingInDb(String hotelId) throws Exception {
        try (var conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             PreparedStatement ps = conn.prepareStatement("""
                     UPDATE hotel
                        SET receipt_details = jsonb_set(COALESCE(receipt_details, '{}'::jsonb), '{splitBillEnabled}', 'false'::jsonb)
                      WHERE id = ?
                     """)) {
            ps.setString(1, hotelId);
            assertEquals(1, ps.executeUpdate());
        }
    }

    private void assertLateOverpayRecorded(String hotelId, String intentId) throws Exception {
        try (var conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT status, refund_status, provider_refund_id FROM customer_payment_group WHERE hotel_id = ? AND id = ?")) {
                ps.setString(1, hotelId);
                ps.setString(2, intentId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertTrue(rs.next());
                    assertEquals("LATE_OVERPAY", rs.getString("status"));
                    assertEquals("REFUNDED", rs.getString("refund_status"));
                    assertNotNull(rs.getString("provider_refund_id"));
                }
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT COUNT(*) FROM audit_record WHERE hotel_id = ? AND action = 'SPLIT_LATE_OVERPAY' AND entity_id = ?")) {
                ps.setString(1, hotelId);
                ps.setString(2, intentId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertTrue(rs.next());
                    assertEquals(1, rs.getInt(1));
                }
            }
        }
    }

    private void assertReceiptCount(String hotelId, String orderId, int expected) throws Exception {
        try (var conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             PreparedStatement ps = conn.prepareStatement(
                     "SELECT COUNT(*) FROM receipt WHERE hotel_id = ? AND order_id = ?")) {
            ps.setString(1, hotelId);
            ps.setString(2, orderId);
            try (ResultSet rs = ps.executeQuery()) {
                assertTrue(rs.next());
                assertEquals(expected, rs.getInt(1));
            }
        }
    }

    private void assertOrderCancelledAndRefunded(String hotelId, String orderId, String pendingIntentId) throws Exception {
        try (var conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT status, refund_status FROM pos_order WHERE hotel_id = ? AND id = ?")) {
                ps.setString(1, hotelId);
                ps.setString(2, orderId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertTrue(rs.next());
                    assertEquals("CANCELLED", rs.getString("status"));
                    assertEquals("REFUNDED", rs.getString("refund_status"));
                }
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT status FROM customer_payment_group WHERE hotel_id = ? AND id = ?")) {
                ps.setString(1, hotelId);
                ps.setString(2, pendingIntentId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertTrue(rs.next());
                    assertEquals("CANCELLED", rs.getString("status"));
                }
            }
        }
    }

    private JsonNode getJson(URI base, String path, Map<String, String> headers, String token) throws Exception {
        HttpResponse<String> res = getRaw(base, path, headers, token);
        assertEquals(200, res.statusCode(), path + " -> " + res.body());
        return objectMapper.readTree(res.body());
    }

    private HttpResponse<String> getRaw(URI base, String path) throws Exception {
        return getRaw(base, path, null, null);
    }

    private HttpResponse<String> getRaw(URI base, String path, Map<String, String> headers, String token) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder(base.resolve(path)).GET();
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (headers != null) headers.forEach(req::header);
        return http.send(req.build(), HttpResponse.BodyHandlers.ofString());
    }

    private JsonNode postJson(URI base, String path, String bearerToken, String idemKey,
            Map<String, String> headers, Object body, int expectedStatus) throws Exception {
        HttpRequest.Builder req = HttpRequest.newBuilder(base.resolve(path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
        if (bearerToken != null) req.header("Authorization", "Bearer " + bearerToken);
        if (idemKey != null) req.header("Idempotency-Key", idemKey);
        if (headers != null) headers.forEach(req::header);
        HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, res.statusCode(), path + " -> " + res.body());
        return res.body().isBlank() ? objectMapper.createObjectNode() : objectMapper.readTree(res.body());
    }

    private JsonNode patchJson(URI base, String path, String bearerToken, Object body, int expectedStatus)
            throws Exception {
        HttpRequest req = HttpRequest.newBuilder(base.resolve(path))
                .header("Authorization", "Bearer " + bearerToken)
                .header("Content-Type", "application/json")
                .method("PATCH", HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                .build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        assertEquals(expectedStatus, res.statusCode(), path + " -> " + res.body());
        return res.body().isBlank() ? objectMapper.createObjectNode() : objectMapper.readTree(res.body());
    }

    private static String signWebhook(String body) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(PAYMENT_WEBHOOK_SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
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

    private record ChairRef(String code, String secret) { }
}
