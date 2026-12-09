package com.nelja.urqr.kitchen;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.audit.AuditService;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class KitchenService {

    private static final String TICKET_SELECT = """
            SELECT o.id, o.order_number, o.kitchen_status, o.created_at, o.kitchen_updated_at,
                   NULL::text AS notes, i.id AS item_id, i.name_snapshot, i.quantity
              FROM pos_order o
              LEFT JOIN order_item i ON i.hotel_id = o.hotel_id AND i.order_id = o.id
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
        return tickets(hotelId, null);
    }

    @Transactional
    public KitchenOrderTicketDto updateStatus(String hotelId, String userId, String orderId,
            KitchenStatus targetStatus) {
        List<LockedOrder> rows = jdbc.query("""
                SELECT id, order_number, status, kitchen_status
                  FROM pos_order
                 WHERE id = ? AND hotel_id = ?
                 FOR UPDATE
                """, (rs, rowNum) -> new LockedOrder(rs.getString("id"), rs.getString("order_number"),
                rs.getString("status"), rs.getString("kitchen_status")), orderId, hotelId);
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
        enqueueKitchenEvent(hotelId, orderId, "CUSTOMER_ORDER_STATUS_CHANGED", Map.of(
                "orderId", orderId,
                "orderNumber", order.orderNumber(),
                "kitchenStatus", targetStatus.name(),
                "updatedAt", changedAt.toString()));

        return tickets(hotelId, orderId).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order not found"));
    }

    private List<KitchenOrderTicketDto> tickets(String hotelId, String orderId) {
        String filter = orderId == null
                ? " AND o.kitchen_status <> 'SERVED'"
                : " AND o.id = ?";
        String sql = TICKET_SELECT + filter + " ORDER BY o.created_at, o.id, i.id";
        return jdbc.query(sql, statement -> {
            statement.setString(1, hotelId);
            if (orderId != null) statement.setString(2, orderId);
        }, this::collectTickets);
    }

    private List<KitchenOrderTicketDto> collectTickets(ResultSet rs) throws SQLException {
        Map<String, TicketBuilder> tickets = new LinkedHashMap<>();
        while (rs.next()) {
            String id = rs.getString("id");
            TicketBuilder ticket = tickets.computeIfAbsent(id, ignored -> {
                try {
                    return new TicketBuilder(id, rs.getString("order_number"),
                            KitchenStatus.valueOf(rs.getString("kitchen_status")),
                            instant(rs, "created_at"), instant(rs, "kitchen_updated_at"), rs.getString("notes"));
                } catch (SQLException exception) {
                    throw new TicketReadException(exception);
                }
            });
            String itemName = rs.getString("name_snapshot");
            if (itemName != null) {
                ticket.items().add(new KitchenOrderItemDto(rs.getString("item_id"), itemName,
                        rs.getInt("quantity")));
            }
        }
        return tickets.values().stream().map(TicketBuilder::toDto).toList();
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

    private record LockedOrder(String id, String orderNumber, String orderStatus, String kitchenStatus) { }

    private static final class TicketBuilder {
        private final String orderId;
        private final String orderNumber;
        private final KitchenStatus kitchenStatus;
        private final Instant createdAt;
        private final Instant kitchenUpdatedAt;
        private final String notes;
        private final List<KitchenOrderItemDto> items = new ArrayList<>();

        private TicketBuilder(String orderId, String orderNumber, KitchenStatus kitchenStatus, Instant createdAt,
                Instant kitchenUpdatedAt, String notes) {
            this.orderId = orderId;
            this.orderNumber = orderNumber;
            this.kitchenStatus = kitchenStatus;
            this.createdAt = createdAt;
            this.kitchenUpdatedAt = kitchenUpdatedAt;
            this.notes = notes;
        }

        private List<KitchenOrderItemDto> items() { return items; }

        private KitchenOrderTicketDto toDto() {
            return new KitchenOrderTicketDto(orderId, orderNumber, List.copyOf(items), notes, kitchenStatus,
                    createdAt, kitchenUpdatedAt);
        }
    }

    private static final class TicketReadException extends RuntimeException {
        private TicketReadException(SQLException cause) { super(cause); }
    }
}
