package com.nelja.urqr.persistence;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.List;
import java.util.UUID;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers(disabledWithoutDocker = true)
class RlsAndAtomicityIntegrationTest {

    private static final String APP_PASSWORD = "test-app-password";

    @Container
    private static final PostgreSQLContainer POSTGRES =
            new PostgreSQLContainer("postgres:18.7-alpine")
                    .withDatabaseName("urqr")
                    .withUsername("urqr")
                    .withPassword("test-migration-password");

    @BeforeAll
    static void migrateSchema() {
        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .placeholders(Map.of("appDbPassword", APP_PASSWORD))
                .target(MigrationVersion.fromVersion("15"))
                .load()
                .migrate();
        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .placeholders(Map.of("appDbPassword", APP_PASSWORD))
                .load()
                .migrate();
    }

    @Test
    void hotelASeesOnlyItsRowsAndRuntimeRoleCannotBypassRls() throws Exception {
        String hotelA = UUID.randomUUID().toString();
        String hotelB = UUID.randomUUID().toString();
        String categoryA = "CATHOT001";
        String categoryB = "CATHOT002";

        try (Connection owner = ownerConnection();
                PreparedStatement hotel = owner.prepareStatement("""
                        INSERT INTO hotel(id,name,currency_code,timezone,day_cutoff,status,created_at)
                        VALUES (?, ?, 'INR', 'Asia/Kolkata', '00:00', 'ACTIVE', now())
                        """)) {
            hotel.setObject(1, hotelA);
            hotel.setString(2, "Hotel A");
            hotel.executeUpdate();
            hotel.setObject(1, hotelB);
            hotel.setString(2, "Hotel B");
            hotel.executeUpdate();
        }
        insertCategory(hotelA, categoryA);
        insertCategory(hotelB, categoryB);

        try (Connection app = appConnection()) {
            app.setAutoCommit(false);
            try (Statement statement = app.createStatement()) {
                statement.execute("SELECT set_config('app.hotel_id', '" + hotelA + "', true)");
                assertEquals(1, count(statement, "SELECT count(*) FROM menu_category"));
                assertEquals(0, count(statement, "SELECT count(*) FROM menu_category WHERE id = '" + categoryB + "'"));
                assertEquals(0, count(statement, "SELECT count(*) FROM menu_category WHERE hotel_id = '" + hotelB + "'"));
                app.commit();
            }
        }

        try (Connection owner = ownerConnection();
                PreparedStatement query = owner.prepareStatement(
                        "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'urqr_app'");
                ResultSet result = query.executeQuery()) {
            result.next();
            assertFalse(result.getBoolean(1));
            assertFalse(result.getBoolean(2));
        }
    }

    @Test
    void v28DeviceHeartbeatEnforcesHotelRlsForRuntimeRole() throws Exception {
        String hotelA = UUID.randomUUID().toString();
        String hotelB = UUID.randomUUID().toString();
        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement()) {
            assertEquals(1, count(statement, "SELECT count(*) FROM pg_policies "
                    + "WHERE schemaname = current_schema() AND tablename = 'device_heartbeat'"));
            try (ResultSet policy = statement.executeQuery("""
                    SELECT c.relrowsecurity, c.relforcerowsecurity
                      FROM pg_class c
                     WHERE c.oid = 'device_heartbeat'::regclass
                    """)) {
                policy.next();
                assertEquals(true, policy.getBoolean(1));
                assertEquals(true, policy.getBoolean(2));
            }
        }

        try (Connection owner = ownerConnection();
                PreparedStatement insertHotel = owner.prepareStatement("""
                        INSERT INTO hotel (id, name, currency_code, timezone, day_cutoff, status, created_at)
                        VALUES (?, ?, 'INR', 'Asia/Kolkata', '04:00', 'ACTIVE', now())
                        """);
                PreparedStatement insertDevice = owner.prepareStatement("""
                        INSERT INTO device_heartbeat
                            (id, hotel_id, device_type, label, bridge_online, app_version, last_seen_at)
                        VALUES (?, ?, 'POS', 'Terminal 1', TRUE, '1.0.0', now())
                        """)) {
            insertHotel.setString(1, hotelA); insertHotel.setString(2, "Device Hotel A"); insertHotel.executeUpdate();
            insertHotel.setString(1, hotelB); insertHotel.setString(2, "Device Hotel B"); insertHotel.executeUpdate();
            insertDevice.setString(1, "DEVICE-A"); insertDevice.setString(2, hotelA); insertDevice.executeUpdate();
            insertDevice.setString(1, "DEVICE-B"); insertDevice.setString(2, hotelB); insertDevice.executeUpdate();
        }

        try (Connection app = appConnection()) {
            app.setAutoCommit(false);
            try (Statement statement = app.createStatement()) {
                statement.execute("SELECT set_config('app.hotel_id', '" + hotelA + "', true)");
                assertEquals(1, count(statement, "SELECT count(*) FROM device_heartbeat"));
                assertEquals(0, count(statement,
                        "SELECT count(*) FROM device_heartbeat WHERE hotel_id = '" + hotelB + "'"));
                app.commit();
            }
        }
    }

    @Test
    void cleanHotelSeedCanRunTwiceWithoutCreatingDuplicatesOrOrders() throws Exception {
        EncodedResource seed = new EncodedResource(
                new FileSystemResource("scripts/seed_clean_hotel.sql"), StandardCharsets.UTF_8);
        try (Connection owner = ownerConnection()) {
            ScriptUtils.executeSqlScript(owner, seed);
            ScriptUtils.executeSqlScript(owner, seed);
            try (Statement statement = owner.createStatement()) {
                assertEquals(3, count(statement,
                        "SELECT count(*) FROM staff_user WHERE hotel_id = 'PRACLEAN001'"));
                assertEquals(10, count(statement,
                        "SELECT count(*) FROM dining_table WHERE hotel_id = 'PRACLEAN001'"));
                assertEquals(2, count(statement,
                        "SELECT count(*) FROM menu_item WHERE hotel_id = 'PRACLEAN001'"));
                assertEquals(2, count(statement,
                        "SELECT count(*) FROM menu_category WHERE hotel_id = 'PRACLEAN001'"));
                assertEquals(0, count(statement,
                        "SELECT count(*) FROM pos_order WHERE hotel_id = 'PRACLEAN001'"));
            }
        }
    }

    @Test
    void orderItemsPaymentsAndOutboxRollbackTogether() throws Exception {
        String hotel = UUID.randomUUID().toString();
        String role = "MGRATO01";
        String user = "MGRATO01";
        String category = "CATATO001";
        String menuItem = "FOOATO0001";
        String order = "ATO202611280001";
        String orderItem = "OIATO001";
        String payment = "CASHATO20261128001";
        UUID event = UUID.randomUUID();
        try (Connection owner = ownerConnection()) {
            owner.setAutoCommit(false);
            try (PreparedStatement insertHotel = owner.prepareStatement(
                    "INSERT INTO hotel(id,name,currency_code,timezone,day_cutoff,status,created_at) VALUES (?,?,?,'Asia/Kolkata','06:00','ACTIVE',now())");
                    PreparedStatement insertRole = owner.prepareStatement(
                    "INSERT INTO hotel_role(id,hotel_id,name) VALUES (?,?,?)");
                    PreparedStatement insertUser = owner.prepareStatement(
                    "INSERT INTO staff_user(id,hotel_id,username,password_hash,role_id,status,created_at) VALUES (?,?,?,?,?,'ACTIVE',now())");
                    PreparedStatement insertCategory = owner.prepareStatement(
                    "INSERT INTO menu_category(id,hotel_id,name,active) VALUES (?,?,?,true)");
                    PreparedStatement insertItem = owner.prepareStatement(
                    "INSERT INTO menu_item(id,hotel_id,category_id,name,price,available,active) VALUES (?,?,?,?,100,true,true)")) {
                insertHotel.setObject(1, hotel); insertHotel.setString(2, "Atomic Hotel");
                insertHotel.setString(3, "INR"); insertHotel.executeUpdate();
                insertRole.setString(1, role); insertRole.setObject(2, hotel);
                insertRole.setString(3, "MANAGER"); insertRole.executeUpdate();
                insertUser.setString(1, user); insertUser.setObject(2, hotel);
                insertUser.setString(3, "manager"); insertUser.setString(4, "hash");
                insertUser.setString(5, role); insertUser.executeUpdate();
                insertCategory.setString(1, category); insertCategory.setObject(2, hotel);
                insertCategory.setString(3, "Food"); insertCategory.executeUpdate();
                insertItem.setString(1, menuItem); insertItem.setObject(2, hotel);
                insertItem.setString(3, category); insertItem.setString(4, "Meal"); insertItem.executeUpdate();
            }
            owner.commit();
        }

        try (Connection app = appConnection()) {
            app.setAutoCommit(false);
            try (Statement context = app.createStatement()) {
                context.execute("SELECT set_config('app.hotel_id', '" + hotel + "', true)");
            }
            try {
                try (PreparedStatement insertOrder = app.prepareStatement("""
                        INSERT INTO pos_order(id,hotel_id,order_number,status,payment_status,subtotal,grand_total,
                            created_by,created_at,updated_at) VALUES (?,?,?,'COMPLETED','PAID',100,100,?,now(),now())
                        """)) {
                    insertOrder.setString(1, order); insertOrder.setObject(2, hotel);
                    insertOrder.setString(3, "ROLLBACK"); insertOrder.setString(4, user);
                    insertOrder.executeUpdate();
                }
                try (PreparedStatement insertCourse = app.prepareStatement("""
                        INSERT INTO order_course(id,hotel_id,order_id,course_number,label,state,fired_at)
                        VALUES (?,?,?,1,'Course 1','FIRED',now())
                        """)) {
                    insertCourse.setString(1, "CRS-" + order);
                    insertCourse.setObject(2, hotel);
                    insertCourse.setString(3, order);
                    insertCourse.executeUpdate();
                }
                try (PreparedStatement insertLine = app.prepareStatement("""
                        INSERT INTO order_item(id,hotel_id,order_id,menu_item_id,name_snapshot,price_snapshot,
                            quantity,line_total) VALUES (?,?,?,?,?,100,1,100)
                        """)) {
                    insertLine.setString(1, orderItem); insertLine.setObject(2, hotel);
                    insertLine.setString(3, order); insertLine.setString(4, menuItem);
                    insertLine.setString(5, "Meal"); insertLine.executeUpdate();
                }
                try (PreparedStatement insertPayment = app.prepareStatement("""
                        INSERT INTO payment(id,hotel_id,order_id,method,amount,created_at) VALUES (?,?,?,'CASH',100,now())
                        """)) {
                    insertPayment.setString(1, payment); insertPayment.setObject(2, hotel);
                    insertPayment.setString(3, order); insertPayment.executeUpdate();
                }
                try (PreparedStatement insertEvent = app.prepareStatement("""
                        INSERT INTO outbox_events(event_id,hotel_id,aggregate_type,aggregate_id,event_type,payload)
                        VALUES (?,?, 'Order', ?, 'ORDER_CREATED', '{"orderId":"rollback"}'::jsonb)
                        """)) {
                insertEvent.setObject(1, event); insertEvent.setObject(2, hotel);
                insertEvent.setString(3, order); insertEvent.executeUpdate();
                }
                throw new IllegalStateException("simulate a failure after all writes");
            } catch (IllegalStateException expected) {
                app.rollback();
            }
        }

        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement()) {
            assertEquals(0, count(statement, "SELECT count(*) FROM pos_order WHERE id='" + order + "'"));
            assertEquals(0, count(statement, "SELECT count(*) FROM order_item WHERE order_id='" + order + "'"));
            assertEquals(0, count(statement, "SELECT count(*) FROM payment WHERE order_id='" + order + "'"));
            assertEquals(0, count(statement, "SELECT count(*) FROM outbox_events WHERE event_id='" + event + "'"));
        }
    }

    @Test
    void v16AndV17UpgradeAddsCancellationTimestampAndMenuUniqueIndexes() throws Exception {
        try (Connection owner = ownerConnection(); Statement statement = owner.createStatement()) {
            assertEquals(1, count(statement, """
                    SELECT count(*) FROM information_schema.columns
                     WHERE table_name = 'pos_order' AND column_name = 'cancelled_at'
                    """));
            assertEquals(1, count(statement, """
                    SELECT count(*) FROM pg_indexes
                     WHERE indexname = 'uq_menu_category_hotel_name_ci'
                    """));
            assertEquals(1, count(statement, """
                    SELECT count(*) FROM pg_indexes
                     WHERE indexname = 'uq_menu_item_hotel_name_active_ci'
                    """));
            assertEquals(1, count(statement, """
                    SELECT count(*) FROM pg_indexes
                     WHERE indexname = 'idx_outbox_pending_due'
                    """));
            assertEquals(1, count(statement, """
                    SELECT count(*) FROM pg_indexes
                     WHERE indexname = 'idx_outbox_processing_lease'
                    """));
        }
    }

    @Test
    void businessIdGeneratorAllocatesUniqueIdsDuringConcurrentBurst() throws Exception {
        DriverManagerDataSource dataSource = new DriverManagerDataSource(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        com.nelja.urqr.common.id.BusinessIdGenerator ids =
                new com.nelja.urqr.common.id.BusinessIdGenerator(new JdbcTemplate(dataSource));
        String hotel = "a0000000-0000-0000-0000-000000000001";
        ExecutorService executor = Executors.newFixedThreadPool(8);
        try {
            List<Callable<String>> tasks = java.util.stream.IntStream.range(0, 40)
                    .<Callable<String>>mapToObj(ignored -> () -> ids.nextOrderId(hotel)).toList();
            List<Future<String>> futures = executor.invokeAll(tasks);
            Set<String> generated = new java.util.HashSet<>();
            for (Future<String> future : futures) generated.add(future.get());

            assertEquals(40, generated.size());
        } finally {
            executor.shutdownNow();
        }
    }

    private static void insertCategory(String hotelId, String categoryId) throws Exception {
        try (Connection owner = ownerConnection();
                PreparedStatement insert = owner.prepareStatement(
                        "INSERT INTO menu_category(id,hotel_id,name,active) VALUES (?,?,?,true)")) {
            insert.setString(1, categoryId);
            insert.setObject(2, hotelId);
            insert.setString(3, "Category " + categoryId);
            insert.executeUpdate();
        }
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
