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
        assertEquals(List.of(
                        new KitchenOrderItemDto("item-Soup", "Soup", 1, null, List.of(),
                                KitchenStatus.QUEUED, CREATED_AT.plusSeconds(1)),
                        new KitchenOrderItemDto("item-Bread", "Bread", 2, null, List.of(),
                                KitchenStatus.QUEUED, CREATED_AT.plusSeconds(1))),
                tickets.get(0).items());
        assertEquals(KitchenStatus.PREPARING, tickets.get(1).kitchenStatus());
        assertEquals(HOTEL_A, jdbc.ticketBindings.get(2));
        assertTrue(jdbc.lastTicketSql.contains("WHERE o.hotel_id = ?"));
        assertTrue(jdbc.lastTicketSql.contains("o.status <> 'CANCELLED'"));
        assertTrue(jdbc.lastTicketSql.contains("i.customer_note"));
        assertTrue(jdbc.lastTicketSql.contains("i.addons::text AS addons"));
        assertTrue(jdbc.lastTicketSql.contains("o.order_source"));
        assertTrue(jdbc.lastTicketSql.contains("t.table_code"));
        assertTrue(jdbc.lastTicketSql.contains("t.label AS table_label"));
        assertTrue(jdbc.lastTicketSql.contains("c.chair_code"));
        assertTrue(jdbc.lastTicketSql.contains("o.customer_name"));
        assertTrue(jdbc.lastTicketSql.contains("active_item.kitchen_status NOT IN ('SERVED', 'CANCELLED')"));
        assertTrue(jdbc.lastTicketSql.contains("ORDER BY o.created_at, o.id, i.id"));
    }

    @Test
    void listReturnsNoTicketsWhenTenantHasNoMatchingRows() {
        jdbc.ticketRows.add(row(HOTEL_B, "order-b", "ORD-B", KitchenStatus.QUEUED, "Other tenant meal", 1));

        List<KitchenOrderTicketDto> tickets = service.list(HOTEL_A);

        assertTrue(tickets.isEmpty());
        assertEquals(HOTEL_A, jdbc.ticketBindings.get(2));
    }

    @Test
    void stationListIncludesOnlyRequestedStationAndAllStationItems() {
        jdbc.ticketRows.add(row(HOTEL_A, "order-1", "ORD-1", KitchenStatus.QUEUED, "Soup", 1));

        service.list(HOTEL_A, "hot_kitchen");

        assertTrue(jdbc.lastTicketSql.contains("m.kitchen_station = ? OR m.kitchen_station = 'ALL'"));
        assertEquals(HOTEL_A, jdbc.ticketBindings.get(2));
        assertEquals("HOT_KITCHEN", jdbc.ticketBindings.get(3));
    }

    @Test
    void stationListRejectsUnknownStation() {
        ResponseStatusException invalid = assertThrows(ResponseStatusException.class,
                () -> service.list(HOTEL_A, "PIZZA"));
        assertEquals(HttpStatus.BAD_REQUEST, invalid.getStatusCode());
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
        assertEquals(1, jdbc.updates.stream().filter(call -> call.sql().contains("INSERT INTO outbox_events"))
                .count());
    }

    @Test
    void ticketIncludesCustomerNotesAddonsAndTableContext() {
        jdbc.ticketRows.add(qrRow(HOTEL_A, ORDER_ID, "ORD-A", KitchenStatus.QUEUED, "Masala Dosa", 2,
                "No onion", "[\"Extra Ghee\"]", "T1", "Table 1", "Asha"));

        KitchenOrderTicketDto ticket = service.list(HOTEL_A).getFirst();

        assertEquals("QR_CUSTOMER", ticket.orderSource());
        assertEquals("ROYA1", ticket.chairCode());
        assertEquals("T1", ticket.tableCode());
        assertEquals("Table 1", ticket.tableLabel());
        assertEquals("Asha", ticket.customerName());
        assertEquals("No onion", ticket.items().getFirst().notes());
        assertEquals(List.of("Extra Ghee"), ticket.items().getFirst().addons());
    }

    @Test
    void kitchenAdvancePublishesCustomerStatusOnlyForQrOrders() {
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, ORDER_ID, "ORD-A", "OPEN", "QUEUED", "QR_CUSTOMER"));
        jdbc.ticketRows.add(qrRow(HOTEL_A, ORDER_ID, "ORD-A", KitchenStatus.PREPARING, "Meal", 1,
                null, "[]", "T1", "Table 1", "Asha"));

        service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, KitchenStatus.PREPARING);

        UpdateCall customerEvent = jdbc.updates.stream()
                .filter(call -> call.sql().contains("INSERT INTO outbox_events")
                        && "CUSTOMER_ORDER_STATUS_CHANGED".equals(call.args()[3]))
                .findFirst().orElseThrow();
        assertTrue(((String) customerEvent.args()[4]).contains("\"status\":\"PREPARING\""));
        assertTrue(((String) customerEvent.args()[4]).contains("\"kitchenStatus\":\"PREPARING\""));
    }

    @Test
    void updateAllowsTheRemainingForwardTransitions() {
        assertTransition(KitchenStatus.PREPARING, KitchenStatus.READY);
        jdbc.lockedOrders.clear();
        jdbc.ticketRows.clear();
        jdbc.updates.clear();
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, ORDER_ID, "ORD-A", "OPEN", "READY"));
        ResponseStatusException cookServeForbidden = assertThrows(ResponseStatusException.class,
                () -> service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, KitchenStatus.SERVED, "COOK"));
        assertEquals(HttpStatus.FORBIDDEN, cookServeForbidden.getStatusCode());
    }

    @Test
    void waiterCannotBulkAdvanceWholeOrderToServed() {
        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                () -> service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, KitchenStatus.SERVED, "ROLE_WAITER"));

        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());
        assertTrue(jdbc.updates.isEmpty());
        verifyNoInteractions(audit);
    }

    @Test
    void waiterCannotStartOrAdvanceKitchenPreparation() {
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, ORDER_ID, "ORD-A", "OPEN", "QUEUED"));

        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                () -> service.updateStatus(HOTEL_A, USER_ID, ORDER_ID, KitchenStatus.PREPARING, "WAITER"));

        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());
        assertTrue(jdbc.updates.isEmpty());
        verifyNoInteractions(audit);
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

    @Test
    void listForWaiterExcludesTakeawayOrdersAndKeepsDineInOrders() {
        jdbc.assignedChairCodes.add("ROYA1");
        jdbc.ticketRows.add(new TicketRow(HOTEL_A, "order-takeaway", "ORD-TW", KitchenStatus.READY.name(),
                CREATED_AT, CREATED_AT.plusSeconds(1), null, "item-Soup", "Soup", 1,
                "POS", null, null, null, null, null, "[]", "TAKEAWAY"));
        jdbc.ticketRows.add(new TicketRow(HOTEL_A, "order-other-chair", "ORD-OT", KitchenStatus.READY.name(),
                CREATED_AT, CREATED_AT.plusSeconds(2), null, "item-Tea", "Tea", 1,
                "QR_CUSTOMER", null, "T2", "Table 2", "ROYA2", null, "[]", "DINE_IN"));
        jdbc.ticketRows.add(new TicketRow(HOTEL_A, "order-null-chair", "ORD-NC", KitchenStatus.READY.name(),
                CREATED_AT, CREATED_AT.plusSeconds(2), null, "item-Idli", "Idli", 1,
                "POS", null, "T1", "Table 1", null, null, "[]", "DINE_IN"));
        jdbc.ticketRows.add(new TicketRow(HOTEL_A, "order-dinein", "ORD-DI", KitchenStatus.READY.name(),
                CREATED_AT, CREATED_AT.plusSeconds(3), null, "item-Rice", "Rice", 1,
                "POS", null, "T1", "Table 1", "ROYA1", null, "[]", "DINE_IN"));
        jdbc.ticketRows.add(new TicketRow(HOTEL_A, "order-table-only", "ORD-TABLE", KitchenStatus.READY.name(),
                CREATED_AT, CREATED_AT.plusSeconds(3), null, "item-Salad", "Salad", 1,
                "POS", null, "T2", "Table 2", null, null, "[]", "DINE_IN"));

        List<KitchenOrderTicketDto> tickets = service.listForWaiter(HOTEL_A, "waiter-1", null, null, null, false);

        assertEquals(1, tickets.size());
        assertEquals("order-dinein", tickets.get(0).id());
        assertEquals("DINE_IN", tickets.get(0).orderType());
        assertTrue(tickets.stream().noneMatch(ticket -> "order-table-only".equals(ticket.id())));
    }

    @Test
    void cookMarkingTakeawayReadyAutoCompletesToServedWhileDineInStopsAtReady() {
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, "order-tw", "ORD-TW", "COMPLETED",
                KitchenStatus.PREPARING.name(), "POS", "TAKEAWAY"));
        jdbc.ticketRows.add(new TicketRow(HOTEL_A, "order-tw", "ORD-TW", KitchenStatus.SERVED.name(),
                CREATED_AT, CREATED_AT.plusSeconds(1), null, "item-Soup", "Soup", 1,
                "POS", null, null, null, null, null, "[]", "TAKEAWAY"));

        KitchenOrderTicketDto takeawayResult = service.updateStatus(HOTEL_A, USER_ID, "order-tw",
                KitchenStatus.READY, "COOK");

        assertEquals(KitchenStatus.SERVED, takeawayResult.kitchenStatus());
        assertTrue(jdbc.updates.stream().anyMatch(call ->
                call.sql().contains("UPDATE pos_order") && "SERVED".equals(call.args()[0])));
        assertTrue(jdbc.updates.stream().anyMatch(call ->
                call.sql().contains("UPDATE order_item") && "SERVED".equals(call.args()[0])));

        jdbc.updates.clear();
        jdbc.lockedOrders.add(new LockedOrderRow(HOTEL_A, "order-di", "ORD-DI", "OPEN",
                KitchenStatus.PREPARING.name(), "POS", "DINE_IN"));
        jdbc.ticketRows.add(new TicketRow(HOTEL_A, "order-di", "ORD-DI", KitchenStatus.READY.name(),
                CREATED_AT, CREATED_AT.plusSeconds(1), null, "item-Rice", "Rice", 1,
                "POS", null, "T1", "Table 1", "ROYA1", null, "[]", "DINE_IN"));

        KitchenOrderTicketDto dineInResult = service.updateStatus(HOTEL_A, USER_ID, "order-di",
                KitchenStatus.READY, "COOK");

        assertEquals(KitchenStatus.READY, dineInResult.kitchenStatus());
        assertTrue(jdbc.updates.stream().anyMatch(call ->
                call.sql().contains("UPDATE pos_order") && "READY".equals(call.args()[0])));
    }

    @Test
    void listForCookEnforcesAssignedStationAndRejectsOtherStations() {
        jdbc.cookStations.put("cook-grill", "GRILL");
        jdbc.ticketRows.add(row(HOTEL_A, "order-grill", "ORD-G", KitchenStatus.QUEUED, "Paneer Tikka", 1));

        List<KitchenOrderTicketDto> tickets = service.listForCook(
                HOTEL_A, "cook-grill", null, null, null, false, "GRILL");

        assertEquals(1, tickets.size());
        assertTrue(jdbc.lastTicketSql.contains("m.kitchen_station = ? OR m.kitchen_station = 'ALL'"));

        ResponseStatusException forbidden = assertThrows(ResponseStatusException.class,
                () -> service.listForCook(HOTEL_A, "cook-grill", "BEVERAGES", null, null, false, "GRILL"));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());
    }

    static TicketRow row(String hotelId, String orderId, String orderNumber, KitchenStatus status,
            String itemName, int quantity) {
        return new TicketRow(hotelId, orderId, orderNumber, status.name(), CREATED_AT,
                CREATED_AT.plusSeconds(1), null, itemName == null ? null : "item-" + itemName,
                itemName, quantity, "POS", null, null, null, null, null, "[]");
    }

    static TicketRow qrRow(String hotelId, String orderId, String orderNumber, KitchenStatus status,
            String itemName, int quantity, String customerNote, String addons,
            String tableCode, String tableLabel, String customerName) {
        return new TicketRow(hotelId, orderId, orderNumber, status.name(), CREATED_AT,
                CREATED_AT.plusSeconds(1), null, itemName == null ? null : "item-" + itemName,
                itemName, quantity, "QR_CUSTOMER", customerName, tableCode, tableLabel, "ROYA1", customerNote, addons);
    }

    record LockedOrderRow(String hotelId, String id, String orderNumber, String orderStatus, String kitchenStatus,
            String orderSource, String orderType) {
        LockedOrderRow(String hotelId, String id, String orderNumber, String orderStatus, String kitchenStatus,
                String orderSource) {
            this(hotelId, id, orderNumber, orderStatus, kitchenStatus, orderSource, "DINE_IN");
        }

        LockedOrderRow(String hotelId, String id, String orderNumber, String orderStatus, String kitchenStatus) {
            this(hotelId, id, orderNumber, orderStatus, kitchenStatus, "POS", "DINE_IN");
        }
    }

    record TicketRow(String hotelId, String id, String orderNumber, String kitchenStatus, Instant createdAt,
            Instant kitchenUpdatedAt, String notes, String itemId, String itemName, int quantity,
            String orderSource, String customerName, String tableCode, String tableLabel, String chairCode,
            String customerNote, String addons, String orderType) {
        TicketRow(String hotelId, String id, String orderNumber, String kitchenStatus, Instant createdAt,
                Instant kitchenUpdatedAt, String notes, String itemId, String itemName, int quantity,
                String orderSource, String customerName, String tableCode, String tableLabel, String chairCode,
                String customerNote, String addons) {
            this(hotelId, id, orderNumber, kitchenStatus, createdAt, kitchenUpdatedAt, notes, itemId,
                    itemName, quantity, orderSource, customerName, tableCode, tableLabel, chairCode,
                    customerNote, addons, "DINE_IN");
        }

        TicketRow(String hotelId, String id, String orderNumber, String kitchenStatus, Instant createdAt,
                Instant kitchenUpdatedAt, String notes, String itemId, String itemName, int quantity) {
            this(hotelId, id, orderNumber, kitchenStatus, createdAt, kitchenUpdatedAt, notes, itemId,
                    itemName, quantity, "POS", null, null, null, null, null, "[]", "DINE_IN");
        }
    }

    record UpdateCall(String sql, Object[] args) { }

    static final class RecordingJdbcTemplate extends JdbcTemplate {
        final List<LockedOrderRow> lockedOrders = new ArrayList<>();
        final List<TicketRow> ticketRows = new ArrayList<>();
        final List<String> assignedChairCodes = new ArrayList<>();
        final Map<String, String> cookStations = new HashMap<>();
        final List<UpdateCall> updates = new ArrayList<>();
        String lastLockSql;
        Object[] lastLockArgs;
        String lastTicketSql;
        Map<Integer, String> ticketBindings = Map.of();

        @Override
        @SuppressWarnings({ "rawtypes", "unchecked" })
        public <T> List<T> query(String sql, RowMapper<T> rowMapper, Object... args) {
            if (sql.contains("FROM kitchen_addon_ticket")) {
                return List.of();
            }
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
                when(rs.getString("order_source")).thenReturn(order.orderSource());
                when(rs.getString("order_type")).thenReturn(order.orderType());
                return List.of(rowMapper.mapRow(rs, 0));
            } catch (SQLException exception) {
                throw new IllegalStateException(exception);
            }
        }

        @Override
        public <T> T query(String sql, PreparedStatementSetter setter, ResultSetExtractor<T> extractor) {
            if (sql.contains("FROM kitchen_addon_ticket") && !sql.contains("FROM pos_order")) {
                try {
                    return extractor.extractData(resultSet(List.of()));
                } catch (SQLException exception) {
                    throw new IllegalStateException(exception);
                }
            }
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
                String hotelId = params.get(2);
                String orderId = sql.contains("AND o.id = ?") ? params.get(3) : null;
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
        @SuppressWarnings("unchecked")
        public <T> List<T> queryForList(String sql, Class<T> elementType, Object... args) {
            if (sql.contains("SELECT kitchen_station FROM staff_user")) {
                String cookId = args.length >= 2 ? (String) args[1] : null;
                String station = cookId == null ? null : cookStations.get(cookId);
                return station == null ? List.of() : (List<T>) List.of(station);
            }
            if (sql.contains("SELECT chair_code FROM dining_chair")) {
                return (List<T>) List.copyOf(assignedChairCodes);
            }
            if (sql.contains("SELECT kitchen_status")) {
                return (List<T>) ticketRows.stream()
                        .filter(row -> args.length < 2 || row.hotelId().equals(args[1]))
                        .map(TicketRow::kitchenStatus)
                        .toList();
            }
            return List.of();
        }

        @Override
        @SuppressWarnings("unchecked")
        public <T> T queryForObject(String sql, Class<T> requiredType, Object... args) {
            if (sql.contains("SELECT kitchen_status") && requiredType == String.class) {
                return (T) ticketRows.stream()
                        .filter(row -> args.length < 2 || (row.id().equals(args[0]) && row.hotelId().equals(args[1])))
                        .map(TicketRow::kitchenStatus)
                        .findFirst()
                        .orElse(KitchenStatus.QUEUED.name());
            }
            return null;
        }

        @Override
        public int update(String sql, Object... args) {
            updates.add(new UpdateCall(sql, args.clone()));
            return 1;
        }

        private static CachedRowSet resultSet(List<TicketRow> rows) throws SQLException {
            CachedRowSet result = RowSetProvider.newFactory().createCachedRowSet();
            RowSetMetaDataImpl metadata = new RowSetMetaDataImpl();
            metadata.setColumnCount(28);
            setColumn(metadata, 1, "id", Types.VARCHAR);
            setColumn(metadata, 2, "order_number", Types.VARCHAR);
            setColumn(metadata, 3, "kitchen_status", Types.VARCHAR);
            setColumn(metadata, 4, "created_at", Types.TIMESTAMP);
            setColumn(metadata, 5, "kitchen_updated_at", Types.TIMESTAMP);
            setColumn(metadata, 6, "order_source", Types.VARCHAR);
            setColumn(metadata, 7, "customer_name", Types.VARCHAR);
            setColumn(metadata, 8, "table_code", Types.VARCHAR);
            setColumn(metadata, 9, "table_label", Types.VARCHAR);
            setColumn(metadata, 10, "notes", Types.VARCHAR);
            setColumn(metadata, 11, "item_id", Types.VARCHAR);
            setColumn(metadata, 12, "name_snapshot", Types.VARCHAR);
            setColumn(metadata, 13, "quantity", Types.INTEGER);
            setColumn(metadata, 14, "customer_note", Types.VARCHAR);
            setColumn(metadata, 15, "addons", Types.VARCHAR);
            setColumn(metadata, 16, "kitchen_station", Types.VARCHAR);
            setColumn(metadata, 17, "item_kitchen_status", Types.VARCHAR);
            setColumn(metadata, 18, "item_kitchen_updated_at", Types.TIMESTAMP);
            setColumn(metadata, 19, "order_id", Types.VARCHAR);
            setColumn(metadata, 20, "round_number", Types.INTEGER);
            setColumn(metadata, 21, "chair_code", Types.VARCHAR);
            setColumn(metadata, 22, "order_type", Types.VARCHAR);
            setColumn(metadata, 23, "image_url", Types.VARCHAR);
            setColumn(metadata, 24, "waiter_name", Types.VARCHAR);
            setColumn(metadata, 25, "kitchen_queued_at", Types.TIMESTAMP);
            setColumn(metadata, 26, "course_number", Types.INTEGER);
            setColumn(metadata, 27, "course_state", Types.VARCHAR);
            setColumn(metadata, 28, "course_fired_at", Types.TIMESTAMP);
            result.setMetaData(metadata);
            for (TicketRow row : rows) {
                result.moveToInsertRow();
                result.updateString(1, row.id());
                result.updateString(2, row.orderNumber());
                result.updateString(3, row.kitchenStatus());
                result.updateTimestamp(4, Timestamp.from(row.createdAt()));
                if (row.kitchenUpdatedAt() == null) result.updateNull(5);
                else result.updateTimestamp(5, Timestamp.from(row.kitchenUpdatedAt()));
                putString(result, 6, row.orderSource());
                putString(result, 7, row.customerName());
                putString(result, 8, row.tableCode());
                putString(result, 9, row.tableLabel());
                putString(result, 10, row.notes());
                putString(result, 11, row.itemId());
                putString(result, 12, row.itemName());
                result.updateInt(13, row.quantity());
                putString(result, 14, row.customerNote());
                putString(result, 15, row.addons());
                putString(result, 16, "ALL");
                putString(result, 17, row.kitchenStatus());
                if (row.kitchenUpdatedAt() == null) result.updateNull(18);
                else result.updateTimestamp(18, Timestamp.from(row.kitchenUpdatedAt()));
                putString(result, 19, row.id());
                result.updateInt(20, 1);
                putString(result, 21, row.chairCode());
                putString(result, 22, row.orderType());
                putString(result, 23, null);
                putString(result, 24, null);
                if (row.kitchenUpdatedAt() == null) result.updateTimestamp(25, Timestamp.from(row.createdAt()));
                else result.updateTimestamp(25, Timestamp.from(row.kitchenUpdatedAt()));
                result.updateInt(26, 1);
                putString(result, 27, "FIRED");
                result.updateNull(28);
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

        private static void putString(CachedRowSet result, int index, String value) throws SQLException {
            if (value == null) result.updateNull(index);
            else result.updateString(index, value);
        }
    }
}
