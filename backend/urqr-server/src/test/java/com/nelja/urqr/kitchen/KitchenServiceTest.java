package com.nelja.urqr.kitchen;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import com.nelja.urqr.auth.audit.AuditService;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import javax.sql.rowset.CachedRowSet;
import javax.sql.rowset.RowSetMetaDataImpl;
import javax.sql.rowset.RowSetProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementSetter;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

class KitchenServiceTest {

    static final String HOTEL_A = "hotel-a-test";
    static final String HOTEL_B = "hotel-b-test";
    static final String USER_ID = "cook-a-test";
    static final String ORDER_ID = "order-a-test";
    static final Instant CREATED_AT = Instant.parse("2026-12-08T09:00:00Z");

    private RecordingJdbcTemplate jdbc;
    private AuditService audit;
    private KitchenService service;

    @BeforeEach
    void setUp() {
        jdbc = new RecordingJdbcTemplate();
        audit = mock(AuditService.class);
        service = new KitchenService(jdbc, new ObjectMapper(), audit);
    }

    @Test
    void listGroupsItemsAndOrdersByCreationTimeAndBindsHotel() {
        jdbc.ticketRows.add(row(HOTEL_A, "order-1", "ORD-1", KitchenStatus.QUEUED, "Soup", 1));
        jdbc.ticketRows.add(row(HOTEL_A, "order-1", "ORD-1", KitchenStatus.QUEUED, "Bread", 2));
        jdbc.ticketRows.add(row(HOTEL_A, "order-2", "ORD-2", KitchenStatus.PREPARING, "Rice", 1));

        List<KitchenOrderTicketDto> tickets = service.list(HOTEL_A);

        assertEquals(2, tickets.size());
        assertEquals("order-1", tickets.get(0).id());
        assertEquals(List.of(new KitchenOrderItemDto("item-Soup", "Soup", 1),
                        new KitchenOrderItemDto("item-Bread", "Bread", 2)),
                tickets.get(0).items());
        assertEquals(KitchenStatus.PREPARING, tickets.get(1).kitchenStatus());
        assertEquals(HOTEL_A, jdbc.ticketBindings.get(1));
        assertTrue(jdbc.lastTicketSql.contains("WHERE o.hotel_id = ?"));
        assertTrue(jdbc.lastTicketSql.contains("o.status <> 'CANCELLED'"));
        assertTrue(jdbc.lastTicketSql.contains("o.kitchen_status <> 'SERVED'"));
        assertTrue(jdbc.lastTicketSql.contains("ORDER BY o.created_at, o.id, i.id"));
    }

    @Test
    void listReturnsNoTicketsWhenTenantHasNoMatchingRows() {
        jdbc.ticketRows.add(row(HOTEL_B, "order-b", "ORD-B", KitchenStatus.QUEUED, "Other tenant meal", 1));

        List<KitchenOrderTicketDto> tickets = service.list(HOTEL_A);

        assertTrue(tickets.isEmpty());
        assertEquals(HOTEL_A, jdbc.ticketBindings.get(1));
    }

    @Test
    void itemDtoSupportsStableIdNotesAndAddons() throws IOException {
        ObjectMapper mapper = new ObjectMapper();

        JsonNode withId = mapper.readTree(mapper.writeValueAsBytes(new KitchenOrderItemDto("item-1", "Soup", 1)));
        assertEquals("item-1", withId.get("id").asText());
        assertEquals("Soup", withId.get("name").asText());
        assertEquals(1, withId.get("quantity").asInt());
        assertTrue(withId.has("notes"));
        assertTrue(withId.get("notes").isNull());
        assertTrue(withId.has("addons"));
        assertTrue(withId.get("addons").isNull());

        JsonNode enriched = mapper.readTree(mapper.writeValueAsBytes(
                new KitchenOrderItemDto("item-1", "Soup", 1, "No spice", List.of("Extra chutney"))));
        assertEquals("No spice", enriched.get("notes").asText());
        assertEquals(1, enriched.get("addons").size());
        assertEquals("Extra chutney", enriched.get("addons").get(0).asText());

        JsonNode withoutId = mapper.readTree(mapper.writeValueAsBytes(new KitchenOrderItemDto("Soup", 1)));
        assertFalse(withoutId.has("id"));
        assertTrue(withoutId.get("notes").isNull());
        assertTrue(withoutId.get("addons").isNull());
    }

    @Test
    void updateAdvancesOneStepPersistsTimestampAuditsAndEnqueuesOutboxEvent() {
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, ORDER_ID, "ORD-A", "OPEN", "QUEUED"));
        jdbc.ticketRows.add(row(HOTEL_A, ORDER_ID, "ORD-A", KitchenStatus.PREPARING, "Test meal", 2));

        KitchenOrderTicketDto result = service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, KitchenStatus.PREPARING);

        assertEquals(KitchenStatus.PREPARING, result.kitchenStatus());
        assertNotNull(result.kitchenUpdatedAt());
        UpdateCall update = jdbc.updates.stream().filter(call -> call.sql().contains("UPDATE pos_order"))
                .findFirst().orElseThrow();
        assertEquals(KitchenStatus.PREPARING.name(), update.args()[0]);
        assertTrue(update.args()[1] instanceof Timestamp);
        assertEquals(ORDER_ID, update.args()[2]);
        assertEquals(HOTEL_A, update.args()[3]);

        verify(audit).record(HOTEL_A, USER_ID, "KITCHEN_STATUS_CHANGED", "Order", ORDER_ID, "QUEUED", "PREPARING");
        UpdateCall outbox = jdbc.updates.stream().filter(call -> call.sql().contains("INSERT INTO outbox_events"))
                .findFirst().orElseThrow();
        assertEquals(HOTEL_A, outbox.args()[1]);
        assertEquals(ORDER_ID, outbox.args()[2]);
        assertEquals("KITCHEN_STATUS_CHANGED", outbox.args()[3]);
        assertTrue(((String) outbox.args()[4]).contains("\"previousKitchenStatus\":\"QUEUED\""));
        assertTrue(((String) outbox.args()[4]).contains("\"kitchenStatus\":\"PREPARING\""));
    }

    @Test
    void updateAllowsTheRemainingForwardTransitions() {
        assertTransition(KitchenStatus.PREPARING, KitchenStatus.READY);
        assertTransition(KitchenStatus.READY, KitchenStatus.SERVED);
    }

    @Test
    void updateRejectsSkippedBackwardAndRepeatedTransitions() {
        assertConflict("QUEUED", KitchenStatus.SERVED);
        assertConflict("READY", KitchenStatus.PREPARING);
        assertConflict("PREPARING", KitchenStatus.PREPARING);
    }

    @Test
    void updateRejectsMidPrepCancellationWithConflictAndNoEvent() {
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, "cancelled-order", "ORD-C", "CANCELLED", "PREPARING"));
        ResponseStatusException cancelled = assertThrows(ResponseStatusException.class,
                () -> service.updateStatus(HOTEL_A, USER_ID, "cancelled-order", KitchenStatus.READY));
        assertEquals(HttpStatus.CONFLICT, cancelled.getStatusCode());
        assertTrue(jdbc.lastLockSql.contains("FOR UPDATE"));
        assertTrue(jdbc.updates.isEmpty());
        verifyNoInteractions(audit);
    }

    @Test
    void updateReturnsNotFoundForUnknownOrderWithoutWrites() {
        ResponseStatusException missing = assertThrows(ResponseStatusException.class,
                () -> service.updateStatus(HOTEL_A, USER_ID, "missing-order", KitchenStatus.PREPARING));
        assertEquals(HttpStatus.NOT_FOUND, missing.getStatusCode());
        assertTrue(jdbc.updates.isEmpty());
        verifyNoInteractions(audit);
    }

    @Test
    void updateRejectsStaleConcurrentTransitionAfterLockingLatestStatus() {
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, ORDER_ID, "ORD-A", "OPEN", "PREPARING"));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, KitchenStatus.PREPARING));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        assertTrue(jdbc.lastLockSql.contains("WHERE id = ? AND hotel_id = ?"));
        assertTrue(jdbc.lastLockSql.contains("FOR UPDATE"));
        assertEquals(ORDER_ID, jdbc.lastLockArgs[0]);
        assertEquals(HOTEL_A, jdbc.lastLockArgs[1]);
        assertTrue(jdbc.updates.isEmpty());
        verifyNoInteractions(audit);
    }

    @Test
    void updateRejectsInvalidPersistedKitchenState() {
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, ORDER_ID, "ORD-A", "OPEN", "INVALID"));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, KitchenStatus.PREPARING));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        assertTrue(jdbc.updates.isEmpty());
    }

    private void assertTransition(KitchenStatus from, KitchenStatus to) {
        jdbc.lockedOrders.clear();
        jdbc.ticketRows.clear();
        jdbc.updates.clear();
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, ORDER_ID, "ORD-A", "OPEN", from.name()));
        jdbc.ticketRows.add(row(HOTEL_A, ORDER_ID, "ORD-A", to, "Test meal", 1));

        KitchenOrderTicketDto result = service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, to);

        assertEquals(to, result.kitchenStatus());
        assertTrue(jdbc.updates.stream().anyMatch(call -> call.sql().contains("INSERT INTO outbox_events")));
    }

    private void assertConflict(String current, KitchenStatus target) {
        jdbc.lockedOrders.clear();
        jdbc.updates.clear();
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, ORDER_ID, "ORD-A", "OPEN", current));

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, target));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        assertTrue(jdbc.updates.isEmpty());
    }

    static TicketRow row(String hotelId, String orderId, String orderNumber, KitchenStatus status,
            String itemName, int quantity) {
        return new TicketRow(hotelId, orderId, orderNumber, status.name(), CREATED_AT,
                CREATED_AT.plusSeconds(1), null, itemName == null ? null : "item-" + itemName,
                itemName, quantity);
    }

    record LockedOrderRow(String hotelId, String id, String orderNumber, String orderStatus, String kitchenStatus) { }

    record TicketRow(String hotelId, String id, String orderNumber, String kitchenStatus, Instant createdAt,
            Instant kitchenUpdatedAt, String notes, String itemId, String itemName, int quantity) { }

    record UpdateCall(String sql, Object[] args) { }

    static final class RecordingJdbcTemplate extends JdbcTemplate {
        final List<LockedOrderRow> lockedOrders = new ArrayList<>();
        final List<TicketRow> ticketRows = new ArrayList<>();
        final List<UpdateCall> updates = new ArrayList<>();
        String lastLockSql;
        Object[] lastLockArgs;
        String lastTicketSql;
        Map<Integer, String> ticketBindings = Map.of();

        @Override
        @SuppressWarnings({ "rawtypes", "unchecked" })
        public <T> List<T> query(String sql, RowMapper<T> rowMapper, Object... args) {
            lastLockSql = sql;
            lastLockArgs = args.clone();
            String requestedId = (String) args[0];
            String requestedHotel = (String) args[1];
            LockedOrderRow order = lockedOrders.stream()
                    .filter(row -> row.id().equals(requestedId) && row.hotelId().equals(requestedHotel))
                    .findFirst().orElse(null);
            if (order == null) return List.of();
            ResultSet rs = mock(ResultSet.class);
            try {
                when(rs.getString("id")).thenReturn(order.id());
                when(rs.getString("order_number")).thenReturn(order.orderNumber());
                when(rs.getString("status")).thenReturn(order.orderStatus());
                when(rs.getString("kitchen_status")).thenReturn(order.kitchenStatus());
                return List.of(rowMapper.mapRow(rs, 0));
            } catch (SQLException exception) {
                throw new IllegalStateException(exception);
            }
        }

        @Override
        public <T> T query(String sql, PreparedStatementSetter setter, ResultSetExtractor<T> extractor) {
            lastTicketSql = sql;
            Map<Integer, String> params = new HashMap<>();
            PreparedStatement statement = (PreparedStatement) java.lang.reflect.Proxy.newProxyInstance(
                    PreparedStatement.class.getClassLoader(), new Class<?>[] { PreparedStatement.class },
                    (proxy, method, args) -> {
                        if (method.getName().equals("setString")) {
                            params.put((Integer) args[0], (String) args[1]);
                        }
                        return null;
                    });
            try {
                setter.setValues(statement);
                ticketBindings = Map.copyOf(params);
                String hotelId = params.get(1);
                String orderId = params.get(2);
                List<TicketRow> rows = ticketRows.stream()
                        .filter(row -> row.hotelId().equals(hotelId))
                        .filter(row -> orderId == null || row.id().equals(orderId))
                        .toList();
                return extractor.extractData(resultSet(rows));
            } catch (SQLException exception) {
                throw new IllegalStateException(exception);
            }
        }

        @Override
        public int update(String sql, Object... args) {
            updates.add(new UpdateCall(sql, args.clone()));
            return 1;
        }

        private static CachedRowSet resultSet(List<TicketRow> rows) throws SQLException {
            CachedRowSet result = RowSetProvider.newFactory().createCachedRowSet();
            RowSetMetaDataImpl metadata = new RowSetMetaDataImpl();
            metadata.setColumnCount(9);
            setColumn(metadata, 1, "id", Types.VARCHAR);
            setColumn(metadata, 2, "order_number", Types.VARCHAR);
            setColumn(metadata, 3, "kitchen_status", Types.VARCHAR);
            setColumn(metadata, 4, "created_at", Types.TIMESTAMP);
            setColumn(metadata, 5, "kitchen_updated_at", Types.TIMESTAMP);
            setColumn(metadata, 6, "notes", Types.VARCHAR);
            setColumn(metadata, 7, "item_id", Types.VARCHAR);
            setColumn(metadata, 8, "name_snapshot", Types.VARCHAR);
            setColumn(metadata, 9, "quantity", Types.INTEGER);
            result.setMetaData(metadata);
            for (TicketRow row : rows) {
                result.moveToInsertRow();
                result.updateString(1, row.id());
                result.updateString(2, row.orderNumber());
                result.updateString(3, row.kitchenStatus());
                result.updateTimestamp(4, Timestamp.from(row.createdAt()));
                if (row.kitchenUpdatedAt() == null) result.updateNull(5);
                else result.updateTimestamp(5, Timestamp.from(row.kitchenUpdatedAt()));
                if (row.notes() == null) result.updateNull(6);
                else result.updateString(6, row.notes());
                if (row.itemId() == null) result.updateNull(7);
                else result.updateString(7, row.itemId());
                if (row.itemName() == null) result.updateNull(8);
                else result.updateString(8, row.itemName());
                result.updateInt(9, row.quantity());
                result.insertRow();
            }
            result.moveToCurrentRow();
            result.beforeFirst();
            return result;
        }

        private static void setColumn(RowSetMetaDataImpl metadata, int index, String name, int type)
                throws SQLException {
            metadata.setColumnName(index, name);
            metadata.setColumnType(index, type);
        }
    }
}
