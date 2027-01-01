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
import java.util.HashMap;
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
            WITH addon_items AS (
                SELECT ticket.hotel_id, ticket.order_id, ticket_item.menu_item_id,
                       SUM(ticket_item.quantity)::integer AS quantity
                  FROM kitchen_addon_ticket ticket
                  JOIN kitchen_addon_ticket_item ticket_item
                    ON ticket_item.hotel_id = ticket.hotel_id
                   AND ticket_item.ticket_id = ticket.id
                 WHERE ticket.hotel_id = ?
                 GROUP BY ticket.hotel_id, ticket.order_id, ticket_item.menu_item_id
            )
            SELECT o.id, o.id AS order_id, 1 AS round_number,
                   o.order_number, o.kitchen_status, o.created_at, o.kitchen_updated_at,
                   o.order_source, o.order_type, o.customer_name, waiter.username AS waiter_name,
                   t.table_code, t.label AS table_label, c.chair_code,
                   NULL::text AS notes, i.id AS item_id, i.name_snapshot,
                   (i.quantity - COALESCE(addon_items.quantity, 0)) AS quantity,
                   i.customer_note, i.addons::text AS addons, m.kitchen_station,
                   m.image_url AS image_url,
                   i.kitchen_status AS item_kitchen_status,
                   i.kitchen_updated_at AS item_kitchen_updated_at,
                   i.kitchen_queued_at, i.course_number, course.state AS course_state,
                   course.fired_at AS course_fired_at
              FROM pos_order o
              LEFT JOIN order_item i ON i.hotel_id = o.hotel_id AND i.order_id = o.id
              LEFT JOIN order_course course ON course.hotel_id = i.hotel_id AND course.order_id = i.order_id
                   AND course.course_number = i.course_number
              LEFT JOIN addon_items
                ON addon_items.hotel_id = o.hotel_id
               AND addon_items.order_id = o.id
               AND addon_items.menu_item_id = i.menu_item_id
              LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
              LEFT JOIN dining_table t ON t.hotel_id = o.hotel_id AND t.id = o.table_id
              LEFT JOIN dining_chair c ON c.hotel_id = o.hotel_id AND c.id = o.chair_id
              LEFT JOIN staff_user waiter ON waiter.hotel_id = o.hotel_id AND waiter.id = o.created_by
                   AND o.order_source = 'WAITER'
             WHERE o.hotel_id = ? AND o.status <> 'CANCELLED'
               AND (i.id IS NULL OR (i.kitchen_status <> 'CANCELLED'
                    AND i.quantity > COALESCE(addon_items.quantity, 0)
                    AND COALESCE(course.state, 'FIRED') IN ('FIRED', 'COMPLETED')))
            """;

    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;
    private final AuditService audit;
    private final com.nelja.urqr.common.access.HotelKitchenStationService stationService;
    private final KitchenSlaPolicyService slaPolicies;
    private final com.nelja.urqr.common.access.OrderCourseLifecycle courses;
    private final com.nelja.urqr.common.access.InventoryOrderLifecycle inventory;

    public KitchenService(JdbcTemplate jdbc, ObjectMapper objectMapper, AuditService audit) {
        this(jdbc, objectMapper, audit, null, null, null, null);
    }

    public KitchenService(JdbcTemplate jdbc, ObjectMapper objectMapper, AuditService audit,
            com.nelja.urqr.common.access.HotelKitchenStationService stationService) {
        this(jdbc, objectMapper, audit, stationService, null, null, null);
    }

    public KitchenService(JdbcTemplate jdbc, ObjectMapper objectMapper, AuditService audit,
            com.nelja.urqr.common.access.HotelKitchenStationService stationService,
            KitchenSlaPolicyService slaPolicies, com.nelja.urqr.common.access.OrderCourseLifecycle courses) {
        this(jdbc, objectMapper, audit, stationService, slaPolicies, courses, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public KitchenService(JdbcTemplate jdbc, ObjectMapper objectMapper, AuditService audit,
            com.nelja.urqr.common.access.HotelKitchenStationService stationService,
            KitchenSlaPolicyService slaPolicies, com.nelja.urqr.common.access.OrderCourseLifecycle courses,
            com.nelja.urqr.common.access.InventoryOrderLifecycle inventory) {
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
        this.audit = audit;
        this.stationService = stationService;
        this.slaPolicies = slaPolicies;
        this.courses = courses;
        this.inventory = inventory;
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> list(String hotelId) {
        return list(hotelId, null);
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> list(String hotelId, String requestedStation) {
        return list(hotelId, requestedStation, false);
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> list(String hotelId, String requestedStation, boolean includeServed) {
        String station = normalizeStation(hotelId, requestedStation);
        return tickets(hotelId, station, includeServed);
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> list(String hotelId, String requestedStation, int page, int size) {
        return list(hotelId, requestedStation, page, size, false);
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> list(String hotelId, String requestedStation, int page, int size,
            boolean includeServed) {
        String station = normalizeStation(hotelId, requestedStation);
        if (page < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Page must be zero or greater");
        }
        if (size < 1 || size > MAX_PAGE_SIZE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Page size must be between 1 and " + MAX_PAGE_SIZE);
        }
        return pagedTickets(hotelId, station, includeServed, page, size);
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> listForWaiter(String hotelId, String waiterId,
            String requestedStation, Integer page, Integer size, boolean includeServed) {
        String station = normalizeStation(hotelId, requestedStation);
        List<String> assignedCodes = jdbc.queryForList("""
                SELECT chair_code FROM dining_chair
                 WHERE hotel_id = ? AND assigned_waiter_id = ? AND active = TRUE
                """, String.class, hotelId, waiterId);
        java.util.Set<String> assignedUpper = new java.util.HashSet<>();
        if (assignedCodes != null) {
            for (String code : assignedCodes) {
                if (code != null && !code.isBlank()) {
                    assignedUpper.add(code.trim().toUpperCase(java.util.Locale.ROOT));
                }
            }
        }
        List<KitchenOrderTicketDto> all = tickets(hotelId, station, includeServed).stream()
                .filter(ticket -> !"TAKEAWAY".equalsIgnoreCase(ticket.orderType()))
                .filter(ticket -> ticket.chairCode() != null
                        && assignedUpper.contains(ticket.chairCode().trim().toUpperCase(java.util.Locale.ROOT)))
                .toList();
        if (page == null && size == null) return all;
        int pageNumber = page == null ? 0 : page;
        int pageSize = size == null ? 200 : size;
        if (pageNumber < 0 || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid kitchen page or page size");
        }
        long start = (long) pageNumber * pageSize;
        if (start >= all.size()) return List.of();
        return List.copyOf(all.subList((int) start, Math.min((int) start + pageSize, all.size())));
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> listForWaiter(String hotelId, String waiterId,
            String requestedStation, Integer page, Integer size) {
        return listForWaiter(hotelId, waiterId, requestedStation, page, size, false);
    }

    @Transactional(readOnly = true)
    public List<KitchenOrderTicketDto> listForCook(String hotelId, String cookId,
            String requestedStation, Integer page, Integer size, boolean includeServed,
            String tokenStation) {
        String assignedStation = resolveCookStation(hotelId, cookId, "COOK", tokenStation);
        String requested = normalizeStation(hotelId, requestedStation);
        String effectiveStation;
        if (!"ALL".equals(assignedStation)) {
            if (requested != null && !"ALL".equals(requested) && !assignedStation.equals(requested)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Cook is only authorized for kitchen station " + assignedStation);
            }
            effectiveStation = assignedStation;
        } else {
            effectiveStation = requested;
        }
        if (page == null && size == null) {
            return list(hotelId, effectiveStation, includeServed);
        }
        return list(hotelId, effectiveStation,
                page == null ? 0 : page,
                size == null ? 200 : size, includeServed);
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
        if (isWaiter(callerRole)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Waiters must advance one assigned order item at a time");
        }
        List<String> addonOrderIds = jdbc.queryForList("""
                SELECT order_id FROM kitchen_addon_ticket WHERE id = ? AND hotel_id = ?
                """, String.class, ticketId, hotelId);
        if (!addonOrderIds.isEmpty()) {
            LockedOrder parentOrder = lockOrder(hotelId, addonOrderIds.getFirst());
            if (parentOrder == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order not found");
            }
            assertWaiterAssigned(hotelId, userId, callerRole, parentOrder.id());
            List<LockedAddonTicket> addonRows = jdbc.query("""
                    SELECT ticket.id, ticket.order_id, order_row.order_number,
                           order_row.status AS order_status, ticket.kitchen_status,
                           order_row.order_source, order_row.order_type, order_row.chair_id
                      FROM kitchen_addon_ticket ticket
                      JOIN pos_order order_row
                        ON order_row.hotel_id = ticket.hotel_id AND order_row.id = ticket.order_id
                     WHERE ticket.id = ? AND ticket.hotel_id = ?
                     FOR UPDATE OF ticket
                    """, (rs, rowNum) -> new LockedAddonTicket(rs.getString("id"), rs.getString("order_id"),
                    rs.getString("order_number"), rs.getString("order_status"),
                    rs.getString("kitchen_status"), rs.getString("order_source"),
                    rs.getString("order_type"), rs.getString("chair_id")), ticketId, hotelId);
            if (!addonRows.isEmpty()) {
                return updateAddonTicketStatus(hotelId, userId, addonRows.getFirst(), targetStatus, callerRole);
            }
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen ticket not found");
        }

        LockedOrder order = lockOrder(hotelId, ticketId);
        if (order == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order not found");
        assertWaiterAssigned(hotelId, userId, callerRole, order.id());
        if ("CANCELLED".equals(order.orderStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "A cancelled order cannot be moved through the kitchen workflow");
        }
        KitchenStatus current = readOrderTicketKitchenStatus(hotelId, ticketId, order.kitchenStatus());
        if (!current.canTransitionTo(targetStatus)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Kitchen status must advance one step from " + current);
        }
        authorizeTransition(callerRole, current, targetStatus);
        assertCookStationForOrder(hotelId, userId, callerRole, ticketId);
        KitchenStatus effectiveTarget = resolveTargetStatus(order.orderType(), targetStatus);

        Instant changedAt = Instant.now();
        if (inventory != null && effectiveTarget == KitchenStatus.PREPARING) {
            List<String> itemIds = jdbc.queryForList("""
                    SELECT item.id FROM order_item item
                      JOIN order_course course ON course.hotel_id = item.hotel_id AND course.order_id = item.order_id
                           AND course.course_number = item.course_number
                     WHERE item.hotel_id = ? AND item.order_id = ? AND item.kitchen_status = 'QUEUED'
                       AND course.state = 'FIRED' ORDER BY item.id
                    """,
                    String.class, hotelId, ticketId);
            for (String itemId : itemIds) inventory.consumeItem(hotelId, ticketId, itemId, userId);
        }
        jdbc.update("""
                UPDATE pos_order
                   SET kitchen_status = ?, kitchen_updated_at = ?
                 WHERE id = ? AND hotel_id = ?
                """, effectiveTarget.name(), Timestamp.from(changedAt), ticketId, hotelId);
        jdbc.update("""
            UPDATE order_item
               SET kitchen_status = ?, kitchen_updated_at = ?
             WHERE order_id = ? AND hotel_id = ? AND kitchen_status = ?
               AND EXISTS (SELECT 1 FROM order_course course
                            WHERE course.hotel_id = order_item.hotel_id AND course.order_id = order_item.order_id
                              AND course.course_number = order_item.course_number AND course.state = 'FIRED')
            """, effectiveTarget.name(), Timestamp.from(changedAt), ticketId, hotelId, current.name());
        refreshOrderKitchenSummary(hotelId, ticketId, changedAt);
        audit.record(hotelId, userId, "KITCHEN_STATUS_CHANGED", "Order", ticketId,
                current.name(), effectiveTarget.name());
        enqueueKitchenEvent(hotelId, ticketId, "KITCHEN_STATUS_CHANGED", Map.of(
                "orderId", ticketId,
                "orderNumber", order.orderNumber(),
                "previousKitchenStatus", current.name(),
                "kitchenStatus", effectiveTarget.name(),
                "kitchenUpdatedAt", changedAt.toString()));
        if ("QR_CUSTOMER".equals(order.orderSource()) || order.chairId() != null) {
            enqueueKitchenEvent(hotelId, ticketId, "CUSTOMER_ORDER_STATUS_CHANGED", Map.of(
                    "orderId", ticketId,
                    "orderNumber", order.orderNumber(),
                    "status", effectiveTarget.name(),
                    "kitchenStatus", effectiveTarget.name(),
                    "updatedAt", changedAt.toString()));
        }

        return orderTickets(hotelId, ticketId, null, false).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order not found"));
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public KitchenOrderTicketDto updateItemStatus(String hotelId, String userId, String ticketId,
            String itemId, KitchenStatus targetStatus, String callerRole) {
        List<String> parentOrderIds = jdbc.queryForList("""
                SELECT order_id FROM order_item
                 WHERE id = ? AND order_id = ? AND hotel_id = ?
                """, String.class, itemId, ticketId, hotelId);
        boolean addonTicket = parentOrderIds.isEmpty();
        if (addonTicket) {
            parentOrderIds = jdbc.queryForList("""
                    SELECT ticket.order_id
                      FROM kitchen_addon_ticket_item item
                      JOIN kitchen_addon_ticket ticket
                        ON ticket.hotel_id = item.hotel_id AND ticket.id = item.ticket_id
                     WHERE item.id = ? AND ticket.id = ? AND ticket.hotel_id = ?
                    """, String.class, itemId, ticketId, hotelId);
        }
        if (parentOrderIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order item not found");
        }

        String parentOrderId = parentOrderIds.getFirst();
        LockedOrder parentOrder = lockOrder(hotelId, parentOrderId);
        if (parentOrder == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order not found");
        }
        assertWaiterAssigned(hotelId, userId, callerRole, parentOrderId);
        if ("CANCELLED".equals(parentOrder.orderStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "An item from a cancelled order cannot be moved through the kitchen workflow");
        }

        LockedKitchenItem item;
        if (addonTicket) {
            List<String> lockedTickets = jdbc.query("""
                    SELECT id FROM kitchen_addon_ticket
                     WHERE id = ? AND order_id = ? AND hotel_id = ?
                     FOR UPDATE
                    """, (rs, rowNum) -> rs.getString("id"), ticketId, parentOrderId, hotelId);
            if (lockedTickets.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen ticket not found");
            }
            List<LockedKitchenItem> addonItems = jdbc.query("""
                    SELECT item.id AS item_id, ticket.id AS ticket_id, ticket.order_id,
                           order_row.order_number, order_row.status AS order_status,
                           item.kitchen_status, order_row.order_source, order_row.order_type, order_row.chair_id
                      FROM kitchen_addon_ticket_item item
                      JOIN kitchen_addon_ticket ticket
                        ON ticket.hotel_id = item.hotel_id AND ticket.id = item.ticket_id
                      JOIN pos_order order_row
                        ON order_row.hotel_id = ticket.hotel_id AND order_row.id = ticket.order_id
                     WHERE item.id = ? AND ticket.id = ? AND ticket.hotel_id = ?
                     FOR UPDATE OF item
                    """, (rs, rowNum) -> new LockedKitchenItem(rs.getString("item_id"),
                    rs.getString("ticket_id"), rs.getString("order_id"), rs.getString("order_number"),
                    rs.getString("order_status"), rs.getString("kitchen_status"),
                    rs.getString("order_source"), rs.getString("order_type"), rs.getString("chair_id"), true),
                    itemId, ticketId, hotelId);
            if (addonItems.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order item not found");
            }
            item = addonItems.getFirst();
        } else {
            List<LockedKitchenItem> orderItems = jdbc.query("""
                    SELECT item.id AS item_id, item.order_id, order_row.order_number,
                           order_row.status AS order_status, item.kitchen_status,
                           order_row.order_source, order_row.order_type, order_row.chair_id
                      FROM order_item item
                      JOIN pos_order order_row
                        ON order_row.hotel_id = item.hotel_id AND order_row.id = item.order_id
                      JOIN order_course course
                        ON course.hotel_id = item.hotel_id AND course.order_id = item.order_id
                       AND course.course_number = item.course_number AND course.state = 'FIRED'
                     WHERE item.id = ? AND item.order_id = ? AND item.hotel_id = ?
                     FOR UPDATE OF item
                    """, (rs, rowNum) -> new LockedKitchenItem(rs.getString("item_id"), ticketId,
                    rs.getString("order_id"), rs.getString("order_number"), rs.getString("order_status"),
                    rs.getString("kitchen_status"), rs.getString("order_source"),
                    rs.getString("order_type"), rs.getString("chair_id"), false), itemId, ticketId, hotelId);
            if (orderItems.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen order item not found");
            }
            item = orderItems.getFirst();
        }

        if ("CANCELLED".equals(item.orderStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "An item from a cancelled order cannot be moved through the kitchen workflow");
        }
        KitchenStatus current = parseKitchenStatus(item.kitchenStatus(), "Kitchen item has an invalid state");
        if (targetStatus == null || !current.canTransitionTo(targetStatus)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Kitchen item status must advance one step from " + current);
        }
        if (isWaiter(callerRole)) {
            if (current != KitchenStatus.READY || targetStatus != KitchenStatus.SERVED) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Waiters may only mark an assigned READY item as SERVED");
            }
        } else {
            authorizeTransition(callerRole, current, targetStatus);
            assertCookStationForItem(hotelId, userId, callerRole, item.itemId(), item.addonTicket());
        }

        KitchenStatus effectiveTarget = resolveTargetStatus(item.orderType(), targetStatus);
        Instant changedAt = Instant.now();
        if (inventory != null && !item.addonTicket() && current == KitchenStatus.QUEUED
                && effectiveTarget == KitchenStatus.PREPARING) {
            inventory.consumeItem(hotelId, parentOrderId, item.itemId(), userId);
        }
        if (item.addonTicket()) {
            jdbc.update("""
                    UPDATE kitchen_addon_ticket_item
                       SET kitchen_status = ?, kitchen_updated_at = ?
                     WHERE id = ? AND ticket_id = ? AND hotel_id = ?
                    """, effectiveTarget.name(), Timestamp.from(changedAt), item.itemId(), ticketId, hotelId);
        } else {
            jdbc.update("""
                    UPDATE order_item
                       SET kitchen_status = ?, kitchen_updated_at = ?
                     WHERE id = ? AND order_id = ? AND hotel_id = ?
                    """, effectiveTarget.name(), Timestamp.from(changedAt), item.itemId(), item.orderId(), hotelId);
        }
        if (item.addonTicket()) refreshAddonKitchenSummary(hotelId, ticketId, changedAt);
        refreshOrderKitchenSummary(hotelId, item.orderId(), changedAt);
        if (!item.addonTicket() && effectiveTarget == KitchenStatus.SERVED && courses != null) {
            courses.completeIfServed(hotelId, item.orderId(), item.itemId(), userId, changedAt);
        }
        KitchenStatus orderSummary = readOrderKitchenSummary(hotelId, item.orderId());
        KitchenOrderTicketDto updatedTicket = item.addonTicket()
                ? addonTickets(hotelId, ticketId, null, false).stream().findFirst()
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                                "Kitchen ticket not found"))
                : orderTickets(hotelId, item.orderId(), null, false).stream().findFirst()
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                                "Kitchen order not found"));
        String ticketType = item.addonTicket() ? "KitchenAddonTicketItem" : "OrderItem";
        audit.record(hotelId, userId, "KITCHEN_ITEM_STATUS_CHANGED", ticketType, item.itemId(),
                current.name(), effectiveTarget.name());
        enqueueKitchenEvent(hotelId, item.orderId(), "KITCHEN_STATUS_CHANGED", Map.of(
                "orderId", ticketId,
                "ticketId", ticketId,
                "parentOrderId", item.orderId(),
                "itemId", item.itemId(),
                "orderNumber", item.orderNumber(),
                "previousKitchenStatus", current.name(),
                "itemKitchenStatus", effectiveTarget.name(),
                "kitchenStatus", updatedTicket.kitchenStatus().name(),
                "orderKitchenStatus", orderSummary.name(),
                "kitchenUpdatedAt", changedAt.toString()));
        if ("QR_CUSTOMER".equals(item.orderSource()) || item.chairId() != null) {
            enqueueKitchenEvent(hotelId, item.orderId(), "CUSTOMER_ORDER_STATUS_CHANGED", Map.of(
                    "orderId", item.orderId(),
                    "orderNumber", item.orderNumber(),
                    "status", orderSummary.name(),
                    "kitchenStatus", orderSummary.name(),
                    "orderKitchenStatus", orderSummary.name(),
                    "itemId", item.itemId(),
                    "itemKitchenStatus", effectiveTarget.name(),
                    "updatedAt", changedAt.toString()));
        }

        return updatedTicket;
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
        assertCookStationForOrder(hotelId, userId, callerRole, ticket.orderId());
        KitchenStatus effectiveTarget = resolveTargetStatus(ticket.orderType(), targetStatus);

        Instant changedAt = Instant.now();
        if (inventory != null && effectiveTarget == KitchenStatus.PREPARING) {
            inventory.consumeAddonTicket(hotelId, ticket.orderId(), ticket.id(), userId);
        }
        jdbc.update("""
                UPDATE kitchen_addon_ticket
                   SET kitchen_status = ?, kitchen_updated_at = ?
                 WHERE id = ? AND hotel_id = ?
                """, effectiveTarget.name(), Timestamp.from(changedAt), ticket.id(), hotelId);
        jdbc.update("""
                UPDATE kitchen_addon_ticket_item
                   SET kitchen_status = ?, kitchen_updated_at = ?
                 WHERE ticket_id = ? AND hotel_id = ? AND kitchen_status = ?
                """, effectiveTarget.name(), Timestamp.from(changedAt), ticket.id(), hotelId, current.name());
        refreshAddonKitchenSummary(hotelId, ticket.id(), changedAt);
        refreshOrderKitchenSummary(hotelId, ticket.orderId(), changedAt);
        KitchenStatus orderSummary = readOrderKitchenSummary(hotelId, ticket.orderId());
        audit.record(hotelId, userId, "KITCHEN_STATUS_CHANGED", "KitchenTicket", ticket.id(),
                current.name(), effectiveTarget.name());
        enqueueKitchenEvent(hotelId, ticket.id(), "KITCHEN_STATUS_CHANGED", Map.of(
                "orderId", ticket.id(),
                "ticketId", ticket.id(),
                "parentOrderId", ticket.orderId(),
                "orderNumber", ticket.orderNumber(),
                "previousKitchenStatus", current.name(),
                "kitchenStatus", effectiveTarget.name(),
                "orderKitchenStatus", orderSummary.name(),
                "kitchenUpdatedAt", changedAt.toString()));
        if ("QR_CUSTOMER".equals(ticket.orderSource()) || ticket.chairId() != null) {
            enqueueKitchenEvent(hotelId, ticket.orderId(), "CUSTOMER_ORDER_STATUS_CHANGED", Map.of(
                    "orderId", ticket.orderId(),
                    "orderNumber", ticket.orderNumber(),
                    "status", orderSummary.name(),
                    "kitchenStatus", orderSummary.name(),
                    "updatedAt", changedAt.toString()));
        }

        return addonTickets(hotelId, ticket.id(), null, false).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Kitchen ticket not found"));
    }

    private static boolean isWaiter(String role) {
        if (role == null) return false;
        String normalized = role.trim().toUpperCase(java.util.Locale.ROOT);
        return "WAITER".equals(normalized) || "ROLE_WAITER".equals(normalized);
    }

    private void assertWaiterAssigned(String hotelId, String userId, String callerRole, String orderId) {
        if (!isWaiter(callerRole)) return;
        List<String> assignments = jdbc.query("""
                SELECT chair.assigned_waiter_id
                  FROM pos_order o
                  JOIN dining_chair chair ON chair.hotel_id = o.hotel_id AND chair.id = o.chair_id
                 WHERE o.hotel_id = ? AND o.id = ? AND chair.active = TRUE
                 FOR SHARE OF chair
                """, (rs, rowNum) -> rs.getString("assigned_waiter_id"), hotelId, orderId);
        if (assignments.isEmpty() || !userId.equals(assignments.getFirst())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Order chair is not assigned to this waiter");
        }
    }

    private static boolean isCook(String role) {
        if (role == null) return false;
        String normalized = role.trim().toUpperCase(java.util.Locale.ROOT);
        return "COOK".equals(normalized) || "ROLE_COOK".equals(normalized);
    }

    private String resolveCookStation(String hotelId, String userId, String callerRole, String fallbackStation) {
        if (!isCook(callerRole)) return "ALL";
        String fallback = (fallbackStation == null || fallbackStation.isBlank())
                ? "ALL"
                : fallbackStation.trim().toUpperCase(java.util.Locale.ROOT);
        if (userId == null || userId.isBlank()) return fallback;
        List<String> stations = jdbc.queryForList("""
                SELECT kitchen_station FROM staff_user
                 WHERE hotel_id = ? AND id = ?
                """, String.class, hotelId, userId);
        if (stations.isEmpty() || stations.getFirst() == null || stations.getFirst().isBlank()) {
            return fallback;
        }
        return stations.getFirst().trim().toUpperCase(java.util.Locale.ROOT);
    }

    private void assertCookStationForItem(String hotelId, String userId, String callerRole,
            String itemId, boolean addonTicket) {
        String assignedStation = resolveCookStation(hotelId, userId, callerRole, "ALL");
        if (!isCook(callerRole) || "ALL".equals(assignedStation)) return;
        List<String> itemStations = addonTicket
                ? jdbc.queryForList("""
                        SELECT COALESCE(menu.kitchen_station, 'ALL')
                          FROM kitchen_addon_ticket_item item
                          LEFT JOIN menu_item menu
                            ON menu.hotel_id = item.hotel_id AND menu.id = item.menu_item_id
                         WHERE item.hotel_id = ? AND item.id = ?
                        """, String.class, hotelId, itemId)
                : jdbc.queryForList("""
                        SELECT COALESCE(menu.kitchen_station, 'ALL')
                          FROM order_item item
                          LEFT JOIN menu_item menu
                            ON menu.hotel_id = item.hotel_id AND menu.id = item.menu_item_id
                         WHERE item.hotel_id = ? AND item.id = ?
                        """, String.class, hotelId, itemId);
        if (itemStations.isEmpty()) return;
        String itemStation = itemStations.getFirst() == null || itemStations.getFirst().isBlank()
                ? "ALL"
                : itemStations.getFirst().trim().toUpperCase(java.util.Locale.ROOT);
        if (!"ALL".equals(itemStation) && !assignedStation.equals(itemStation)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Cook is only authorized for kitchen station " + assignedStation);
        }
    }

    private void assertCookStationForOrder(String hotelId, String userId, String callerRole, String orderId) {
        String assignedStation = resolveCookStation(hotelId, userId, callerRole, "ALL");
        if (!isCook(callerRole) || "ALL".equals(assignedStation)) return;
        List<String> mismatchedStations = jdbc.queryForList("""
                SELECT DISTINCT UPPER(COALESCE(menu.kitchen_station, 'ALL'))
                  FROM order_item item
                  LEFT JOIN menu_item menu
                    ON menu.hotel_id = item.hotel_id AND menu.id = item.menu_item_id
                 WHERE item.hotel_id = ? AND item.order_id = ?
                   AND item.kitchen_status <> 'CANCELLED'
                   AND UPPER(COALESCE(menu.kitchen_station, 'ALL')) NOT IN ('ALL', ?)
                """, String.class, hotelId, orderId, assignedStation);
        if (!mismatchedStations.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Cook is only authorized for kitchen station " + assignedStation);
        }
    }

    private static KitchenStatus resolveTargetStatus(String orderType, KitchenStatus requestedTarget) {
        if (requestedTarget == KitchenStatus.READY && "TAKEAWAY".equalsIgnoreCase(orderType)) {
            return KitchenStatus.SERVED;
        }
        return requestedTarget;
    }

    private static void authorizeTransition(String callerRole, KitchenStatus current, KitchenStatus target) {
        if (callerRole == null || callerRole.isBlank()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "A caller role is required to update kitchen order status");
        }
        if (isWaiter(callerRole)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Waiters must advance items individually from READY to SERVED");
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

    private List<KitchenOrderTicketDto> orderTickets(String hotelId, String orderId, String station,
            boolean includeServed) {
        String filter = orderId == null
                ? includeServed
                        ? " AND o.kitchen_status <> 'CANCELLED'"
                        : " AND ((o.kitchen_status NOT IN ('SERVED', 'CANCELLED')"
                                + " AND EXISTS (SELECT 1 FROM order_item active_item"
                                + " WHERE active_item.hotel_id = o.hotel_id AND active_item.order_id = o.id"
                                + " AND active_item.kitchen_status NOT IN ('SERVED', 'CANCELLED')))"
                                + " OR (o.order_type IN ('TAKEAWAY', 'PARCEL')"
                                + " AND o.kitchen_status IN ('READY', 'SERVED')"
                                + " AND o.kitchen_updated_at >= CURRENT_TIMESTAMP - INTERVAL '3 minutes'))"
                : " AND o.id = ?";
        String stationFilter = station == null || "ALL".equals(station)
                ? ""
                : " AND (m.kitchen_station = ? OR m.kitchen_station = 'ALL')";
        String sql = TICKET_SELECT + filter + stationFilter + " ORDER BY o.created_at, o.id, i.id";
        return jdbc.query(sql, statement -> {
            statement.setString(1, hotelId);
            statement.setString(2, hotelId);
            int parameter = 3;
            if (orderId != null) statement.setString(parameter++, orderId);
            if (!stationFilter.isEmpty()) statement.setString(parameter, station);
        }, (org.springframework.jdbc.core.ResultSetExtractor<List<KitchenOrderTicketDto>>)
                rs -> collectTickets(rs, hotelId));
    }

    private List<KitchenOrderTicketDto> tickets(String hotelId, String station, boolean includeServed) {
        List<KitchenOrderTicketDto> combined = new ArrayList<>(orderTickets(hotelId, null, station, includeServed));
        combined.addAll(addonTickets(hotelId, null, station, includeServed));
        combined.sort(Comparator.comparing(KitchenOrderTicketDto::createdAt)
                .thenComparing(KitchenOrderTicketDto::id));
        return combined;
    }

    private List<KitchenOrderTicketDto> addonTickets(String hotelId, String ticketId, String station,
            boolean includeServed) {
        return addonTickets(hotelId, ticketId, station, includeServed, null);
    }

    private List<KitchenOrderTicketDto> addonTickets(String hotelId, String ticketId, String station,
            boolean includeServed, Long pageLimit) {
        String ticketFilter = ticketId == null
                ? includeServed
                        ? " AND ticket.kitchen_status <> 'CANCELLED'"
                        : " AND (EXISTS (SELECT 1 FROM kitchen_addon_ticket_item active_item"
                                + " WHERE active_item.hotel_id = ticket.hotel_id"
                                + " AND active_item.ticket_id = ticket.id"
                                + " AND active_item.kitchen_status NOT IN ('SERVED', 'CANCELLED'))"
                                + " OR (order_row.order_type IN ('TAKEAWAY', 'PARCEL')"
                                + " AND order_row.kitchen_status IN ('READY', 'SERVED')"
                                + " AND order_row.kitchen_updated_at >= CURRENT_TIMESTAMP - INTERVAL '3 minutes'))"
                : " AND ticket.id = ?";
        String stationFilter = station == null || "ALL".equals(station)
                ? ""
                : " AND (menu.kitchen_station = ? OR menu.kitchen_station = 'ALL')";
        String pageStationFilter = station == null || "ALL".equals(station)
                ? ""
                : " AND (page_menu.kitchen_station = ? OR page_menu.kitchen_station = 'ALL')";
        String pageCte = pageLimit == null ? "" : """
                WITH ticket_page AS (
                    SELECT ticket.id, ticket.created_at
                      FROM kitchen_addon_ticket ticket
                      JOIN pos_order order_row
                        ON order_row.hotel_id = ticket.hotel_id AND order_row.id = ticket.order_id
                      LEFT JOIN kitchen_addon_ticket_item ticket_item
                        ON ticket_item.hotel_id = ticket.hotel_id AND ticket_item.ticket_id = ticket.id
                      LEFT JOIN menu_item page_menu
                        ON page_menu.hotel_id = ticket_item.hotel_id AND page_menu.id = ticket_item.menu_item_id
                     WHERE ticket.hotel_id = ?
                       AND order_row.status <> 'CANCELLED'
                       AND (ticket_item.id IS NULL OR ticket_item.kitchen_status <> 'CANCELLED')
                """ + ticketFilter + pageStationFilter + """
                     GROUP BY ticket.id, ticket.created_at
                     ORDER BY ticket.created_at, ticket.id
                     LIMIT ?
                )
                """;
        String pagePredicate = pageLimit == null ? "" : " AND ticket.id IN (SELECT id FROM ticket_page)";
        String sql = pageCte + """
                SELECT ticket.id, ticket.order_id, ticket.round_number,
                       order_row.order_number,
                       CASE WHEN order_row.order_type IN ('TAKEAWAY', 'PARCEL')
                            THEN order_row.kitchen_status ELSE ticket.kitchen_status END,
                       ticket.created_at,
                       CASE WHEN order_row.order_type IN ('TAKEAWAY', 'PARCEL')
                            THEN order_row.kitchen_updated_at ELSE ticket.kitchen_updated_at END,
                       order_row.order_source, order_row.order_type,
                       order_row.customer_name, waiter.username AS waiter_name,
                       dining_table.table_code, dining_table.label AS table_label, dining_chair.chair_code,
                       'Additional items'::text AS notes, ticket_item.id AS item_id,
                       ticket_item.name_snapshot, ticket_item.quantity,
                       ticket_item.customer_note, ticket_item.addons::text AS addons,
                       menu.image_url AS image_url,
                       ticket_item.kitchen_status AS item_kitchen_status,
                       ticket_item.kitchen_updated_at AS item_kitchen_updated_at,
                       ticket.created_at AS kitchen_queued_at, 1 AS course_number,
                       'FIRED'::text AS course_state, NULL::timestamptz AS course_fired_at,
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
                  LEFT JOIN dining_chair
                    ON dining_chair.hotel_id = order_row.hotel_id AND dining_chair.id = order_row.chair_id
                  LEFT JOIN staff_user waiter
                    ON waiter.hotel_id = order_row.hotel_id AND waiter.id = order_row.created_by
                   AND order_row.order_source = 'WAITER'
                 WHERE ticket.hotel_id = ?
                   AND order_row.status <> 'CANCELLED'
                   AND (ticket_item.id IS NULL OR ticket_item.kitchen_status <> 'CANCELLED')
                """ + ticketFilter + stationFilter + pagePredicate
                + " ORDER BY ticket.created_at, ticket.id, ticket_item.id";
        return jdbc.query(sql, statement -> {
            int parameter = 1;
            if (pageLimit != null) {
                statement.setString(parameter++, hotelId);
                if (!pageStationFilter.isEmpty()) statement.setString(parameter++, station);
                statement.setLong(parameter++, pageLimit);
            }
            statement.setString(parameter++, hotelId);
            if (ticketId != null) statement.setString(parameter++, ticketId);
            if (!stationFilter.isEmpty()) statement.setString(parameter, station);
        }, (org.springframework.jdbc.core.ResultSetExtractor<List<KitchenOrderTicketDto>>)
                rs -> collectTickets(rs, hotelId));
    }

    private List<KitchenOrderTicketDto> pagedTickets(String hotelId, String station, boolean includeServed,
            int page, int size) {
        long startLong = (long) page * size;
        if (startLong >= Integer.MAX_VALUE) return List.of();
        long pageLimit = Math.min(Integer.MAX_VALUE, startLong + size);
        List<KitchenOrderTicketDto> pageCandidates = new ArrayList<>(
                pagedOrderTickets(hotelId, station, includeServed, pageLimit));
        pageCandidates.addAll(addonTickets(hotelId, null, station, includeServed, pageLimit));
        pageCandidates.sort(Comparator.comparing(KitchenOrderTicketDto::createdAt)
                .thenComparing(KitchenOrderTicketDto::id));
        if (startLong >= pageCandidates.size()) return List.of();
        int start = (int) startLong;
        int end = Math.min(start + size, pageCandidates.size());
        return List.copyOf(pageCandidates.subList(start, end));
    }

    private List<KitchenOrderTicketDto> pagedOrderTickets(String hotelId, String station,
            boolean includeServed, long pageLimit) {
        String pageFilter = includeServed
                ? " AND page_order.kitchen_status <> 'CANCELLED'"
                : " AND ((page_order.kitchen_status NOT IN ('SERVED', 'CANCELLED')"
                        + " AND EXISTS (SELECT 1 FROM order_item active_item"
                        + " WHERE active_item.hotel_id = page_order.hotel_id"
                        + " AND active_item.order_id = page_order.id"
                        + " AND active_item.kitchen_status NOT IN ('SERVED', 'CANCELLED')))"
                        + " OR (page_order.order_type IN ('TAKEAWAY', 'PARCEL')"
                        + " AND page_order.kitchen_status IN ('READY', 'SERVED')"
                        + " AND page_order.kitchen_updated_at >= CURRENT_TIMESTAMP - INTERVAL '3 minutes'))";
        String pageStationFilter = station == null || "ALL".equals(station)
                ? ""
                : " AND (page_menu.kitchen_station = ? OR page_menu.kitchen_station = 'ALL')";
        String stationFilter = station == null || "ALL".equals(station)
                ? ""
                : " AND (m.kitchen_station = ? OR m.kitchen_station = 'ALL')";
        String pageCte = """
                , ticket_page AS (
                    SELECT DISTINCT page_order.id, page_order.created_at
                      FROM pos_order page_order
                      LEFT JOIN order_item page_item
                        ON page_item.hotel_id = page_order.hotel_id AND page_item.order_id = page_order.id
                      LEFT JOIN order_course page_course
                        ON page_course.hotel_id = page_item.hotel_id
                       AND page_course.order_id = page_item.order_id
                       AND page_course.course_number = page_item.course_number
                      LEFT JOIN addon_items page_addons
                        ON page_addons.hotel_id = page_order.hotel_id
                       AND page_addons.order_id = page_order.id
                       AND page_addons.menu_item_id = page_item.menu_item_id
                      LEFT JOIN menu_item page_menu
                        ON page_menu.hotel_id = page_item.hotel_id AND page_menu.id = page_item.menu_item_id
                     WHERE page_order.hotel_id = ? AND page_order.status <> 'CANCELLED'
                       AND (page_item.id IS NULL OR (page_item.kitchen_status <> 'CANCELLED'
                            AND page_item.quantity > COALESCE(page_addons.quantity, 0)
                            AND COALESCE(page_course.state, 'FIRED') IN ('FIRED', 'COMPLETED')))
                """ + pageFilter + pageStationFilter + """
                     ORDER BY page_order.created_at, page_order.id
                     LIMIT ?
                )
                """;
        String ticketSelect = TICKET_SELECT.replace("SELECT o.id, o.id AS order_id, 1 AS round_number,",
                pageCte + "\nSELECT o.id, o.id AS order_id, 1 AS round_number,");
        String filter = includeServed
                ? " AND o.kitchen_status <> 'CANCELLED'"
                : " AND ((o.kitchen_status NOT IN ('SERVED', 'CANCELLED')"
                        + " AND EXISTS (SELECT 1 FROM order_item active_item"
                        + " WHERE active_item.hotel_id = o.hotel_id AND active_item.order_id = o.id"
                        + " AND active_item.kitchen_status NOT IN ('SERVED', 'CANCELLED')))"
                        + " OR (o.order_type IN ('TAKEAWAY', 'PARCEL')"
                        + " AND o.kitchen_status IN ('READY', 'SERVED')"
                        + " AND o.kitchen_updated_at >= CURRENT_TIMESTAMP - INTERVAL '3 minutes'))";
        String sql = ticketSelect + filter + stationFilter
                + " AND o.id IN (SELECT id FROM ticket_page) ORDER BY o.created_at, o.id, i.id";
        return jdbc.query(sql, statement -> {
            statement.setString(1, hotelId);
            statement.setString(2, hotelId);
            int parameter = 3;
            if (!pageStationFilter.isEmpty()) statement.setString(parameter++, station);
            statement.setLong(parameter++, pageLimit);
            statement.setString(parameter++, hotelId);
            if (!stationFilter.isEmpty()) statement.setString(parameter, station);
        }, (org.springframework.jdbc.core.ResultSetExtractor<List<KitchenOrderTicketDto>>)
                rs -> collectTickets(rs, hotelId));
    }

    private String normalizeStation(String hotelId, String requestedStation) {
        if (requestedStation == null || requestedStation.isBlank()) return null;
        if (stationService != null) {
            return stationService.requireValidStation(hotelId, requestedStation, true);
        }
        String station = requestedStation.trim().toUpperCase(java.util.Locale.ROOT);
        if (!List.of("ALL", "HOT_KITCHEN", "GRILL", "BEVERAGES", "DESSERTS").contains(station)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported kitchen station");
        }
        return station;
    }

    private List<KitchenOrderTicketDto> collectTickets(ResultSet rs, String hotelId) throws SQLException {
        // The query sorts by order ID and item ID, so every ticket's item rows are contiguous.
        // Build sequentially to avoid a hash lookup and map entry for every row in a large queue.
        List<KitchenOrderTicketDto> tickets = new ArrayList<>();
        Map<String, KitchenSlaPolicyService.Policy> policiesByStation = new HashMap<>();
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
                        rs.getString("order_source"), rs.getString("order_type"), rs.getString("table_code"),
                        rs.getString("table_label"), rs.getString("customer_name"), rs.getString("chair_code"),
                        rs.getString("waiter_name"));
            }
            String itemName = rs.getString("name_snapshot");
            if (itemName != null) {
                String itemStatus = rs.getString("item_kitchen_status");
                Timestamp itemUpdatedAt = rs.getTimestamp("item_kitchen_updated_at");
                Timestamp courseFiredAt = rs.getTimestamp("course_fired_at");
                Timestamp queuedAt = rs.getTimestamp("kitchen_queued_at");
                String station = rs.getString("kitchen_station");
                String policyStation = station == null || station.isBlank() ? "ALL" : station;
                KitchenSlaPolicyService.Policy policy = slaPolicies == null
                        ? KitchenSlaPolicyService.DEFAULT
                        : policiesByStation.computeIfAbsent(policyStation,
                                key -> slaPolicies.get(hotelId, key));
                Instant courseFiredInstant = courseFiredAt == null ? null : courseFiredAt.toInstant();
                Instant queuedInstant = queuedAt == null
                        ? (itemUpdatedAt == null ? currentTicket.kitchenUpdatedAt() : itemUpdatedAt.toInstant())
                        : queuedAt.toInstant();
                Instant slaStartedAt = "COURSE_FIRED".equals(policy.startEvent()) && courseFiredInstant != null
                        ? courseFiredInstant : queuedInstant;
                if (courseFiredInstant != null && courseFiredInstant.isAfter(slaStartedAt)) {
                    slaStartedAt = courseFiredInstant;
                }
                currentTicket.items().add(new KitchenOrderItemDto(rs.getString("item_id"), itemName,
                        rs.getInt("quantity"), rs.getString("customer_note"), readAddons(rs.getString("addons")),
                        itemStatus == null ? currentTicket.kitchenStatus()
                                : KitchenStatus.valueOf(itemStatus),
                        itemUpdatedAt == null ? currentTicket.kitchenUpdatedAt()
                                : itemUpdatedAt.toInstant(),
                        rs.getString("image_url"), rs.getInt("course_number"),
                        rs.getString("course_state") == null ? "FIRED" : rs.getString("course_state"),
                        courseFiredInstant, slaStartedAt, policy.warningSeconds(), policy.overdueSeconds(), policy.completionState()));
            }
        }
        if (currentTicket != null) tickets.add(currentTicket.toDto());
        return tickets;
    }

    private void enqueueKitchenEvent(String hotelId, String orderId, String eventType, Map<String, ?> payload) {
        try {
            Map<String, Object> eventPayload = new java.util.LinkedHashMap<>();
            if (payload != null) payload.forEach(eventPayload::put);
            if (!eventPayload.containsKey("chairCode")) {
                List<String> codes = jdbc.query("""
                        SELECT chair.chair_code
                          FROM pos_order order_row
                          JOIN dining_chair chair
                            ON chair.hotel_id = order_row.hotel_id AND chair.id = order_row.chair_id
                         WHERE order_row.hotel_id = ? AND order_row.id = ?
                        """, (rs, rowNum) -> rs.getString(1), hotelId, orderId);
                if (!codes.isEmpty()) eventPayload.put("chairCode", codes.getFirst());
            }
            jdbc.update("""
                    INSERT INTO outbox_events
                      (event_id, hotel_id, aggregate_type, aggregate_id, event_type, payload,
                       state, attempts, next_attempt_at, created_at, updated_at)
                    VALUES (?, ?, 'Order', ?, ?, ?::jsonb, 'PENDING', 0,
                            clock_timestamp(), clock_timestamp(), clock_timestamp())
                    """, UUID.randomUUID(), hotelId, orderId, eventType, objectMapper.writeValueAsString(eventPayload));
        } catch (JsonProcessingException exception) {
            throw new IllegalArgumentException("Kitchen event could not be serialized", exception);
        }
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp timestamp = rs.getTimestamp(column);
        return timestamp == null ? null : timestamp.toInstant();
    }

    private void refreshOrderKitchenSummary(String hotelId, String orderId, Instant changedAt) {
        jdbc.update("""
                UPDATE pos_order order_row
                   SET kitchen_status = COALESCE((
               SELECT CASE
                        WHEN COUNT(*) = 0 THEN 'CANCELLED'
                                    WHEN BOOL_AND(statuses.kitchen_status = 'SERVED') THEN 'SERVED'
                                    WHEN BOOL_OR(statuses.kitchen_status = 'QUEUED') THEN 'QUEUED'
                                    WHEN BOOL_OR(statuses.kitchen_status = 'PREPARING') THEN 'PREPARING'
                                    ELSE 'READY'
                                  END
                             FROM (
                                    SELECT item.kitchen_status
                                      FROM order_item item
                                       WHERE item.hotel_id = ? AND item.order_id = ?
                                         AND item.kitchen_status <> 'CANCELLED'
                                    UNION ALL
                                    SELECT item.kitchen_status
                                      FROM kitchen_addon_ticket_item item
                                      JOIN kitchen_addon_ticket ticket
                                        ON ticket.hotel_id = item.hotel_id AND ticket.id = item.ticket_id
                                       WHERE ticket.hotel_id = ? AND ticket.order_id = ?
                                         AND item.kitchen_status <> 'CANCELLED'
                                  ) statuses
                       ), order_row.kitchen_status),
                       kitchen_updated_at = ?
                 WHERE order_row.id = ? AND order_row.hotel_id = ?
                """, hotelId, orderId, hotelId, orderId, Timestamp.from(changedAt), orderId, hotelId);
    }

    private LockedOrder lockOrder(String hotelId, String orderId) {
        List<LockedOrder> orders = jdbc.query("""
                SELECT id, order_number, status, kitchen_status, order_source, order_type, chair_id
                  FROM pos_order
                 WHERE id = ? AND hotel_id = ?
                 FOR UPDATE
                """, (rs, rowNum) -> new LockedOrder(rs.getString("id"), rs.getString("order_number"),
                rs.getString("status"), rs.getString("kitchen_status"), rs.getString("order_source"),
                rs.getString("order_type"), rs.getString("chair_id")),
                orderId, hotelId);
        return orders.isEmpty() ? null : orders.getFirst();
    }

    private KitchenStatus readOrderKitchenSummary(String hotelId, String orderId) {
        String status = jdbc.queryForObject("""
                SELECT kitchen_status FROM pos_order WHERE hotel_id = ? AND id = ?
                """, String.class, hotelId, orderId);
        return parseKitchenStatus(status, "Order has an invalid kitchen state");
    }

    private KitchenStatus readOrderTicketKitchenStatus(String hotelId, String orderId, String fallbackStatus) {
        List<String> statuses = jdbc.queryForList("""
                SELECT item.kitchen_status FROM order_item item
                  JOIN order_course course ON course.hotel_id = item.hotel_id AND course.order_id = item.order_id
                       AND course.course_number = item.course_number
                 WHERE item.hotel_id = ? AND item.order_id = ? AND item.kitchen_status <> 'CANCELLED'
                   AND course.state = 'FIRED'
                """, String.class, hotelId, orderId);
        return aggregateStatusValues(statuses,
                parseKitchenStatus(fallbackStatus, "Order has an invalid kitchen state"));
    }

    private void refreshAddonKitchenSummary(String hotelId, String ticketId, Instant changedAt) {
        jdbc.update("""
                UPDATE kitchen_addon_ticket ticket
                   SET kitchen_status = COALESCE((
               SELECT CASE
                        WHEN COUNT(*) = 0 THEN 'CANCELLED'
                        WHEN BOOL_AND(item.kitchen_status IN ('SERVED', 'CANCELLED')) THEN
                             CASE WHEN BOOL_OR(item.kitchen_status = 'SERVED')
                                  THEN 'SERVED' ELSE 'CANCELLED' END
                                    WHEN BOOL_OR(item.kitchen_status = 'QUEUED') THEN 'QUEUED'
                                    WHEN BOOL_OR(item.kitchen_status = 'PREPARING') THEN 'PREPARING'
                                    ELSE 'READY'
                                  END
                             FROM kitchen_addon_ticket_item item
                            WHERE item.hotel_id = ? AND item.ticket_id = ?
                       ), ticket.kitchen_status),
                       kitchen_updated_at = ?
                 WHERE ticket.id = ? AND ticket.hotel_id = ?
                """, hotelId, ticketId, Timestamp.from(changedAt), ticketId, hotelId);
    }

    private static KitchenStatus aggregateStatusValues(List<String> statuses, KitchenStatus fallback) {
        if (statuses.isEmpty()) return fallback;
        List<KitchenStatus> parsed = statuses.stream().map(KitchenStatus::valueOf)
                .filter(status -> status != KitchenStatus.CANCELLED).toList();
        if (parsed.isEmpty()) return KitchenStatus.CANCELLED;
        if (parsed.stream().allMatch(status -> status == KitchenStatus.SERVED)) return KitchenStatus.SERVED;
        if (parsed.contains(KitchenStatus.QUEUED)) return KitchenStatus.QUEUED;
        if (parsed.contains(KitchenStatus.PREPARING)) return KitchenStatus.PREPARING;
        if (parsed.contains(KitchenStatus.READY)) return KitchenStatus.READY;
        return KitchenStatus.SERVED;
    }

    private static KitchenStatus parseKitchenStatus(String raw, String message) {
        try {
            return KitchenStatus.valueOf(raw);
        } catch (RuntimeException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, message);
        }
    }

    private static KitchenStatus aggregateTicketItems(List<KitchenOrderItemDto> items, KitchenStatus fallback) {
        if (items.isEmpty()) return fallback;
        List<String> statuses = items.stream().map(KitchenOrderItemDto::kitchenStatus)
                .filter(status -> status != null && status != KitchenStatus.CANCELLED).map(Enum::name).toList();
        return aggregateStatusValues(statuses, fallback);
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
            String orderSource, String orderType, String chairId) { }
    private record LockedAddonTicket(String id, String orderId, String orderNumber, String orderStatus,
            String kitchenStatus, String orderSource, String orderType, String chairId) { }
    private record LockedKitchenItem(String itemId, String ticketId, String orderId, String orderNumber,
            String orderStatus, String kitchenStatus, String orderSource, String orderType, String chairId,
            boolean addonTicket) { }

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
        private final String orderType;
        private final String tableCode;
        private final String tableLabel;
        private final String customerName;
        private final String chairCode;
        private final String waiterName;
        private final List<KitchenOrderItemDto> items = new ArrayList<>();

        private TicketBuilder(String ticketId, String orderId, int roundNumber, String orderNumber,
                KitchenStatus kitchenStatus, Instant createdAt, Instant kitchenUpdatedAt,
                String notes, String orderSource, String orderType, String tableCode,
                String tableLabel, String customerName, String chairCode, String waiterName) {
            this.ticketId = ticketId;
            this.orderId = orderId;
            this.roundNumber = roundNumber;
            this.orderNumber = orderNumber;
            this.kitchenStatus = kitchenStatus;
            this.createdAt = createdAt;
            this.kitchenUpdatedAt = kitchenUpdatedAt;
            this.notes = notes;
            this.orderSource = orderSource;
            this.orderType = orderType;
            this.tableCode = tableCode;
            this.tableLabel = tableLabel;
            this.customerName = customerName;
            this.chairCode = chairCode;
            this.waiterName = waiterName;
        }

        private List<KitchenOrderItemDto> items() { return items; }
        private KitchenStatus kitchenStatus() { return kitchenStatus; }
        private Instant kitchenUpdatedAt() { return kitchenUpdatedAt; }

        private KitchenOrderTicketDto toDto() {
            boolean parcelOrder = "TAKEAWAY".equalsIgnoreCase(orderType)
                    || "PARCEL".equalsIgnoreCase(orderType);
            KitchenStatus ticketStatus = parcelOrder
                    ? kitchenStatus : aggregateTicketItems(items, kitchenStatus);
            List<KitchenOrderItemDto> displayItems = parcelOrder
                    && ticketStatus != KitchenStatus.READY && ticketStatus != KitchenStatus.SERVED
                    ? items.stream().map(item -> item.kitchenStatus() == KitchenStatus.READY
                            ? new KitchenOrderItemDto(item.id(), item.name(), item.quantity(), item.notes(),
                                    item.addons(), KitchenStatus.PREPARING, item.kitchenUpdatedAt(), item.imageUrl(),
                                    item.courseNumber(), item.courseState(), item.courseFiredAt(), item.slaStartedAt(),
                                    item.slaWarningSeconds(), item.slaOverdueSeconds(), item.slaCompletionState())
                            : item).toList()
                    : List.copyOf(items);
            return new KitchenOrderTicketDto(ticketId, orderNumber, displayItems, notes,
                    ticketStatus,
                    createdAt, kitchenUpdatedAt, orderSource, tableCode, tableLabel, customerName,
                    orderId, roundNumber, chairCode, orderType, waiterName);
        }
    }

}
