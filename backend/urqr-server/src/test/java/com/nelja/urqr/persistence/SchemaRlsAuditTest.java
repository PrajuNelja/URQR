package com.nelja.urqr.persistence;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers(disabledWithoutDocker = true)
class SchemaRlsAuditTest {

    private static final String APP_PASSWORD = "schema-audit-test-password";

    @Container
    private static final PostgreSQLContainer POSTGRES =
            new PostgreSQLContainer("postgres:18.7-alpine")
                    .withDatabaseName("urqr")
                    .withUsername("urqr")
                    .withPassword("test-migration-password");

    @BeforeAll
    static void migrateAllVersions() {
        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .placeholders(Map.of("appDbPassword", APP_PASSWORD))
                .load()
                .migrate();
    }

    @Test
    void everyHotelScopedTableHasForcedHotelRlsAndRuntimeReadGrant() throws Exception {
        List<String> tenantTables;
        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement();
                ResultSet result = statement.executeQuery("""
                        SELECT table_name
                          FROM information_schema.columns
                         WHERE table_schema = current_schema()
                           AND column_name = 'hotel_id'
                         GROUP BY table_name
                         ORDER BY table_name
                        """)) {
            java.util.ArrayList<String> names = new java.util.ArrayList<>();
            while (result.next()) names.add(result.getString(1));
            tenantTables = List.copyOf(names);
        }
        assertFalse(tenantTables.isEmpty(), "Schema audit should find tenant-owned tables");

        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement()) {
            for (String table : tenantTables) {
                String safeTable = table.replace("'", "''");
                try (ResultSet flags = statement.executeQuery("""
                        SELECT relation.relrowsecurity, relation.relforcerowsecurity,
                               has_table_privilege('urqr_app', relation.oid, 'SELECT')
                          FROM pg_class relation
                          JOIN pg_namespace schema ON schema.oid = relation.relnamespace
                         WHERE schema.nspname = current_schema() AND relation.relname = '%s'
                        """.formatted(safeTable))) {
                    assertTrue(flags.next(), "Missing catalog entry for " + table);
                    assertTrue(flags.getBoolean(1), table + " must enable row-level security");
                    assertTrue(flags.getBoolean(2), table + " must force row-level security");
                    assertTrue(flags.getBoolean(3), "urqr_app must have SELECT on " + table);
                }
                try (ResultSet policy = statement.executeQuery("""
                        SELECT count(*)
                          FROM pg_policies
                         WHERE schemaname = current_schema()
                           AND tablename = '%s'
                           AND policyname = 'hotel_isolation'
                           AND (coalesce(qual, '') ILIKE '%%app.hotel_id%%'
                                OR coalesce(with_check, '') ILIKE '%%app.hotel_id%%')
                        """.formatted(safeTable))) {
                    policy.next();
                    assertTrue(policy.getLong(1) > 0,
                            table + " must have a hotel_isolation policy bound to app.hotel_id");
                }
            }
        }
    }

    @Test
    void platformAuditRowsRequirePlatformAdministrationContext() throws Exception {
        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement();
                ResultSet catalog = statement.executeQuery("""
                        SELECT relation.relrowsecurity, relation.relforcerowsecurity,
                               count(policy.policyname) FILTER (WHERE policy.policyname = 'platform_audit_admin_only')
                          FROM pg_class relation
                          JOIN pg_namespace schema ON schema.oid = relation.relnamespace
                          LEFT JOIN pg_policies policy
                            ON policy.schemaname = schema.nspname AND policy.tablename = relation.relname
                         WHERE schema.nspname = current_schema() AND relation.relname = 'platform_audit_record'
                         GROUP BY relation.relrowsecurity, relation.relforcerowsecurity
                        """)) {
            assertTrue(catalog.next());
            assertTrue(catalog.getBoolean(1));
            assertTrue(catalog.getBoolean(2));
            assertEquals(1, catalog.getLong(3));
        }
    }

    @Test
    void propertyAdminRowsRequirePlatformGroupOrCredentialBootstrapContext() throws Exception {
        String groupA = "RLS_OWNER_GROUP_A";
        String groupB = "RLS_OWNER_GROUP_B";
        String adminA = "PA-RLS-OWNER-A";
        String adminB = "PA-RLS-OWNER-B";
        String usernameA = "rls-owner-a";
        String usernameB = "rls-owner-b";
        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement()) {
            statement.executeUpdate("""
                    INSERT INTO hotel_group (id, name, status)
                    VALUES ('RLS_OWNER_GROUP_A', 'RLS Owner Group A', 'ACTIVE'),
                           ('RLS_OWNER_GROUP_B', 'RLS Owner Group B', 'ACTIVE')
                    ON CONFLICT (id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO property_admin (id, hotel_group_id, username, password_hash, status)
                    VALUES ('PA-RLS-OWNER-A', 'RLS_OWNER_GROUP_A', 'rls-owner-a', 'test-hash', 'ACTIVE'),
                           ('PA-RLS-OWNER-B', 'RLS_OWNER_GROUP_B', 'rls-owner-b', 'test-hash', 'ACTIVE')
                    ON CONFLICT (id) DO NOTHING
                    """);
        }

        try (Connection app = appConnection(); Statement statement = app.createStatement()) {
            app.setAutoCommit(false);
            statement.execute("SELECT set_config('app.hotel_group_id', '" + groupA + "', true)");
            statement.execute("SELECT set_config('app.platform_admin', 'false', true)");
            assertEquals(1, count(statement, "SELECT count(*) FROM property_admin"));
            assertEquals(0, count(statement, "SELECT count(*) FROM property_admin WHERE id = '" + adminB + "'"));
            app.commit();
        }

        try (Connection app = appConnection(); Statement statement = app.createStatement()) {
            app.setAutoCommit(false);
            statement.execute("SELECT set_config('app.property_admin_auth_username', '" + usernameB + "', true)");
            assertEquals(1, count(statement, "SELECT count(*) FROM property_admin"));
            assertEquals(0, count(statement, "SELECT count(*) FROM property_admin WHERE id = '" + adminA + "'"));
            app.commit();
        }

        try (Connection app = appConnection(); Statement statement = app.createStatement()) {
            app.setAutoCommit(false);
            statement.execute("SELECT set_config('app.platform_admin', 'true', true)");
            assertEquals(2, count(statement, "SELECT count(*) FROM property_admin"));
            app.commit();
        }

        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement();
                ResultSet catalog = statement.executeQuery("""
                        SELECT relation.relrowsecurity, relation.relforcerowsecurity,
                               count(policy.policyname) FILTER (
                                   WHERE policy.cmd = 'SELECT'
                                     AND coalesce(policy.qual, '') ILIKE '%app.hotel_group_id%'
                                     AND coalesce(policy.qual, '') ILIKE '%app.property_admin_auth_username%')
                          FROM pg_class relation
                          JOIN pg_namespace schema ON schema.oid = relation.relnamespace
                          LEFT JOIN pg_policies policy
                            ON policy.schemaname = schema.nspname AND policy.tablename = relation.relname
                         WHERE schema.nspname = current_schema() AND relation.relname = 'property_admin'
                         GROUP BY relation.relrowsecurity, relation.relforcerowsecurity
                        """)) {
            assertTrue(catalog.next());
            assertTrue(catalog.getBoolean(1), "property_admin must enable RLS");
            assertTrue(catalog.getBoolean(2), "property_admin must force RLS for the runtime role");
            assertEquals(1, catalog.getLong(3), "property_admin must have a scoped credential-read policy");
        }
    }

    @Test
    void runtimeRoleCanOnlyReadMessagesAddressedToItsHotel() throws Exception {
        String hotelA = "PLATFORMMSG_A";
        String hotelB = "PLATFORMMSG_B";
        String messageA = "d54a0a32-d8be-47bd-a1f6-78977d6c6049";
        String messageB = "0b736d64-c71c-4231-891c-455ad17884dc";
        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement()) {
            statement.executeUpdate("""
                    INSERT INTO hotel (id,name,currency_code,timezone,day_cutoff,status,created_at)
                    VALUES ('PLATFORMMSG_A','Platform Message A','INR','Asia/Kolkata','00:00','ACTIVE',now()),
                           ('PLATFORMMSG_B','Platform Message B','INR','Asia/Kolkata','00:00','ACTIVE',now())
                    ON CONFLICT (id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO platform_message
                        (id,subject,body,category,audience,created_by,created_at,valid_until)
                    VALUES ('d54a0a32-d8be-47bd-a1f6-78977d6c6049', 'For A', 'A body',
                            'GENERAL', 'SELECTED', 'platform-admin', now(), now() + INTERVAL '30 days'),
                           ('0b736d64-c71c-4231-891c-455ad17884dc', 'For B', 'B body',
                            'OFFER', 'SELECTED', 'platform-admin', now(), now() + INTERVAL '30 days')
                    ON CONFLICT (id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO platform_message_recipient (message_id, hotel_id)
                    VALUES ('d54a0a32-d8be-47bd-a1f6-78977d6c6049', 'PLATFORMMSG_A'),
                           ('0b736d64-c71c-4231-891c-455ad17884dc', 'PLATFORMMSG_B')
                    ON CONFLICT DO NOTHING
                    """);
        }
        try (Connection app = appConnection(); Statement statement = app.createStatement()) {
            app.setAutoCommit(false);
            statement.execute("SELECT set_config('app.hotel_id', '" + hotelA + "', true)");
            statement.execute("SELECT set_config('app.platform_admin', 'false', true)");
            assertEquals(1, count(statement, "SELECT count(*) FROM platform_message_recipient"));
            assertEquals(1, count(statement, "SELECT count(*) FROM platform_message"));
            assertEquals(0, count(statement,
                    "SELECT count(*) FROM platform_message WHERE id = '" + messageB + "'"));
            app.commit();
        }
    }

    @Test
    void runtimeRoleCannotReadAnotherHotelsAuditRecords() throws Exception {
        String hotelA = "RLSAUDIT_A";
        String hotelB = "RLSAUDIT_B";
        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement()) {
            statement.executeUpdate("""
                    INSERT INTO hotel (id,name,currency_code,timezone,day_cutoff,status,created_at)
                    VALUES ('RLSAUDIT_A','RLS Audit A','INR','Asia/Kolkata','00:00','ACTIVE',now()),
                           ('RLSAUDIT_B','RLS Audit B','INR','Asia/Kolkata','00:00','ACTIVE',now())
                    ON CONFLICT (id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO audit_record (id,hotel_id,action,entity,entity_id,created_at)
                    VALUES ('RLS_AUDIT_ROW_A','RLSAUDIT_A','TEST','Audit','A',now()),
                           ('RLS_AUDIT_ROW_B','RLSAUDIT_B','TEST','Audit','B',now())
                    ON CONFLICT (id) DO NOTHING
                    """);
        }
        try (Connection app = appConnection(); Statement statement = app.createStatement()) {
            app.setAutoCommit(false);
            statement.execute("SELECT set_config('app.hotel_id', '" + hotelA + "', true)");
            assertEquals(1, count(statement, "SELECT count(*) FROM audit_record"));
            assertEquals(0, count(statement,
                    "SELECT count(*) FROM audit_record WHERE hotel_id = '" + hotelB + "'"));
            app.commit();
        }
    }

    @Test
    void cleanHotelSeedIsRepeatableAndContainsGroupAndStationCookAccounts() throws Exception {
        EncodedResource seed = new EncodedResource(
                new FileSystemResource("scripts/seed_clean_hotel.sql"), StandardCharsets.UTF_8);
        try (Connection owner = ownerConnection()) {
            ScriptUtils.executeSqlScript(owner, seed);
            ScriptUtils.executeSqlScript(owner, seed);
            try (Statement statement = owner.createStatement()) {
                assertEquals(0, count(statement,
                        "SELECT count(*) FROM pos_order WHERE hotel_id = 'PRACLEAN001'"));
                assertEquals(1, count(statement,
                        "SELECT count(*) FROM hotel_group WHERE id = 'GROUP_PRACLEAN001'"));
                assertEquals(1, count(statement, """
                        SELECT count(*) FROM hotel
                         WHERE id = 'PRACLEAN001' AND hotel_group_id = 'GROUP_PRACLEAN001'
                        """));
                assertEquals(2, count(statement, """
                        SELECT count(*) FROM staff_user
                         WHERE hotel_id = 'PRACLEAN001' AND role_id = 'ROLE_PRACLEAN_COOK'
                           AND kitchen_station IN ('HOT_KITCHEN', 'BEVERAGES')
                        """));
            }
        }
    }

    @Test
    void queryPlansStayIndexBackedWithMoreThanTenThousandRows() throws Exception {
        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement()) {
            statement.executeUpdate("""
                    INSERT INTO hotel (id,name,currency_code,timezone,day_cutoff,status,created_at)
                    VALUES ('PLAN_HOTEL_A','Query Plan Hotel','INR','Asia/Kolkata','00:00','ACTIVE',now())
                    ON CONFLICT (id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO hotel (id,name,currency_code,timezone,day_cutoff,status,created_at)
                    SELECT 'PLAN_HOTEL_' || lpad(n::text, 5, '0'), 'Plan Hotel ' || n,
                           'INR','Asia/Kolkata','00:00','ACTIVE',now() - n * interval '1 second'
                      FROM generate_series(1, 10000) AS n
                    ON CONFLICT (id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO audit_record (id,hotel_id,action,entity,entity_id,created_at)
                    SELECT md5('plan-audit-' || n), 'PLAN_HOTEL_A',
                           CASE WHEN n % 5 = 0 THEN 'HOTEL_GROUP_LINKED' ELSE 'ORDER_CREATED' END,
                           CASE WHEN n % 5 = 0 THEN 'HotelGroup' ELSE 'Order' END,
                           n::text, now() - n * interval '1 second'
                      FROM generate_series(1, 50000) AS n
                    """);
            statement.executeUpdate("""
                    INSERT INTO menu_category (id,hotel_id,name,active)
                    VALUES ('PLAN_CATEGORY','PLAN_HOTEL_A','Plan Category',true)
                    ON CONFLICT (id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO menu_item (id,hotel_id,category_id,name,price,available,active,kitchen_station)
                    SELECT 'PLAN_MENU_' || lpad(n::text, 4, '0'), 'PLAN_HOTEL_A', 'PLAN_CATEGORY',
                           'Plan Menu Item ' || n, 100, n % 2 = 0, true,
                           CASE WHEN n % 2 = 0 THEN 'GRILL' ELSE 'BEVERAGES' END
                      FROM generate_series(1, 1000) AS n
                    ON CONFLICT (hotel_id,id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO pos_order (id,hotel_id,order_number,status,payment_status,subtotal,
                                           discount_total,tax_total,grand_total,created_by,created_at,updated_at,
                                           kitchen_status)
                    SELECT 'PLAN_ORDER_' || lpad(n::text, 5, '0'), 'PLAN_HOTEL_A', 'PLAN-' || n,
                           'OPEN','UNPAID',100,0,0,100,NULL,now() - n * interval '1 second',now(),
                           CASE WHEN n % 4 = 0 THEN 'SERVED' ELSE 'QUEUED' END
                      FROM generate_series(1, 12000) AS n
                    ON CONFLICT (hotel_id,id) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO order_course (id,hotel_id,order_id,course_number,label,state,fired_at)
                    SELECT 'PLAN_COURSE_' || lpad(n::text, 5, '0'), 'PLAN_HOTEL_A',
                           'PLAN_ORDER_' || lpad(n::text, 5, '0'), 1, 'Course 1', 'FIRED', now()
                      FROM generate_series(1, 12000) AS n
                    ON CONFLICT (hotel_id,order_id,course_number) DO NOTHING
                    """);
            statement.executeUpdate("""
                    INSERT INTO order_item (id,hotel_id,order_id,menu_item_id,name_snapshot,
                                            price_snapshot,quantity,line_total)
                    SELECT 'PLAN_LINE_' || lpad(n::text, 5, '0'), 'PLAN_HOTEL_A',
                           'PLAN_ORDER_' || lpad(n::text, 5, '0'),
                           'PLAN_MENU_' || lpad(((n - 1) % 1000 + 1)::text, 4, '0'),
                           'Plan Menu Item',100,1,100
                      FROM generate_series(1, 12000) AS n
                    ON CONFLICT (id) DO NOTHING
                    """);
            statement.execute("ANALYZE audit_record");
            statement.execute("ANALYZE menu_item");
            statement.execute("ANALYZE pos_order");
            statement.execute("ANALYZE order_item");
            statement.execute("ANALYZE hotel");
        }

        try (Connection app = appConnection(); Statement statement = app.createStatement()) {
            app.setAutoCommit(false);
            statement.execute("SELECT set_config('app.hotel_id','PLAN_HOTEL_A',true)");
            String auditQuery = """
                    SELECT id, action, entity, entity_id, old_value, new_value, created_at
                      FROM audit_record
                     WHERE hotel_id = 'PLAN_HOTEL_A' AND action = 'HOTEL_GROUP_LINKED'
                       AND entity = 'HotelGroup' AND created_at >= now() - interval '10 minutes'
                       AND created_at <= now()
                     ORDER BY created_at DESC LIMIT 50
                    """;
            String kitchenQuery = """
                    SELECT o.id, o.order_number, o.kitchen_status, o.created_at, o.kitchen_updated_at,
                           o.order_source, o.customer_name, t.table_code, t.label AS table_label,
                           NULL::text AS notes, i.id AS item_id, i.name_snapshot, i.quantity,
                           i.customer_note, i.addons::text AS addons, m.kitchen_station
                      FROM pos_order o
                      LEFT JOIN order_item i ON i.hotel_id = o.hotel_id AND i.order_id = o.id
                      LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
                      LEFT JOIN dining_table t ON t.hotel_id = o.hotel_id AND t.id = o.table_id
                     WHERE o.hotel_id = 'PLAN_HOTEL_A' AND o.status <> 'CANCELLED'
                       AND o.kitchen_status <> 'SERVED'
                       AND (m.kitchen_station = 'GRILL' OR m.kitchen_station = 'ALL')
                     ORDER BY o.created_at, o.id, i.id
                    """;
            String auditPlan = explain(statement, auditQuery);
            String kitchenPlan = explain(statement, kitchenQuery);
            statement.execute("SELECT set_config('app.platform_admin','true',true)");
            String platformHotelSummaryQuery = """
                    WITH page_hotels AS MATERIALIZED (
                        SELECT id, timezone FROM hotel ORDER BY created_at DESC LIMIT 20
                    ), active_table_counts AS (
                        SELECT t.hotel_id, count(*) AS active_table_count
                          FROM dining_table t
                          JOIN page_hotels page ON page.id = t.hotel_id
                         WHERE t.active
                         GROUP BY t.hotel_id
                    ), today_order_counts AS (
                        SELECT page.id AS hotel_id, count(o.id) AS today_order_count
                          FROM page_hotels page
                          LEFT JOIN pos_order o
                            ON o.hotel_id = page.id
                           AND o.created_at >= (date_trunc('day', now() AT TIME ZONE page.timezone)
                                                AT TIME ZONE page.timezone)
                           AND o.created_at < ((date_trunc('day', now() AT TIME ZONE page.timezone)
                                                + interval '1 day') AT TIME ZONE page.timezone)
                         GROUP BY page.id
                    )
                    SELECT page.id,
                           COALESCE(tables.active_table_count, 0) AS active_table_count,
                           COALESCE(orders.today_order_count, 0) AS today_order_count
                      FROM page_hotels page
                      LEFT JOIN active_table_counts tables ON tables.hotel_id = page.id
                      LEFT JOIN today_order_counts orders ON orders.hotel_id = page.id
                    """;
            String platformHotelsPlan = explain(statement, platformHotelSummaryQuery);

            double auditP95Millis = p95Millis(statement, auditQuery);
            double kitchenP95Millis = p95Millis(statement, kitchenQuery);
            double platformHotelSummaryP95Millis = p95Millis(statement, platformHotelSummaryQuery);
            app.rollback();

            System.out.println("[P10 EXPLAIN ANALYZE] audit_record filter:\n" + auditPlan);
            System.out.println("[P10 EXPLAIN ANALYZE] kitchen station orders:\n" + kitchenPlan);
            System.out.println("[P10 EXPLAIN ANALYZE] platform hotel summary:\n" + platformHotelsPlan);
            System.out.printf(java.util.Locale.ROOT,
                    "[P10 DB QUERY P95] audit=%.3f ms, kitchen=%.3f ms, platform hotel summary=%.3f ms%n",
                    auditP95Millis, kitchenP95Millis, platformHotelSummaryP95Millis);
            assertTrue(auditPlan.contains("ix_audit_record_hotel_action_entity_created_desc"), auditPlan);
            assertTrue(kitchenPlan.contains("Execution Time:"), kitchenPlan);
            assertTrue(platformHotelsPlan.contains("Execution Time:"), platformHotelsPlan);
            assertTrue(platformHotelsPlan.contains("ix_hotel_created_desc"), platformHotelsPlan);
            assertTrue(auditP95Millis < 200, "Audit database-query p95 was " + auditP95Millis + " ms");
            assertTrue(kitchenP95Millis < 200, "Kitchen database-query p95 was " + kitchenP95Millis + " ms");
            assertTrue(platformHotelSummaryP95Millis < 200,
                    "Platform hotel-summary database-query p95 was " + platformHotelSummaryP95Millis + " ms");
        }
    }

    private static double p95Millis(Statement statement, String query) throws Exception {
        for (int i = 0; i < 3; i++) executeAndDrain(statement, query);
        long[] durationsNanos = new long[30];
        for (int i = 0; i < durationsNanos.length; i++) {
            long start = System.nanoTime();
            executeAndDrain(statement, query);
            durationsNanos[i] = System.nanoTime() - start;
        }
        java.util.Arrays.sort(durationsNanos);
        int p95Index = (int) Math.ceil(durationsNanos.length * 0.95) - 1;
        return durationsNanos[p95Index] / 1_000_000.0;
    }

    private static void executeAndDrain(Statement statement, String query) throws Exception {
        try (ResultSet results = statement.executeQuery(query)) {
            while (results.next()) {
                // Drain every row so the sample includes the database driver's result transfer.
            }
        }
    }

    private static String explain(Statement statement, String query) throws Exception {
        StringBuilder plan = new StringBuilder();
        try (ResultSet result = statement.executeQuery("EXPLAIN (ANALYZE, BUFFERS) " + query)) {
            while (result.next()) plan.append(result.getString(1)).append('\n');
        }
        return plan.toString();
    }

    private static int count(Statement statement, String sql) throws Exception {
        try (ResultSet result = statement.executeQuery(sql)) {
            result.next();
            return result.getInt(1);
        }
    }

    private static Connection ownerConnection() throws Exception {
        return DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
    }

    private static Connection appConnection() throws Exception {
        return DriverManager.getConnection(POSTGRES.getJdbcUrl(), "urqr_app", APP_PASSWORD);
    }
}
