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
import java.util.Comparator;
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

    private static final int MAX_PAGE_SIZE = 1000;

    private static final String TICKET_SELECT = """
            SELECT o.id, o.id AS order_id, 1 AS round_number,
                   o.order_number, o.kitchen_status, o.created_at, o.kitchen_updated_at,
                   o.order_source, o.customer_name, t.table_code, t.label AS table_label,
                   NULL::text AS notes, i.id AS item_id, i.name_snapshot,
                   (i.quantity - COALESCE(addon_items.quantity, 0)) AS quantity,
                   i.customer_note, i.addons::text AS addons, m.kitchen_station
              FROM pos_order o
              LEFT JOIN order_item i ON i.hotel_id = o.hotel_id AND i.order_id = o.id
              LEFT JOIN LATERAL (
                  SELECT COALESCE(SUM(ticket_item.quantity), 0)::integer AS quantity
                    FROM kitchen_addon_ticket ticket
                    JOIN kitchen_addon_ticket_item ticket_item
                      ON ticket_item.hotel_id = ticket.hotel_id
                     AND ticket_item.ticket_id = ticket.id
                   WHERE ticket.hotel_id = o.hotel_id
                     AND ticket.order_id = o.id
                     AND ticket_item.menu_item_id = i.menu_item_id
              ) addon_items ON TRUE
              LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
              LEFT JOIN dining_table t ON t.hotel_id = o.hotel_id AND t.id = o.table_id
             WHERE o.hotel_id = ? AND o.status <> 'CANCELLED'
               AND (i.id IS NULL OR i.quantity > COALESCE(addon_items.quantity, 0))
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
        return tickets(hotelId, station);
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
    public KitchenOrderTicketDto updateStatus(String hotelId, String userId, String ticketId,
            KitchenStatus targetStatus) {
        return updateStatus(hotelId, userId, ticketId, targetStatus, "COOK");
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public KitchenOrderTicketDto updateStatus(String hotelId, String userId, String ticketId,
            KitchenStatus targetStatus, String callerRole) {
        List<LockedAddonTicket> addonRows = jdbc.query("""
                SELECT ticket.id, ticket.order_id, order_row.order_number, order_row.status AS order_status,
                       ticket.kitchen_status, order_row.order_source
                  FROM kitchen_addon_ticket ticket
                  JOIN pos_order order_row
                    ON order_row.hotel_id = ticket.hotel_id AND order_row.id = ticket.order_id
                 WHERE ticket.id = ? AND ticket.hotel_id = ?
                 FOR UPDATE OF ticket, order_row
                """, (rs, rowNum) -> new LockedAddonTicket(rs.getString("id"), rs.getString("order_id"),
                rs.getString("order_number"), rs.getString("order_status"),
                rs.getString("kitchen_status"), rs.getString("order_source")), ticketId, hotelId);
        if (!addonRows.isEmpty()) {
            return updateAddonTicketStatus(hotelId, userId, addonRows.getFirst(), targetStatus, callerRole);
        }

        List<LockedOrder> rows = jdbc.query("""
                SELECT id, order_number, status, kitchen_status, order_source
                  FROM pos_order
                 WHERE id = ? AND hotel_id = ?
                 FOR UPDATE
                """, (rs, rowNum) -> new LockedOrder(rs.getString("id"), rs.getString("order_number"),
                rs.getString("status"), rs.getString("kitchen_status"), rs.getString("order_source")),
                ticketId, hotelId);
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
        if (!current.canTransitionTo(targetStatus)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Kitchen status must advance one step from " + current);
        }
        authorizeTransition(callerRole, current, targetStatus);

        Instant changedAt = Instant.now();
        jdbc.update("""
                UPDATE pos_order
                   SET kitchen_status = ?, kitchen_updated_at = ?
                 WHERE id = ? AND hotel_id = ?
                """, targetStatus.name(), Timestamp.from(changedAt), ticketId, hotelId);
        audit.record(hotelId, userId, "KITCHEN_STATUS_CHANGED", "Order", ticketId,
                current.name(), targetStatus.name());
        enqueueKitchenEvent(hotelId, ticketId, "KITCHEN_STATUS_CHANGED", Map.of(
                "orderId", ticketId,
                "orderNumber", order.orderNumber(),
                "previousKitchenStatus", current.name(),
                "kitchenStatus", targetStatus.name(),
                "kitchenUpdatedAt", changedAt.toString()));
        if ("QR_CUSTOMER".equals(order.orderSource())) {
            enqueueKitchenEvent(hotelId, ticketId, "CUSTOMER_ORDER_STATUS_CHANGED", Map.of(
                    "orderId", ticketId,
                    "orderNumber", order.orderNumber(),
                    "status", targetStatus.name(),
                    "kitchenStatus", targetStatus.name(),
                    "updatedAt", changedAt.toString()));
        }

        return orderTickets(hotelId, ticketId, null).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order not found"));
    }

    private KitchenOrderTicketDto updateAddonTicketStatus(String hotelId, String userId,
            LockedAddonTicket ticket, KitchenStatus targetStatus, String callerRole) {
        if ("CANCELLED".equals(ticket.orderStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "A cancelled order cannot be moved through the kitchen workflow");
        }
        KitchenStatus current;
        try {
            current = KitchenStatus.valueOf(ticket.kitchenStatus());
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Kitchen ticket has an invalid state");
        }
        if (!current.canTransitionTo(targetStatus)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Kitchen status must advance one step from " + current);
        }
        authorizeTransition(callerRole, current, targetStatus);

        Instant changedAt = Instant.now();
        jdbc.update("""
                UPDATE kitchen_addon_ticket
                   SET kitchen_status = ?, kitchen_updated_at = ?
                 WHERE id = ? AND hotel_id = ?
                """, targetStatus.name(), Timestamp.from(changedAt), ticket.id(), hotelId);
        audit.record(hotelId, userId, "KITCHEN_STATUS_CHANGED", "KitchenTicket", ticket.id(),
                current.name(), targetStatus.name());
        enqueueKitchenEvent(hotelId, ticket.id(), "KITCHEN_STATUS_CHANGED", Map.of(
                "orderId", ticket.id(),
                "ticketId", ticket.id(),
                "parentOrderId", ticket.orderId(),
                "orderNumber", ticket.orderNumber(),
                "previousKitchenStatus", current.name(),
                "kitchenStatus", targetStatus.name(),
                "kitchenUpdatedAt", changedAt.toString()));

        return addonTickets(hotelId, ticket.id(), null).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen ticket not found"));
    }

    private static boolean isWaiter(String role) {
        if (role == null) return false;
        String normalized = role.trim().toUpperCase(java.util.Locale.ROOT);
        return "WAITER".equals(normalized) || "ROLE_WAITER".equals(normalized);
    }

    private static boolean isCook(String role) {
        if (role == null) return false;
        String normalized = role.trim().toUpperCase(java.util.Locale.ROOT);
        return "COOK".equals(normalized) || "ROLE_COOK".equals(normalized);
    }

    private static void authorizeTransition(String callerRole, KitchenStatus current, KitchenStatus target) {
        if (callerRole == null || callerRole.isBlank()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "A caller role is required to update kitchen order status");
        }
        if (isWaiter(callerRole)) {
            if (current != KitchenStatus.READY || target != KitchenStatus.SERVED) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Waiters may only move kitchen orders from READY to SERVED");
            }
            return;
        }
        if (isCook(callerRole)) {
            if ((current == KitchenStatus.QUEUED && target == KitchenStatus.PREPARING)
                    || (current == KitchenStatus.PREPARING && target == KitchenStatus.READY)) {
                return;
            }
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Cooks may only move kitchen orders from QUEUED to PREPARING or PREPARING to READY");
        }
        throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Only cooks and waiters may update kitchen order status");
    }

    private List<KitchenOrderTicketDto> orderTickets(String hotelId, String orderId, String station) {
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

    private List<KitchenOrderTicketDto> tickets(String hotelId, String station) {
        List<KitchenOrderTicketDto> combined = new ArrayList<>(orderTickets(hotelId, null, station));
        combined.addAll(addonTickets(hotelId, null, station));
        combined.sort(Comparator.comparing(KitchenOrderTicketDto::createdAt)
                .thenComparing(KitchenOrderTicketDto::id));
        return combined;
    }

    private List<KitchenOrderTicketDto> addonTickets(String hotelId, String ticketId, String station) {
        String ticketFilter = ticketId == null
                ? " AND ticket.kitchen_status <> 'SERVED'"
                : " AND ticket.id = ?";
        String stationFilter = station == null || "ALL".equals(station)
                ? ""
                : " AND (menu.kitchen_station = ? OR menu.kitchen_station = 'ALL')";
        String sql = """
                SELECT ticket.id, ticket.order_id, ticket.round_number,
                       order_row.order_number, ticket.kitchen_status, ticket.created_at,
                       ticket.kitchen_updated_at, order_row.order_source, order_row.customer_name,
                       dining_table.table_code, dining_table.label AS table_label,
                       'Additional items'::text AS notes, ticket_item.id AS item_id,
                       ticket_item.name_snapshot, ticket_item.quantity,
                       ticket_item.customer_note, ticket_item.addons::text AS addons,
                       menu.kitchen_station
                  FROM kitchen_addon_ticket ticket
                  JOIN pos_order order_row
                    ON order_row.hotel_id = ticket.hotel_id AND order_row.id = ticket.order_id
                  LEFT JOIN kitchen_addon_ticket_item ticket_item
                    ON ticket_item.hotel_id = ticket.hotel_id AND ticket_item.ticket_id = ticket.id
                  LEFT JOIN menu_item menu
                    ON menu.hotel_id = ticket_item.hotel_id AND menu.id = ticket_item.menu_item_id
                  LEFT JOIN dining_table
                    ON dining_table.hotel_id = order_row.hotel_id AND dining_table.id = order_row.table_id
                 WHERE ticket.hotel_id = ?
                   AND order_row.status <> 'CANCELLED'
                """ + ticketFilter + stationFilter
                + " ORDER BY ticket.created_at, ticket.id, ticket_item.id";
        return jdbc.query(sql, statement -> {
            statement.setString(1, hotelId);
            int parameter = 2;
            if (ticketId != null) statement.setString(parameter++, ticketId);
            if (!stationFilter.isEmpty()) statement.setString(parameter, station);
        }, this::collectTickets);
    }

    private List<KitchenOrderTicketDto> pagedTickets(String hotelId, String station, int page, int size) {
        List<KitchenOrderTicketDto> allTickets = tickets(hotelId, station);
        long startLong = (long) page * size;
        if (startLong >= allTickets.size()) return List.of();
        int start = (int) startLong;
        int end = Math.min(start + size, allTickets.size());
        return List.copyOf(allTickets.subList(start, end));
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
                currentTicket = new TicketBuilder(id, rs.getString("order_id"), rs.getInt("round_number"),
                        rs.getString("order_number"),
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
    private record LockedAddonTicket(String id, String orderId, String orderNumber, String orderStatus,
            String kitchenStatus, String orderSource) { }

    private static final class TicketBuilder {
        private final String ticketId;
        private final String orderId;
        private final int roundNumber;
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

        private TicketBuilder(String ticketId, String orderId, int roundNumber, String orderNumber,
                KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt,
                String notes, String orderSource, String tableCode,
                String tableLabel, String customerName) {
            this.ticketId = ticketId;
            this.orderId = orderId;
            this.roundNumber = roundNumber;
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
            return new KitchenOrderTicketDto(ticketId, orderNumber, List.copyOf(items), notes, kitchenStatus,
                    createdAt, kitchenUpdatedAt, orderSource, tableCode, tableLabel, customerName,
                    orderId, roundNumber);
        }
    }

}
