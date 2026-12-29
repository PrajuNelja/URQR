package com.nelja.urqr.common.printing;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import static org.junit.jupiter.api.Assertions.*;

/** Uses a fresh disposable database, all real migrations and the existing clean-hotel fixture. */
@Testcontainers(disabledWithoutDocker = true)
class KitchenPrintJobPersistenceTest {
    private static final String HOTEL = "PRACLEAN001";
    private static final String NODE = "qa-print-node";
    private static final String ORDER = "10000000-0000-0000-0000-000000000010";
    private static final String ADDON = "10000000-0000-0000-0000-000000000020";
    // Ephemeral synthetic credentials for this disposable database only.
    private static final String APP_PASSWORD = UUID.randomUUID().toString();

    @Container
    private static final PostgreSQLContainer POSTGRES =
            new PostgreSQLContainer("postgres:18.7-alpine")
                    .withDatabaseName("urqr")
                    .withUsername("urqr")
                    .withPassword(UUID.randomUUID().toString());

    @BeforeAll
    static void migrateAndSeed() throws Exception {
        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .placeholders(Map.of("appDbPassword", APP_PASSWORD))
                .load().migrate();
        try (Connection owner = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            ScriptUtils.executeSqlScript(owner, new EncodedResource(
                    new FileSystemResource("scripts/seed_clean_hotel.sql"), StandardCharsets.UTF_8));
            try (Statement sql = owner.createStatement()) {
                sql.executeUpdate("""
                    INSERT INTO menu_category (id, hotel_id, name, active)
                    VALUES ('10000000-0000-0000-0000-000000000001', 'PRACLEAN001', 'QA Printer Menu', TRUE)
                    """);
                sql.executeUpdate("""
                    INSERT INTO menu_item (id, hotel_id, category_id, name, price, available, active, kitchen_station)
                    VALUES
                    ('10000000-0000-0000-0000-000000000002', 'PRACLEAN001', '10000000-0000-0000-0000-000000000001', 'Paneer Tikka', 100, TRUE, TRUE, 'GRILL'),
                    ('10000000-0000-0000-0000-000000000003', 'PRACLEAN001', '10000000-0000-0000-0000-000000000001', 'Lime Soda', 50, TRUE, TRUE, 'BEVERAGES'),
                    ('10000000-0000-0000-0000-000000000004', 'PRACLEAN001', '10000000-0000-0000-0000-000000000001', 'QA Dessert', 30, TRUE, TRUE, 'DESSERTS')
                    """);
                sql.executeUpdate("""
                    INSERT INTO pos_order
                      (id, hotel_id, order_number, status, payment_status, subtotal, discount_total,
                       tax_total, grand_total, created_by, created_at, updated_at, refund_status,
                       refunded_amount, kitchen_status, kitchen_updated_at, order_source)
                    VALUES ('10000000-0000-0000-0000-000000000010', 'PRACLEAN001', 'QA-KOT-101',
                            'OPEN', 'UNPAID', 180, 0, 0, 180, (SELECT id FROM staff_user WHERE hotel_id = 'PRACLEAN001' ORDER BY id LIMIT 1), clock_timestamp(),
                            clock_timestamp(), 'NONE', 0, 'QUEUED', clock_timestamp(), 'POS')
                    """);
                sql.executeUpdate("""
                    INSERT INTO order_item
                      (id, hotel_id, order_id, menu_item_id, name_snapshot, price_snapshot, quantity,
                       discount_amount, tax_cgst, tax_sgst, tax_vat, line_total, created_at, customer_note, addons)
                    VALUES
                    ('10000000-0000-0000-0000-000000000011', 'PRACLEAN001', '10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000002', 'Paneer Tikka', 100, 1, 0, 0, 0, 0, 100, clock_timestamp(), 'No chilli', '["Extra sauce"]'::jsonb),
                    ('10000000-0000-0000-0000-000000000012', 'PRACLEAN001', '10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000003', 'Lime Soda', 50, 1, 0, 0, 0, 0, 50, clock_timestamp(), NULL, '[]'::jsonb),
                    ('10000000-0000-0000-0000-000000000013', 'PRACLEAN001', '10000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000004', 'QA Dessert', 30, 1, 0, 0, 0, 0, 30, clock_timestamp(), NULL, '[]'::jsonb)
                    """);

            }
        }
    }

    private static <T> T inTenant(JdbcTemplate jdbc, TransactionTemplate tx, String hotel,
            Supplier<T> work) {
        return tx.execute(status -> {
            jdbc.queryForObject("SELECT set_config('app.hotel_id', ?, true)", String.class, hotel);
            return work.get();
        });
    }

    @Test
    void realOrderCaptureSupportsStationIsolationRoundsRetriesAndRls() {
        DriverManagerDataSource ds = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), "urqr_app", APP_PASSWORD);
        JdbcTemplate jdbc = new JdbcTemplate(ds);
        TransactionTemplate tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
        KitchenPrintJobService jobs = new KitchenPrintJobService(jdbc, new ObjectMapper(), """
                [{"hotelId":"PRACLEAN001","nodeId":"qa-print-node",
                  "stationPrinters":{"GRILL":"printer-a","BEVERAGES":"printer-b"}}]
                """);

        // Repeat capture intentionally to exercise the real database unique constraint.
        List<KitchenPrintJobService.JobSummary> initial = inTenant(jdbc, tx, HOTEL, () -> {
            jobs.captureInitial(HOTEL, ORDER);
            jobs.captureInitial(HOTEL, ORDER);
            return jobs.list(HOTEL);
        });
        assertEquals(3, initial.size());
        // Simulate the existing additional-round transaction after the original KOT snapshot.
        List<KitchenPrintJobService.JobSummary> captured = inTenant(jdbc, tx, HOTEL, () -> {
            jdbc.update("""
                    UPDATE order_item SET quantity = 3, line_total = 150
                     WHERE hotel_id = ? AND id = '10000000-0000-0000-0000-000000000012'
                    """, HOTEL);
            jdbc.update("""
                    UPDATE pos_order SET subtotal = 280, grand_total = 280, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                    """, HOTEL, ORDER);
            jdbc.update("""
                    INSERT INTO kitchen_addon_ticket
                      (id, hotel_id, order_id, round_number, kitchen_status, created_at, kitchen_updated_at)
                    VALUES ('10000000-0000-0000-0000-000000000020', 'PRACLEAN001',
                            '10000000-0000-0000-0000-000000000010', 2, 'QUEUED', clock_timestamp(), clock_timestamp())
                    """);
            jdbc.update("""
                    INSERT INTO kitchen_addon_ticket_item
                      (id, hotel_id, ticket_id, menu_item_id, name_snapshot, quantity, customer_note, addons)
                    VALUES ('10000000-0000-0000-0000-000000000021', 'PRACLEAN001',
                            '10000000-0000-0000-0000-000000000020', '10000000-0000-0000-0000-000000000003',
                            'Lime Soda', 2, 'Extra ice', '[]'::jsonb)
                    """);
            jobs.captureAddon(HOTEL, ADDON);
            jobs.captureAddon(HOTEL, ADDON);
            return jobs.list(HOTEL);
        });
        assertEquals(4, captured.size(), "Three initial stations and one additional round; no duplicates");
        Map<String, KitchenPrintJobService.JobSummary> byId = captured.stream().collect(
                Collectors.toMap(KitchenPrintJobService.JobSummary::jobId, row -> row));
        String grill = KitchenPrintJobService.jobId(HOTEL, ORDER, "GRILL");
        String beverage = KitchenPrintJobService.jobId(HOTEL, ORDER, "BEVERAGES");
        String dessert = KitchenPrintJobService.jobId(HOTEL, ORDER, "DESSERTS");
        String extra = KitchenPrintJobService.jobId(HOTEL, ADDON, "BEVERAGES");
        assertEquals("BLOCKED", byId.get(dessert).status());
        assertEquals(2, byId.get(extra).roundNumber());
        assertNotEquals(beverage, extra);

        List<KitchenPrintJobService.ClaimedJob> claimed = inTenant(jdbc, tx, HOTEL,
                () -> jobs.claim(HOTEL, NODE));
        assertEquals(3, claimed.size(), "An unmapped station must never be delivered");
        Map<String, JsonNode> payload = claimed.stream().collect(Collectors.toMap(
                KitchenPrintJobService.ClaimedJob::jobId, KitchenPrintJobService.ClaimedJob::request));
        assertFalse(payload.containsKey(dessert));
        assertPayload(payload.get(grill), grill, "GRILL", "printer-a", "Paneer Tikka", 1);
        assertPayload(payload.get(beverage), beverage, "BEVERAGES", "printer-b", "Lime Soda", 1);
        assertPayload(payload.get(extra), extra, "BEVERAGES", "printer-b", "Lime Soda", 2);
        assertEquals("No chilli", payload.get(grill).path("items").get(0).path("notes").asText());
        assertEquals("Extra sauce", payload.get(grill).path("items").get(0).path("modifiers").get(0).asText());
        assertEquals("Extra ice", payload.get(extra).path("items").get(0).path("notes").asText());

        List<KitchenPrintJobService.ClaimedJob> immediateRepeat = inTenant(jdbc, tx, HOTEL,
                () -> jobs.claim(HOTEL, NODE));
        assertTrue(immediateRepeat.isEmpty(), "Claim backoff prevents immediate repeated delivery");

        inTenant(jdbc, tx, HOTEL, () -> {
            jobs.acknowledge(HOTEL, NODE, grill, "ROUTED_SENT");
            jobs.acknowledge(HOTEL, NODE, grill, "ROUTED_PENDING"); // Late response must not downgrade SENT.
            jobs.acknowledge(HOTEL, NODE, beverage, "ROUTED_PENDING");
            jobs.acknowledge(HOTEL, NODE, extra, "ROUTED_UNKNOWN");
            return null;
        });
        // Simulate the retry interval elapsing without a wall-clock sleep, in this test DB only.
        List<KitchenPrintJobService.ClaimedJob> retry = inTenant(jdbc, tx, HOTEL, () -> {
            jdbc.update("UPDATE kitchen_print_job SET next_attempt_at = clock_timestamp() - INTERVAL '1 second' WHERE hotel_id = ? AND job_id = ?", HOTEL, beverage);
            return jobs.claim(HOTEL, NODE);
        });
        assertEquals(1, retry.size());
        assertEquals(beverage, retry.getFirst().jobId());
        assertEquals(payload.get(beverage), retry.getFirst().request(), "Retry must use the same immutable payload");

        List<KitchenPrintJobService.JobSummary> finalRows = inTenant(jdbc, tx, HOTEL, () -> {
            jobs.acknowledge(HOTEL, NODE, beverage, "ROUTED_SENT");
            return jobs.list(HOTEL);
        });
        Map<String, String> states = finalRows.stream().collect(Collectors.toMap(
                KitchenPrintJobService.JobSummary::jobId, KitchenPrintJobService.JobSummary::status));
        assertEquals("SENT", states.get(grill));
        assertEquals("SENT", states.get(beverage));
        assertEquals("UNKNOWN", states.get(extra));
        assertEquals("BLOCKED", states.get(dessert));
        assertTrue(inTenant(jdbc, tx, HOTEL, () -> jobs.claim(HOTEL, NODE)).isEmpty());
        Integer otherHotelCount = inTenant(jdbc, tx, "QA_OTHER_HOTEL", () ->
                jdbc.queryForObject("SELECT count(*) FROM kitchen_print_job", Integer.class));
        assertNotNull(otherHotelCount);
        assertEquals(0, otherHotelCount.intValue());
        KitchenPrintJobBridgeSmokeSupport.verifyIfConfigured(payload.get(grill), payload.get(beverage), payload.get(extra));
        KitchenPrintJobBridgeSmokeSupport.verifyIfConfigured(payload.get(grill), payload.get(beverage), payload.get(extra));
    }

    private static void assertPayload(JsonNode request, String jobId, String station, String printer,
            String name, int quantity) {
        assertNotNull(request);
        assertEquals(HOTEL, request.path("tenantId").asText());
        assertEquals(jobId, request.path("printJobId").asText());
        assertEquals(station, request.path("stationId").asText());
        assertEquals(printer, request.path("printerId").asText());
        assertEquals("kot", request.path("documentType").asText());
        assertFalse(request.path("openCashDrawer").asBoolean());
        assertEquals(1, request.path("items").size());
        assertEquals(name, request.path("items").get(0).path("name").asText());
        assertEquals(quantity, request.path("items").get(0).path("quantity").asInt());
    }
}
