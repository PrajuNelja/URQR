package com.nelja.urqr.kitchen;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.audit.AuditService;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class KitchenService {

    private static final int DEFAULT_PAGE_SIZE = 200;
    private static final int MAX_PAGE_SIZE = 1000;

    private static final String TICKET_SELECT = """
            SELECT o.id, o.order_number, o.kitchen_status, o.created_at, o.kitchen_updated_at,
                   o.order_source, o.customer_name, t.table_code, t.label AS table_label,
                   NULL::text AS notes, i.id AS item_id, i.name_snapshot, i.quantity,
                   i.customer_note, i.addons::text AS addons, m.kitchen_station
              FROM pos_order o
              LEFT JOIN order_item i ON i.hotel_id = o.hotel_id AND i.order_id = o.id
              LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
              LEFT JOIN dining_table t ON t.hotel_id = o.hotel_id AND t.id = o.table_id
             WHERE o.hotel_id = ? AND o.status <> 'CANCELLED'
            """;

    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;
    private final AuditService audit;

    public KitchenService(JdbcTemplate jdbc, ObjectMapper objectMapper, AuditService audit) {
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> list(String hotelId) {
        return list(hotelId, null);
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> list(String hotelId, String requestedStation) {
        String station = normalizeStation(requestedStation);
        return tickets(hotelId, null, station);
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> list(String hotelId, String requestedStation, int page, int size) {
        String station = normalizeStation(requestedStation);
        if (page < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Page must be zero or greater");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Page size must be between 1 and " + MAX_PAGE_SIZE);
        }
        return pagedTickets(hotelId, station, page, size);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public KitchenOrderTicketDto updateStatus(String hotelId, String userId, String orderId,
            KitchenStatus targetStatus) {
        return updateStatus(hotelId, userId, orderId, targetStatus, null);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public KitchenOrderTicketDto updateStatus(String hotelId, String userId, String orderId,
            KitchenStatus targetStatus, String callerRole) {
        List<LockedOrder> rows = jdbc.query("""
                SELECT id, order_number, status, kitchen_status, order_source
                  FROM pos_order
                 WHERE id = ? AND hotel_id = ?
                 FOR UPDATE
                """, (rs, rowNum) -> new LockedOrder(rs.getString("id"), rs.getString("order_number"),
                rs.getString("status"), rs.getString("kitchen_status"), rs.getString("order_source")),
                orderId, hotelId);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order not found");

        LockedOrder order = rows.getFirst();
        if ("CANCELLED".equals(order.orderStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "A cancelled order cannot be moved through the kitchen workflow");
        }
        KitchenStatus current;
        try {
            current = KitchenStatus.valueOf(order.kitchenStatus());
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Order has an invalid kitchen state");
        }
        if (isWaiter(callerRole) && (current != KitchenStatus.READY || targetStatus != KitchenStatus.SERVED)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Waiters may only move kitchen orders from READY to SERVED");
        }
        if (!current.canTransitionTo(targetStatus)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Kitchen status must advance one step from " + current);
        }

        Instant changedAt = Instant.now();
        jdbc.update("""
                UPDATE pos_order
                   SET kitchen_status = ?, kitchen_updated_at = ?
                 WHERE id = ? AND hotel_id = ?
                """, targetStatus.name(), Timestamp.from(changedAt), orderId, hotelId);
        audit.record(hotelId, userId, "KITCHEN_STATUS_CHANGED", "Order", orderId,
                current.name(), targetStatus.name());
        enqueueKitchenEvent(hotelId, orderId, "KITCHEN_STATUS_CHANGED", Map.of(
                "orderId", orderId,
                "orderNumber", order.orderNumber(),
                "previousKitchenStatus", current.name(),
                "kitchenStatus", targetStatus.name(),
                "kitchenUpdatedAt", changedAt.toString()));
        if ("QR_CUSTOMER".equals(order.orderSource())) {
            enqueueKitchenEvent(hotelId, orderId, "CUSTOMER_ORDER_STATUS_CHANGED", Map.of(
                    "orderId", orderId,
                    "orderNumber", order.orderNumber(),
                    "status", targetStatus.name(),
                    "kitchenStatus", targetStatus.name(),
                    "updatedAt", changedAt.toString()));
        }

        return tickets(hotelId, orderId, null).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order not found"));
    }

    private static boolean isWaiter(String role) {
        if (role == null) return false;
        String normalized = role.trim().toUpperCase(java.util.Locale.ROOT);
        return "WAITER".equals(normalized) || "ROLE_WAITER".equals(normalized);
    }

    private List<KitchenOrderTicketDto> tickets(String hotelId, String orderId, String station) {
        String filter = orderId == null
                ? " AND o.kitchen_status <> 'SERVED'"
                : " AND o.id = ?";
        String stationFilter = station == null || "ALL".equals(station)
                ? ""
                : " AND (m.kitchen_station = ? OR m.kitchen_station = 'ALL')";
        String sql = TICKET_SELECT + filter + stationFilter + " ORDER BY o.created_at, o.id, i.id";
        return jdbc.query(sql, statement -> {
            statement.setString(1, hotelId);
            int parameter = 2;
            if (orderId != null) statement.setString(parameter++, orderId);
            if (!stationFilter.isEmpty()) statement.setString(parameter, station);
        }, this::collectTickets);
    }

    private List<KitchenOrderTicketDto> pagedTickets(String hotelId, String station, int page, int size) {
        boolean filterStation = station != null && !"ALL".equals(station);
        String stationOrderFilter = filterStation ? """
                 AND EXISTS (
                     SELECT 1
                       FROM order_item station_item
                       JOIN menu_item station_menu
                         ON station_menu.hotel_id = station_item.hotel_id
                        AND station_menu.id = station_item.menu_item_id
                      WHERE station_item.hotel_id = o.hotel_id
                        AND station_item.order_id = o.id
                        AND (station_menu.kitchen_station = ? OR station_menu.kitchen_station = 'ALL')
                 )
                """ : "";
        String stationItemFilter = filterStation ? """
                 AND EXISTS (
                     SELECT 1
                       FROM menu_item station_menu
                      WHERE station_menu.hotel_id = i.hotel_id
                        AND station_menu.id = i.menu_item_id
                        AND (station_menu.kitchen_station = ? OR station_menu.kitchen_station = 'ALL')
                 )
                """ : "";
        String sql = """
                WITH selected_orders AS MATERIALIZED (
                    SELECT o.*
                      FROM pos_order o
                     WHERE o.hotel_id = ?
                       AND o.status <> 'CANCELLED'
                       AND o.kitchen_status <> 'SERVED'
                %s
                     ORDER BY o.created_at, o.id
                     LIMIT ? OFFSET ?
                )
                SELECT o.id, o.order_number, o.kitchen_status, o.created_at, o.kitchen_updated_at,
                       o.order_source, o.customer_name, t.table_code, t.label AS table_label,
                       NULL::text AS notes, i.id AS item_id, i.name_snapshot, i.quantity,
                       i.customer_note, i.addons::text AS addons, m.kitchen_station
                  FROM selected_orders o
                  LEFT JOIN order_item i ON i.hotel_id = o.hotel_id AND i.order_id = o.id
                %s
                  LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
                  LEFT JOIN dining_table t ON t.hotel_id = o.hotel_id AND t.id = o.table_id
                 ORDER BY o.created_at, o.id, i.id
                """.formatted(stationOrderFilter, stationItemFilter);
        long offset = (long) page * size;
        return jdbc.query(sql, statement -> {
            int parameter = 1;
            statement.setString(parameter++, hotelId);
            if (filterStation) statement.setString(parameter++, station);
            statement.setInt(parameter++, size);
            statement.setLong(parameter++, offset);
            if (filterStation) statement.setString(parameter, station);
        }, this::collectTickets);
    }

    private static String normalizeStation(String requestedStation) {
        if (requestedStation == null || requestedStation.isBlank()) return null;
        String station = requestedStation.trim().toUpperCase(java.util.Locale.ROOT);
        if (!List.of("ALL", "HOT_KITCHEN", "GRILL", "BEVERAGES", "DESSERTS").contains(station)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported kitchen station");
        }
        return station;
    }

    private List<KitchenOrderTicketDto> collectTickets(ResultSet rs) throws SQLException {
        // The query sorts by order ID and item ID, so every ticket's item rows are contiguous.
        // Build sequentially to avoid a hash lookup and map entry for every row in a large queue.
        List<KitchenOrderTicketDto> tickets = new ArrayList<>();
        String currentTicketId = null;
        TicketBuilder currentTicket = null;
        while (rs.next()) {
            String id = rs.getString("id");
            if (!id.equals(currentTicketId)) {
                if (currentTicket != null) tickets.add(currentTicket.toDto());
                currentTicketId = id;
                currentTicket = new TicketBuilder(id, rs.getString("order_number"),
                        KitchenStatus.valueOf(rs.getString("kitchen_status")),
                        instant(rs, "created_at"), instant(rs, "kitchen_updated_at"), rs.getString("notes"),
                        rs.getString("order_source"), rs.getString("table_code"),
                        rs.getString("table_label"), rs.getString("customer_name"));
            }
            String itemName = rs.getString("name_snapshot");
            if (itemName != null) {
                currentTicket.items().add(new KitchenOrderItemDto(rs.getString("item_id"), itemName,
                        rs.getInt("quantity"), rs.getString("customer_note"), readAddons(rs.getString("addons"))));
            }
        }
        if (currentTicket != null) tickets.add(currentTicket.toDto());
        return tickets;
    }

    private void enqueueKitchenEvent(String hotelId, String orderId, String eventType, Map<String, ?> payload) {
        try {
            jdbc.update("""
                    INSERT INTO outbox_events
                      (event_id, hotel_id, aggregate_type, aggregate_id, event_type, payload,
                       state, attempts, next_attempt_at, created_at, updated_at)
                    VALUES (?, ?, 'Order', ?, ?, ?::jsonb, 'PENDING', 0,
                            clock_timestamp(), clock_timestamp(), clock_timestamp())
                    """, UUID.randomUUID(), hotelId, orderId, eventType, objectMapper.writeValueAsString(payload));
        } catch (JsonProcessingException exception) {
            throw new IllegalArgumentException("Kitchen event could not be serialized", exception);
        }
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp timestamp = rs.getTimestamp(column);
        return timestamp == null ? null : timestamp.toInstant();
    }

    private List<String> readAddons(String raw) throws SQLException {
        if (raw == null || raw.isBlank() || "null".equals(raw)) return List.of();
        try {
            List<String> addons = objectMapper.readValue(raw, new TypeReference<>() { });
            return addons == null ? List.of() : List.copyOf(addons);
        } catch (JsonProcessingException | RuntimeException exception) {
            throw new SQLException("Stored order add-ons are invalid", exception);
        }
    }

    private record LockedOrder(String id, String orderNumber, String orderStatus, String kitchenStatus,
            String orderSource) { }

    private static final class TicketBuilder {
        private final String orderId;
        private final String orderNumber;
        private final KitchenStatus kitchenStatus;
        private final Instant createdAt;
        private final Instant kitchenUpdatedAt;
        private final String notes;
        private final String orderSource;
        private final String tableCode;
        private final String tableLabel;
        private final String customerName;
        private final List<KitchenOrderItemDto> items = new ArrayList<>();

        private TicketBuilder(String orderId, String orderNumber, KitchenStatus kitchenStatus, Instant createdAt,
                Instant kitchenUpdatedAt, String notes, String orderSource, String tableCode,
                String tableLabel, String customerName) {
            this.orderId = orderId;
            this.orderNumber = orderNumber;
            this.kitchenStatus = kitchenStatus;
            this.createdAt = createdAt;
            this.kitchenUpdatedAt = kitchenUpdatedAt;
            this.notes = notes;
            this.orderSource = orderSource;
            this.tableCode = tableCode;
            this.tableLabel = tableLabel;
            this.customerName = customerName;
        }

        private List<KitchenOrderItemDto> items() { return items; }

        private KitchenOrderTicketDto toDto() {
            return new KitchenOrderTicketDto(orderId, orderNumber, List.copyOf(items), notes, kitchenStatus,
                    createdAt, kitchenUpdatedAt, orderSource, tableCode, tableLabel, customerName);
        }
    }

}
