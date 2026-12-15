package com.nelja.urqr.billing.order;

import com.nelja.urqr.billing.catalog.category.MenuCategoryRepository;
import com.nelja.urqr.billing.catalog.item.MenuItem;
import com.nelja.urqr.billing.catalog.item.MenuItemRepository;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import com.nelja.urqr.billing.payment.Payment;
import com.nelja.urqr.billing.payment.PaymentMethod;
import com.nelja.urqr.billing.payment.PaymentRepository;
import com.nelja.urqr.billing.receipt.Receipt;
import com.nelja.urqr.billing.receipt.ReceiptRepository;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PosOrderService {

    private final OrderRepository orders;
    private final OrderItemRepository lines;
    private final MenuItemRepository menu;
    private final MenuCategoryRepository categories;
    private final PaymentRepository payments;
    private final ReceiptRepository receipts;
    private final HotelRepository hotels;
    private final AuditService audit;
    private final OutboxWriter outbox;
    private final JdbcTemplate jdbc;
    private final BusinessIdGenerator ids;
    private final OrderCalculationEngine calculation = new OrderCalculationEngine();

    public PosOrderService(OrderRepository orders, OrderItemRepository lines, MenuItemRepository menu,
            MenuCategoryRepository categories, PaymentRepository payments, ReceiptRepository receipts,
            HotelRepository hotels, AuditService audit, OutboxWriter outbox, JdbcTemplate jdbc,
            BusinessIdGenerator ids) {
        this.orders = orders;
        this.lines = lines;
        this.menu = menu;
        this.categories = categories;
        this.payments = payments;
        this.receipts = receipts;
        this.hotels = hotels;
        this.audit = audit;
        this.outbox = outbox;
        this.jdbc = jdbc;
        this.ids = ids;
    }

    /** Order, lines, any initial payments, audit, and outbox row commit as one unit. */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView create(String hotelId, String userId, List<LineInput> inputs, List<PaymentInput> initialPayments) {
        return create(hotelId, userId, inputs, initialPayments, null, null);
    }

    /** POS orders may optionally be attached to an active dining table; their source remains POS. */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView create(String hotelId, String userId, List<LineInput> inputs, List<PaymentInput> initialPayments,
            String tableCode, String orderType) {
        return create(hotelId, userId, inputs, initialPayments, tableCode, orderType, null, null);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView create(String hotelId, String userId, List<LineInput> inputs, List<PaymentInput> initialPayments,
            String tableCode, String orderType, String chairCode, String callerRole) {
        validateLines(inputs);
        String normalizedTableCode = normalizeTableCode(tableCode);
        String normalizedChairCode = normalizeChairCode(chairCode);
        if (normalizedChairCode != null && normalizedTableCode != null) {
            throw bad("Provide chairCode instead of tableCode when creating a chair-level order");
        }
        String normalizedOrderType = normalizeOrderType(orderType);
        String tableId = resolveTableId(hotelId, normalizedTableCode);
        ChairContext chair = resolveChair(hotelId, normalizedChairCode);
        if ("WAITER".equalsIgnoreCase(roleName(callerRole))) {
            if (chair == null) throw forbidden("Waiters must create orders for an assigned chair");
            assertChairAssignment(hotelId, userId, chair.id());
        }
        if (chair != null) {
            tableId = chair.tableId();
            normalizedTableCode = chair.tableCode();
        }
        String orderId = ids.nextOrderId(hotelId);
        Order newOrder = new Order(orderId, hotelId, userId, "ORD-" + orderId);
        if (chair != null) newOrder.setDiningChair(chair.id(), chair.chairCode(), tableId, normalizedTableCode);
        else if (normalizedTableCode != null) newOrder.setDiningTable(tableId, normalizedTableCode);
        Order order = orders.save(newOrder);
        orders.flush();
        jdbc.update("UPDATE pos_order SET order_type = ? WHERE id = ? AND hotel_id = ?",
                normalizedOrderType, order.getId(), hotelId);
        CalculatedTotals totals = replaceLines(order, hotelId, inputs);
        applyInitialPayments(order, hotelId, userId, initialPayments);
        orders.save(order);
        audit.record(hotelId, userId, "ORDER_CREATED", "Order", order.getId().toString(), null,
                order.getGrandTotal().toPlainString());
        UUID eventId = outbox.enqueue(hotelId, "ORDER_CREATED", "Order", order.getId(),
                Map.of("orderId", order.getId(), "orderNumber", order.getOrderNumber(),
                        "grandTotal", order.getGrandTotal(), "currency", currencyFor(hotelId),
                        "itemCount", inputs.size(), "subtotal", totals.subtotal(),
                        "discountTotal", totals.discount(), "taxTotal", totals.tax()));
        Map<String, Object> kitchenPayload = new LinkedHashMap<>();
        kitchenPayload.put("orderId", order.getId());
        kitchenPayload.put("orderNumber", order.getOrderNumber());
        kitchenPayload.put("kitchenStatus", order.getKitchenStatus());
        kitchenPayload.put("createdAt", order.getCreatedAt().toString());
        kitchenPayload.put("orderSource", order.getOrderSource());
        kitchenPayload.put("tableCode", normalizedTableCode);
        kitchenPayload.put("chairCode", chair == null ? null : chair.chairCode());
        kitchenPayload.put("orderType", normalizedOrderType);
        outbox.enqueue(hotelId, "KITCHEN_ORDER_CREATED", "Order", order.getId(), kitchenPayload);
        if (order.getPaymentStatus() == PaymentStatus.PAID && initialPayments != null && !initialPayments.isEmpty()) {
            enqueueOrderPaid(hotelId, order);
        }
        return view(order, lines.findAllByHotelIdAndOrderIdOrderById(hotelId, order.getId()), eventId,
                hasCashTender(initialPayments), paymentMethodFromInputs(initialPayments));
    }

    @Transactional(readOnly = true)
    public OrderView get(String hotelId, String id) {
        Order order = order(hotelId, id);
        return view(order, lines.findAllByHotelIdAndOrderIdOrderById(hotelId, id), null, false,
                paymentSummary(hotelId, id).paymentMethod());
    }

    @Transactional(readOnly = true)
    public Page<OrderView> list(String hotelId, OrderStatus status, Instant from, Instant to, Pageable pageable) {
        Page<Order> page = orders.search(hotelId, status == null ? null : status.name(), from, to,
                nativePageable(pageable));
        return viewPage(hotelId, page);
    }

    @Transactional(readOnly = true)
    public Page<OrderView> listForWaiter(String hotelId, String waiterId, OrderStatus status,
            Instant from, Instant to, Pageable pageable) {
        Page<Order> page = orders.searchForWaiter(hotelId, waiterId, status == null ? null : status.name(),
                from, to, nativePageable(pageable));
        return viewPage(hotelId, page);
    }

    private Page<OrderView> viewPage(String hotelId, Page<Order> page) {
        List<String> orderIds = page.getContent().stream().map(Order::getId).toList();
        Map<String, List<OrderItem>> byOrder = new HashMap<>();
        if (!orderIds.isEmpty()) {
            for (OrderItem item : lines.findAllByHotelIdAndOrderIdInOrderById(hotelId, orderIds)) {
                byOrder.computeIfAbsent(item.getOrderId(), ignored -> new ArrayList<>()).add(item);
            }
        }
        Map<String, List<Payment>> paymentsByOrder = new HashMap<>();
        if (!orderIds.isEmpty()) {
            for (Payment payment : payments.findAllByHotelIdAndOrderIdInOrderByCreatedAtAscIdAsc(hotelId, orderIds)) {
                paymentsByOrder.computeIfAbsent(payment.getOrderId(), ignored -> new ArrayList<>()).add(payment);
            }
        }
        return page.map(order -> view(order, byOrder.getOrDefault(order.getId(), List.of()), null, false,
                paymentMethodFromPayments(paymentsByOrder.getOrDefault(order.getId(), List.of()))));
    }

    /** Native SQL uses database column names, so translate the public entity sort names safely. */
    private static Pageable nativePageable(Pageable pageable) {
        if (pageable.isUnpaged()) return pageable;

        List<Sort.Order> translated = new ArrayList<>();
        for (Sort.Order requested : pageable.getSort()) {
            String column = switch (requested.getProperty()) {
                case "id" -> "id";
                case "createdAt", "created_at" -> "created_at";
                case "updatedAt", "updated_at" -> "updated_at";
                case "orderNumber", "order_number" -> "order_number";
                case "grandTotal", "grand_total" -> "grand_total";
                case "status" -> "status";
                case "paymentStatus", "payment_status" -> "payment_status";
                default -> throw bad("Unsupported order sort field: " + requested.getProperty());
            };
            translated.add(new Sort.Order(requested.getDirection(), column));
        }
        if (translated.isEmpty()) translated.add(new Sort.Order(Sort.Direction.DESC, "created_at"));
        if (translated.stream().noneMatch(order -> order.getProperty().equals("id"))) {
            translated.add(new Sort.Order(Sort.Direction.DESC, "id"));
        }
        return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), Sort.by(translated));
    }

    @Transactional
    public OrderView update(String hotelId, String userId, String id, List<LineInput> inputs) {
        return update(hotelId, userId, id, inputs, null, null);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView update(String hotelId, String userId, String id, List<LineInput> inputs,
            String tableCode, String orderType) {
        validateLines(inputs);
        String normalizedTableCode = normalizeTableCode(tableCode);
        String normalizedOrderType = normalizeOrderType(orderType);
        String tableId = resolveTableId(hotelId, normalizedTableCode);
        Order order = orders.findForUpdate(id, hotelId).orElseThrow(() -> missing("Order not found"));
        assertNoActiveGroupedPayment(hotelId, id, true);
        editable(order);
        if (payments.sumAmount(hotelId, id).signum() > 0) {
            throw conflict("An order with payments cannot be edited");
        }
        List<OrderItem> existingLines = lines.findAllByHotelIdAndOrderIdOrderById(hotelId, id);
        if (existingLines.stream().anyMatch(line -> "CANCELLED".equals(line.getKitchenStatus()))) {
            throw conflict("An order with cancelled items cannot be edited");
        }
        Map<String, Integer> previousQuantities = quantityByOrderLines(existingLines);
        Map<String, Integer> requestedQuantities = quantityByInputs(inputs);
        Map<String, Integer> addedQuantities = positiveQuantityDeltas(requestedQuantities, previousQuantities);
        replaceLines(order, hotelId, inputs);
        if (normalizedTableCode != null) order.setDiningTable(tableId, normalizedTableCode);
        jdbc.update("""
                UPDATE pos_order
                   SET order_type = ?, table_id = COALESCE(?, table_id), updated_at = clock_timestamp()
                 WHERE id = ? AND hotel_id = ?
                """, normalizedOrderType, tableId, id, hotelId);
        audit.record(hotelId, userId, "ORDER_UPDATED", "Order", id.toString(), null,
                order.getGrandTotal().toPlainString());
        outbox.enqueue(hotelId, "ORDER_UPDATED", "Order", id,
                Map.of("orderId", id, "grandTotal", order.getGrandTotal()));
        if (!addedQuantities.isEmpty() && !"QUEUED".equals(order.getKitchenStatus())) {
            KitchenAddonTicket ticket = createKitchenAddonTicket(order, hotelId, addedQuantities);
            Map<String, Object> kitchenPayload = new LinkedHashMap<>();
            // Kitchen subscribers use orderId as the visible ticket ID. Keep the
            // parent order ID separately for waiter/table context.
            kitchenPayload.put("orderId", ticket.id());
            kitchenPayload.put("ticketId", ticket.id());
            kitchenPayload.put("parentOrderId", order.getId());
            kitchenPayload.put("orderNumber", order.getOrderNumber());
            kitchenPayload.put("kitchenStatus", "QUEUED");
            kitchenPayload.put("createdAt", ticket.createdAt().toString());
            kitchenPayload.put("roundNumber", ticket.roundNumber());
            kitchenPayload.put("orderSource", order.getOrderSource());
            outbox.enqueue(hotelId, "KITCHEN_ORDER_CREATED", "Order", order.getId(), kitchenPayload);
        }
        if ("QR_CUSTOMER".equals(order.getOrderSource())) {
            outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", id,
                    Map.of("orderId", id, "orderNumber", order.getOrderNumber(),
                            "status", order.getKitchenStatus(), "kitchenStatus", order.getKitchenStatus(),
                            "paymentStatus", order.getPaymentStatus().name(),
                            "updatedAt", order.getUpdatedAt().toString()));
        }
        return get(hotelId, id);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView cancel(String hotelId, String userId, String id, String reason, boolean refundConfirmed) {
        return cancelInternal(hotelId, userId, id, reason, refundConfirmed, false);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView cancelByWaiter(String hotelId, String userId, String id, String reason) {
        return cancelInternal(hotelId, userId, id, reason, false, true);
    }

    private OrderView cancelInternal(String hotelId, String userId, String id, String reason,
            boolean refundConfirmed, boolean waiterCancellation) {
        Order order = orders.findForUpdate(id, hotelId).orElseThrow(() -> missing("Order not found"));
        assertNoActiveGroupedPayment(hotelId, id, true);
        String kitchenStatus = jdbc.queryForObject(
                "SELECT kitchen_status FROM pos_order WHERE id = ? AND hotel_id = ? FOR UPDATE",
                String.class, id, hotelId);
        if (waiterCancellation) assertOrderAccess(hotelId, userId, "WAITER", id);
        List<OrderItem> lockedItems = lines.findAllForUpdate(hotelId, id);
        OrderStatus previousStatus = order.getStatus();
        if (waiterCancellation && order.getStatus() != OrderStatus.OPEN) {
            throw conflict("Waiters may only cancel open, unpaid orders");
        }
        if (waiterCancellation && (lockedItems.isEmpty() || lockedItems.stream()
                .filter(item -> !"CANCELLED".equals(item.getKitchenStatus()))
                .anyMatch(item -> !"QUEUED".equals(item.getKitchenStatus())))) {
            throw conflict("Waiters can cancel an order only while every active item is QUEUED");
        }
        if (!waiterCancellation && order.getStatus() != OrderStatus.OPEN
                && order.getStatus() != OrderStatus.COMPLETED) {
            throw conflict("Only open or completed orders can be cancelled");
        }
        if (reason == null || reason.isBlank()) {
            throw bad("Cancellation reason is required");
        }

        List<Payment> orderPayments = payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(hotelId, id);
        BigDecimal recordedTotal = orderPayments.stream()
                .map(Payment::getAmount)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal persistedTotal = payments.sumAmount(hotelId, id);
        if (recordedTotal.compareTo(persistedTotal) != 0) {
            throw conflict("Payment rows do not match the recorded order payment total");
        }
        boolean alreadyGatewayRefunded = orderPayments.stream()
                .allMatch(payment -> payment.getRefundStatus() == RefundStatus.REFUNDED);
        if (orderPayments.stream().anyMatch(payment -> payment.getRefundStatus() != RefundStatus.NONE)
                && !(alreadyGatewayRefunded && order.getStatus() == OrderStatus.COMPLETED
                && order.getRefundStatus() == RefundStatus.REFUNDED)) {
            throw conflict("An order with previously refunded payment rows cannot be cancelled again");
        }

        if (waiterCancellation) {
            if (order.getPaymentStatus() != PaymentStatus.UNPAID || !orderPayments.isEmpty()
                    || recordedTotal.signum() != 0) {
                throw conflict("Waiters may only cancel unpaid orders; a manager must handle payment refunds");
            }
            if (refundConfirmed) {
                throw bad("Waiter cancellation cannot confirm a refund");
            }
            order.cancel(reason);
        } else if (orderPayments.isEmpty()) {
            if (order.getStatus() != OrderStatus.OPEN || order.getPaymentStatus() != PaymentStatus.UNPAID) {
                throw conflict("Order payment state does not match its payment records");
            }
            if (refundConfirmed) {
                throw bad("Refund confirmation is not valid when no payment was recorded");
            }
            order.cancel(reason);
        } else if (alreadyGatewayRefunded) {
            Instant refundedAt = order.getRefundConfirmedAt() != null ? order.getRefundConfirmedAt() : Instant.now();
            order.cancel(reason, recordedTotal, userId, refundedAt);
        } else {
            boolean hasGatewayCapture = "QR_CUSTOMER".equals(order.getOrderSource())
                    && orderPayments.stream().anyMatch(payment -> payment.getMethod() != PaymentMethod.CASH
                            && payment.getReferenceNo() != null
                            && (payment.getReferenceNo().startsWith("pay_")
                            || payment.getReferenceNo().startsWith("dev_pay_")));
            if (hasGatewayCapture) {
                throw conflict("Online gateway-captured payments must be refunded through the payment gateway before cancelling the order");
            }
            boolean partialPayment = order.getStatus() == OrderStatus.OPEN
                    && order.getPaymentStatus() == PaymentStatus.PARTIAL
                    && recordedTotal.signum() > 0
                    && recordedTotal.compareTo(order.getGrandTotal()) < 0;
            boolean fullPayment = order.getStatus() == OrderStatus.COMPLETED
                    && order.getPaymentStatus() == PaymentStatus.PAID
                    && recordedTotal.compareTo(order.getGrandTotal()) == 0;
            if (!partialPayment && !fullPayment) {
                throw conflict("Order payment state does not match its payment records");
            }
            if (!refundConfirmed) {
                throw bad("Manager must confirm the manual refund before cancelling a paid order");
            }

            Instant refundedAt = Instant.now();
            orderPayments.forEach(payment -> payment.markRefunded(refundedAt));
            payments.saveAll(orderPayments);
            order.cancel(reason, recordedTotal, userId, refundedAt);
        }

        order.recordCancellation(userId, previousStatus.name());
        Instant itemCancelledAt = Instant.now();
        for (OrderItem item : lockedItems) {
            if ("CANCELLED".equals(item.getKitchenStatus())) continue;
            String previousItemStatus = item.getKitchenStatus();
            item.cancel(reason, userId, itemCancelledAt);
            audit.record(hotelId, userId, "ORDER_ITEM_CANCELLED", "OrderItem", item.getId(),
                    previousItemStatus, "CANCELLED: " + reason.trim());
        }
        lines.saveAll(lockedItems);
        orders.save(order);
        String afterStatus = order.getRefundStatus() == RefundStatus.REFUNDED
                ? "CANCELLED; REFUNDED " + order.getRefundedAmount().toPlainString() + ": " + reason.trim()
                : "CANCELLED: " + reason.trim();
        audit.record(hotelId, userId, "ORDER_CANCELLED", "Order", id.toString(), previousStatus.name(), afterStatus);
        outbox.enqueue(hotelId, "ORDER_STATUS_CHANGED", "Order", id,
                Map.of("orderId", id, "status", OrderStatus.CANCELLED.name(), "reason", reason.trim()));
        if ("QUEUED".equals(kitchenStatus) || "PREPARING".equals(kitchenStatus)
                || "READY".equals(kitchenStatus)) {
            outbox.enqueue(hotelId, "KITCHEN_ORDER_CANCELLED", "Order", id,
                    Map.of("orderId", id, "orderNumber", order.getOrderNumber(),
                            "kitchenStatus", kitchenStatus, "reason", reason.trim()));
        }
        if ("QR_CUSTOMER".equals(order.getOrderSource())) {
            outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", id,
                    Map.of("orderId", id, "orderNumber", order.getOrderNumber(),
                            "status", "CANCELLED", "kitchenStatus", "CANCELLED",
                            "updatedAt", order.getUpdatedAt().toString()));
        }
        return get(hotelId, id);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView cancelItem(String hotelId, String userId, String orderId, String itemId, String reason) {
        return cancelItem(hotelId, userId, "MANAGER", orderId, itemId, reason);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView cancelItem(String hotelId, String userId, String callerRole,
            String orderId, String itemId, String reason) {
        Order order = orders.findForUpdate(orderId, hotelId)
                .orElseThrow(() -> missing("Order not found"));
        assertNoActiveGroupedPayment(hotelId, orderId);
        boolean waiter = "WAITER".equalsIgnoreCase(roleName(callerRole));
        if (!waiter && !"MANAGER".equalsIgnoreCase(roleName(callerRole))) {
            throw forbidden("Only a waiter or manager can cancel an order item");
        }
        if (waiter) {
            assertOrderAccess(hotelId, userId, callerRole, orderId);
            if (order.getStatus() != OrderStatus.OPEN) throw conflict("Waiters can only cancel items on an open order");
        }
        if (reason == null || reason.isBlank()) throw bad("Cancellation reason is required");

        OrderItem item = lines.findForUpdate(itemId, hotelId, orderId)
                .orElseThrow(() -> missing("Order item not found"));
        if ("CANCELLED".equals(item.getKitchenStatus())) {
            throw conflict("Order item is already cancelled");
        }
        if (waiter && !"QUEUED".equals(item.getKitchenStatus())) {
            throw conflict("Waiters can cancel an item only while its kitchen status is QUEUED");
        }
        BigDecimal itemPaid = allocatedAmount(hotelId, itemId);
        if (itemPaid.signum() > 0) {
            throw conflict("A paid or partially paid order item cannot be cancelled");
        }
        if (hasUnallocatedPayments(hotelId, orderId)) {
            throw conflict("Payment records must be allocated to items before cancelling an item");
        }
        String previousItemStatus = item.getKitchenStatus();
        Boolean servedAddonExists = jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1
                      FROM kitchen_addon_ticket_item item
                      JOIN kitchen_addon_ticket ticket
                        ON ticket.hotel_id = item.hotel_id AND ticket.id = item.ticket_id
                     WHERE ticket.hotel_id = ? AND ticket.order_id = ?
                       AND item.menu_item_id = ? AND item.kitchen_status = 'SERVED'
                )
                """, Boolean.class, hotelId, orderId, item.getMenuItemId());
        if (waiter && Boolean.TRUE.equals(servedAddonExists)) {
            throw conflict("An order item with already served additional quantities cannot be cancelled");
        }

        Instant cancelledAt = Instant.now();
        item.cancel(reason, userId, cancelledAt);
        lines.save(item);
        jdbc.update("""
                UPDATE kitchen_addon_ticket_item item
                   SET kitchen_status = 'CANCELLED', cancel_reason = ?, cancelled_at = ?,
                       kitchen_updated_at = ?
                  FROM kitchen_addon_ticket ticket
                 WHERE ticket.hotel_id = item.hotel_id AND ticket.id = item.ticket_id
                   AND ticket.hotel_id = ? AND ticket.order_id = ?
                   AND item.menu_item_id = ? AND item.kitchen_status <> 'CANCELLED'
                """, reason.trim(), Timestamp.from(cancelledAt), Timestamp.from(cancelledAt),
                hotelId, orderId, item.getMenuItemId());
        refreshCancelledAddonTicketSummaries(hotelId, orderId, cancelledAt);

        List<OrderItem> orderItems = lines.findAllByHotelIdAndOrderIdOrderById(hotelId, orderId);
        BigDecimal subtotal = BigDecimal.ZERO.setScale(2);
        BigDecimal discounts = BigDecimal.ZERO.setScale(2);
        BigDecimal taxes = BigDecimal.ZERO.setScale(2);
        BigDecimal total = BigDecimal.ZERO.setScale(2);
        int activeItems = 0;
        for (OrderItem orderItem : orderItems) {
            if ("CANCELLED".equals(orderItem.getKitchenStatus())) continue;
            activeItems++;
            subtotal = subtotal.add(orderItem.getPriceSnapshot()
                    .multiply(BigDecimal.valueOf(orderItem.getQuantity())).setScale(2));
            discounts = discounts.add(orderItem.getDiscountAmount());
            taxes = taxes.add(orderItem.getTaxCgst()).add(orderItem.getTaxSgst()).add(orderItem.getTaxVat());
            total = total.add(orderItem.getLineTotal());
        }

        KitchenStatusSnapshot kitchen = refreshKitchenSummaryAfterItemCancellation(hotelId, orderId, cancelledAt);
        order.setKitchenStatus(kitchen.status());
        if (activeItems == 0) {
            order.setTotals(subtotal, discounts, taxes, total);
            order.cancel(reason);
            order.recordCancellation(userId, OrderStatus.OPEN.name());
            order.setKitchenStatus("CANCELLED");
        } else {
            order.setTotals(subtotal, discounts, taxes, total);
            reconcilePaymentState(hotelId, order, total);
        }
        orders.save(order);

        audit.record(hotelId, userId, "ORDER_ITEM_CANCELLED", "OrderItem", itemId,
                previousItemStatus, "CANCELLED: " + reason.trim());
        outbox.enqueue(hotelId, "ORDER_ITEM_CANCELLED", "Order", orderId,
                Map.of("orderId", orderId, "itemId", itemId, "itemName", item.getNameSnapshot(),
                        "itemKitchenStatus", "CANCELLED", "reason", reason.trim(),
                        "kitchenStatus", order.getKitchenStatus(), "updatedAt", cancelledAt.toString()));
        outbox.enqueue(hotelId, "KITCHEN_STATUS_CHANGED", "Order", orderId,
                Map.of("orderId", orderId, "ticketId", orderId, "parentOrderId", orderId,
                        "itemId", itemId, "orderNumber", order.getOrderNumber(),
                        "previousKitchenStatus", previousItemStatus, "itemKitchenStatus", "CANCELLED",
                        "kitchenStatus", order.getKitchenStatus(), "orderKitchenStatus", order.getKitchenStatus(),
                        "kitchenUpdatedAt", cancelledAt.toString()));
        outbox.enqueue(hotelId, "ORDER_UPDATED", "Order", orderId,
                Map.of("orderId", orderId, "grandTotal", order.getGrandTotal(),
                        "subtotal", order.getSubtotal(), "taxTotal", order.getTaxTotal(),
                        "discountTotal", order.getDiscountTotal(), "updatedAt", order.getUpdatedAt().toString()));
        if (order.getStatus() == OrderStatus.CANCELLED) {
            audit.record(hotelId, userId, "ORDER_CANCELLED", "Order", orderId,
                    OrderStatus.OPEN.name(), "CANCELLED: all order items cancelled");
            outbox.enqueue(hotelId, "ORDER_STATUS_CHANGED", "Order", orderId,
                    Map.of("orderId", orderId, "status", OrderStatus.CANCELLED.name(),
                            "reason", "All order items cancelled"));
        }
        if ("QR_CUSTOMER".equals(order.getOrderSource())) {
            outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", orderId,
                    Map.of("orderId", orderId, "orderNumber", order.getOrderNumber(),
                            "status", order.getStatus() == OrderStatus.CANCELLED
                                    ? "CANCELLED" : order.getKitchenStatus(),
                            "kitchenStatus", order.getKitchenStatus(),
                            "paymentStatus", order.getPaymentStatus().name(),
                            "updatedAt", order.getUpdatedAt().toString()));
        }
        return get(hotelId, orderId);
    }

    private void refreshCancelledAddonTicketSummaries(String hotelId, String orderId, Instant changedAt) {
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
                            WHERE item.hotel_id = ticket.hotel_id AND item.ticket_id = ticket.id
                       ), 'CANCELLED'),
                       kitchen_updated_at = ?
                 WHERE ticket.hotel_id = ? AND ticket.order_id = ?
                """, Timestamp.from(changedAt), hotelId, orderId);
    }

    private KitchenStatusSnapshot refreshKitchenSummaryAfterItemCancellation(
            String hotelId, String orderId, Instant changedAt) {
        String summary = jdbc.queryForObject("""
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
                        WHERE item.hotel_id = ? AND item.order_id = ? AND item.kitchen_status <> 'CANCELLED'
                       UNION ALL
                       SELECT item.kitchen_status
                         FROM kitchen_addon_ticket_item item
                         JOIN kitchen_addon_ticket ticket
                           ON ticket.hotel_id = item.hotel_id AND ticket.id = item.ticket_id
                        WHERE ticket.hotel_id = ? AND ticket.order_id = ?
                          AND item.kitchen_status <> 'CANCELLED'
                  ) statuses
                """, String.class, hotelId, orderId, hotelId, orderId);
        KitchenStatusSnapshot result = new KitchenStatusSnapshot(summary);
        jdbc.update("""
                UPDATE pos_order SET kitchen_status = ?, kitchen_updated_at = ?, updated_at = ?
                 WHERE hotel_id = ? AND id = ?
                """, summary, Timestamp.from(changedAt), Timestamp.from(changedAt), hotelId, orderId);
        return result;
    }

    @Transactional(readOnly = true)
    public OrderView bill(String hotelId, String id) { return get(hotelId, id); }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public PaymentView recordPayment(String hotelId, String userId, String orderId,
            PaymentMethod method, BigDecimal amount, String reference) {
        return recordPayment(hotelId, userId, "MANAGER", orderId, method, amount, reference);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public PaymentView recordPayment(String hotelId, String userId, String callerRole, String orderId,
            PaymentMethod method, BigDecimal amount, String reference) {
        Order order = orders.findForUpdate(orderId, hotelId).orElseThrow(() -> missing("Order not found"));
        assertNoActiveGroupedPayment(hotelId, orderId);
        assertOrderAccess(hotelId, userId, callerRole, orderId);
        if (order.getStatus() != OrderStatus.OPEN) throw conflict("Payments can only be recorded for open orders");
        money(amount, "Payment amount");
        BigDecimal paid = payments.sumAmount(hotelId, orderId);
        BigDecimal outstanding = order.getGrandTotal().subtract(paid);
        if (amount.compareTo(outstanding) > 0) {
            throw bad("Payment exceeds the outstanding order balance of " + outstanding.toPlainString());
        }
        String normalizedRef = normalizeAndCheckReference(hotelId, reference);
        Payment payment;
        try {
            payment = payments.save(new Payment(ids.nextPaymentId(hotelId, method), hotelId, orderId, method, amount, normalizedRef));
            payments.flush();
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw conflict("Payment reference number already recorded");
        }
        allocatePaymentAcrossItems(hotelId, orderId, payment.getId(), amount);
        BigDecimal total = paid.add(amount);
        if (total.compareTo(order.getGrandTotal()) == 0) {
            order.setPaymentStatus(PaymentStatus.PAID);
            order.complete();
            orders.save(order);
            saveReceipt(hotelId, order);
            enqueueOrderPaid(hotelId, order);
            if ("QR_CUSTOMER".equals(order.getOrderSource())) {
                outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", orderId,
                        Map.of("orderId", orderId, "orderNumber", order.getOrderNumber(),
                                "status", order.getKitchenStatus(), "kitchenStatus", order.getKitchenStatus(),
                                "paymentStatus", PaymentStatus.PAID.name(),
                                "updatedAt", order.getUpdatedAt().toString()));
            }
        } else {
            order.setPaymentStatus(PaymentStatus.PARTIAL);
        }
        orders.save(order);
        audit.record(hotelId, userId, "PAYMENT_RECORDED", "Payment", payment.getId().toString(), null,
                method + " " + amount.toPlainString());
        outbox.enqueue(hotelId, "PAYMENT_RECORDED", "Order", orderId,
                Map.of("orderId", orderId, "paymentId", payment.getId(), "amount", amount,
                        "method", method.name(), "paymentStatus", order.getPaymentStatus().name()));
        return new PaymentView(payment.getId(), orderId, payment.getMethod(), payment.getAmount(),
                payment.getReferenceNo(), payment.getCreatedAt(), order.getPaymentStatus(), method == PaymentMethod.CASH);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public PaymentView recordItemsPayment(String hotelId, String userId, String callerRole, String orderId,
            List<String> itemIds, PaymentMethod method, String reference) {
        Order order = orders.findForUpdate(orderId, hotelId).orElseThrow(() -> missing("Order not found"));
        assertNoActiveGroupedPayment(hotelId, orderId);
        assertOrderAccess(hotelId, userId, callerRole, orderId);
        if (order.getStatus() != OrderStatus.OPEN) throw conflict("Payments can only be recorded for open orders");
        if (itemIds == null || itemIds.isEmpty() || itemIds.size() > 100
                || itemIds.stream().anyMatch(java.util.Objects::isNull)
                || itemIds.stream().distinct().count() != itemIds.size()) {
            throw bad("Select between 1 and 100 distinct order items");
        }
        List<OrderItem> selected = new ArrayList<>();
        for (String itemId : itemIds.stream().sorted().toList()) {
            OrderItem item = lines.findForUpdate(itemId, hotelId, orderId)
                    .orElseThrow(() -> missing("Order item not found"));
            if ("CANCELLED".equals(item.getKitchenStatus())) {
                throw conflict("Cancelled order items cannot be paid");
            }
            selected.add(item);
        }
        if (hasUnallocatedPayments(hotelId, orderId)) {
            throw conflict("Payment records must be allocated to items before item-level payment");
        }
        BigDecimal amount = BigDecimal.ZERO.setScale(2);
        Map<String, BigDecimal> balances = new LinkedHashMap<>();
        for (OrderItem item : selected) {
            BigDecimal due = item.getLineTotal().subtract(allocatedAmount(hotelId, item.getId()));
            if (due.signum() <= 0) throw conflict("An order item in the selection is already fully paid");
            balances.put(item.getId(), due);
            amount = amount.add(due);
        }
        money(amount, "Payment amount");
        String normalizedRef = normalizeAndCheckReference(hotelId, reference);
        Payment payment;
        try {
            payment = payments.save(new Payment(ids.nextPaymentId(hotelId, method), hotelId,
                    orderId, method, amount, normalizedRef));
            payments.flush();
        } catch (org.springframework.dao.DataIntegrityViolationException exception) {
            throw conflict("Payment reference number already recorded");
        }
        balances.forEach((itemId, due) -> insertAllocation(hotelId, payment.getId(), itemId, due));
        updatePaymentState(hotelId, order, payments.sumAmount(hotelId, orderId));
        orders.save(order);
        audit.record(hotelId, userId, "PAYMENT_RECORDED", "Payment", payment.getId(), null,
                method + " " + amount.toPlainString() + " for items " + String.join(",", itemIds));
        outbox.enqueue(hotelId, "PAYMENT_RECORDED", "Order", orderId,
                Map.of("orderId", orderId, "paymentId", payment.getId(), "amount", amount,
                        "method", method.name(), "paymentStatus", order.getPaymentStatus().name(),
                        "itemIds", itemIds));
        return new PaymentView(payment.getId(), orderId, payment.getMethod(), payment.getAmount(),
                payment.getReferenceNo(), payment.getCreatedAt(), order.getPaymentStatus(), method == PaymentMethod.CASH);
    }

    private void allocatePaymentAcrossItems(String hotelId, String orderId, String paymentId, BigDecimal amount) {
        BigDecimal left = amount;
        for (OrderItem item : lines.findAllByHotelIdAndOrderIdOrderById(hotelId, orderId)) {
            if ("CANCELLED".equals(item.getKitchenStatus())) continue;
            BigDecimal due = item.getLineTotal().subtract(allocatedAmount(hotelId, item.getId()));
            if (due.signum() <= 0) continue;
            BigDecimal applied = due.min(left);
            if (applied.signum() > 0) {
                insertAllocation(hotelId, paymentId, item.getId(), applied);
                left = left.subtract(applied);
            }
            if (left.signum() == 0) return;
        }
        if (left.signum() > 0) throw conflict("Payment exceeds the outstanding balance of active order items");
    }

    private void insertAllocation(String hotelId, String paymentId, String itemId, BigDecimal amount) {
        jdbc.update("""
                INSERT INTO payment_item_allocation (id, hotel_id, payment_id, order_item_id, amount)
                VALUES (?, ?, ?, ?, ?)
                """, UUID.randomUUID().toString(), hotelId, paymentId, itemId, amount.setScale(2));
    }

    private BigDecimal allocatedAmount(String hotelId, String itemId) {
        BigDecimal allocated = jdbc.queryForObject("""
                SELECT COALESCE(SUM(allocation.amount), 0)
                  FROM payment_item_allocation allocation
                  JOIN payment payment_row ON payment_row.hotel_id = allocation.hotel_id
                       AND payment_row.id = allocation.payment_id
                 WHERE allocation.hotel_id = ? AND allocation.order_item_id = ?
                   AND payment_row.refund_status = 'NONE'
                """, BigDecimal.class, hotelId, itemId);
        return allocated == null ? BigDecimal.ZERO.setScale(2) : allocated;
    }

    private boolean hasUnallocatedPayments(String hotelId, String orderId) {
        BigDecimal recorded = payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(hotelId, orderId).stream()
                .filter(payment -> payment.getRefundStatus() == RefundStatus.NONE)
                .map(Payment::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal allocated = jdbc.queryForObject("""
                SELECT COALESCE(SUM(allocation.amount), 0)
                  FROM payment_item_allocation allocation
                  JOIN payment payment_row ON payment_row.hotel_id = allocation.hotel_id
                       AND payment_row.id = allocation.payment_id
                 WHERE allocation.hotel_id = ? AND payment_row.order_id = ?
                   AND payment_row.refund_status = 'NONE'
                """, BigDecimal.class, hotelId, orderId);
        return recorded.compareTo(allocated == null ? BigDecimal.ZERO : allocated) > 0;
    }

    private void reconcilePaymentState(String hotelId, Order order, BigDecimal activeTotal) {
        BigDecimal paid = payments.sumAmount(hotelId, order.getId());
        updatePaymentState(hotelId, order, paid == null ? BigDecimal.ZERO : paid);
    }

    private void updatePaymentState(String hotelId, Order order, BigDecimal paid) {
        if (paid.compareTo(order.getGrandTotal()) >= 0) {
            order.setPaymentStatus(PaymentStatus.PAID);
            if (order.getStatus() == OrderStatus.OPEN) order.complete();
            saveReceipt(hotelId, order);
            enqueueOrderPaid(hotelId, order);
        } else if (paid.signum() > 0) {
            order.setPaymentStatus(PaymentStatus.PARTIAL);
        } else {
            order.setPaymentStatus(PaymentStatus.UNPAID);
        }
    }

    @Transactional(readOnly = true)
    public Receipt receiptForOrder(String hotelId, String orderId) {
        order(hotelId, orderId);
        return receipts.findByHotelIdAndOrderId(hotelId, orderId).orElseThrow(() -> missing("Receipt not found"));
    }

    @Transactional(readOnly = true)
    public Receipt receiptByNumber(String hotelId, String number) {
        return receipts.findByHotelIdAndReceiptNumber(hotelId, number)
                .orElseThrow(() -> missing("Receipt not found"));
    }

    private CalculatedTotals replaceLines(Order order, String hotelId, List<LineInput> inputs) {
        validateLines(inputs);
        Set<String> itemIds = new HashSet<>();
        for (LineInput input : inputs) {
            if (input.quantity() < 1 || input.quantity() > 999) throw bad("Quantity must be between 1 and 999");
            itemIds.add(input.menuItemId());
        }
        // Lock menu rows in a stable order so an availability change cannot race checkout.
        List<MenuItem> hotelItems = menu.findAllForOrderUpdate(hotelId, itemIds);
        if (hotelItems.size() != itemIds.size()) {
            throw bad("One or more menu items were not found for this hotel");
        }

        Map<String, MenuItem> items = new HashMap<>();
        for (MenuItem item : hotelItems) {
            if (item.isAvailable()) items.put(item.getId(), item);
        }
        if (items.size() != itemIds.size()) {
            throw bad("One or more menu items are unavailable; choose an available item or enable it first");
        }

        Set<String> categoryIds = items.values().stream().map(MenuItem::getCategoryId).collect(Collectors.toSet());
        // Category deactivation is serialized with checkout for the same reason as item availability.
        if (categories.findAllActiveForOrderUpdate(hotelId, categoryIds).size() != categoryIds.size()) {
            throw bad("One or more menu items belong to an inactive category");
        }

        Map<String, OrderItem> previousLinesByMenuId = new HashMap<>();
        for (OrderItem previous : lines.findAllByHotelIdAndOrderIdOrderById(hotelId, order.getId())) {
            previousLinesByMenuId.putIfAbsent(previous.getMenuItemId(), previous);
        }
        lines.deleteAllByHotelIdAndOrderId(hotelId, order.getId());
        BigDecimal subtotal = BigDecimal.ZERO.setScale(2);
        BigDecimal discounts = BigDecimal.ZERO.setScale(2);
        BigDecimal taxes = BigDecimal.ZERO.setScale(2);
        BigDecimal total = BigDecimal.ZERO.setScale(2);
        List<OrderItem> newLines = new ArrayList<>();
        for (LineInput input : inputs) {
            MenuItem item = items.get(input.menuItemId());
            OrderCalculationEngine.LineCalculation line = calculation.calculate(item, input.quantity());
            OrderItem orderItem = new OrderItem(ids.nextOrderItemId(order.getId()), hotelId, order.getId(), item.getId(),
                    item.getName(), item.getPrice(), input.quantity(), line.discount(), line.cgst(), line.sgst(),
                    line.vat(), line.total());
            OrderItem previous = previousLinesByMenuId.get(item.getId());
            if (previous != null) {
                orderItem.setKitchenProgress(previous.getKitchenStatus(), previous.getKitchenUpdatedAt());
            }
            newLines.add(orderItem);
            subtotal = subtotal.add(line.gross());
            discounts = discounts.add(line.discount());
            taxes = taxes.add(line.cgst()).add(line.sgst()).add(line.vat());
            total = total.add(line.total());
        }
        if (total.precision() > 12) throw bad("Order total exceeds supported amount");
        lines.saveAll(newLines);
        order.setTotals(subtotal, discounts, taxes, total);
        orders.save(order);
        if (total.signum() == 0) {
            order.setPaymentStatus(PaymentStatus.PAID);
            order.complete();
            saveReceipt(hotelId, order);
        }
        return new CalculatedTotals(subtotal, discounts, taxes, total);
    }

    private KitchenAddonTicket createKitchenAddonTicket(Order order, String hotelId,
            Map<String, Integer> addedQuantities) {
        Integer nextRound = jdbc.queryForObject("""
                SELECT COALESCE(MAX(round_number), 1) + 1
                  FROM kitchen_addon_ticket
                 WHERE hotel_id = ? AND order_id = ?
                """, Integer.class, hotelId, order.getId());
        int roundNumber = nextRound == null ? 2 : nextRound;
        String ticketId = UUID.randomUUID().toString();
        Instant createdAt = Instant.now();
        jdbc.update("""
                INSERT INTO kitchen_addon_ticket
                  (id, hotel_id, order_id, round_number, kitchen_status, created_at, kitchen_updated_at)
                VALUES (?, ?, ?, ?, 'QUEUED', ?, ?)
                """, ticketId, hotelId, order.getId(), roundNumber,
                java.sql.Timestamp.from(createdAt), java.sql.Timestamp.from(createdAt));

        Map<String, OrderItem> currentItemsByMenuId = new HashMap<>();
        for (OrderItem item : lines.findAllByHotelIdAndOrderIdOrderById(hotelId, order.getId())) {
            currentItemsByMenuId.putIfAbsent(item.getMenuItemId(), item);
        }
        for (Map.Entry<String, Integer> addition : addedQuantities.entrySet()) {
            OrderItem item = currentItemsByMenuId.get(addition.getKey());
            if (item == null) {
                throw new IllegalStateException("Added order item disappeared before kitchen ticket creation");
            }
            jdbc.update("""
                    INSERT INTO kitchen_addon_ticket_item
                  (id, hotel_id, ticket_id, menu_item_id, name_snapshot, quantity)
                VALUES (?, ?, ?, ?, ?, ?)
                    """, UUID.randomUUID().toString(), hotelId, ticketId, item.getMenuItemId(),
                    item.getNameSnapshot(), addition.getValue());
        }
        return new KitchenAddonTicket(ticketId, roundNumber, createdAt);
    }

    private static Map<String, Integer> quantityByOrderLines(List<OrderItem> items) {
        Map<String, Integer> quantities = new HashMap<>();
        for (OrderItem item : items) {
            quantities.merge(item.getMenuItemId(), item.getQuantity(), Integer::sum);
        }
        return quantities;
    }

    private static Map<String, Integer> quantityByInputs(List<LineInput> inputs) {
        Map<String, Integer> quantities = new HashMap<>();
        for (LineInput input : inputs) {
            quantities.merge(input.menuItemId(), input.quantity(), Integer::sum);
        }
        return quantities;
    }

    private static Map<String, Integer> positiveQuantityDeltas(Map<String, Integer> requested,
            Map<String, Integer> previous) {
        Map<String, Integer> deltas = new LinkedHashMap<>();
        for (Map.Entry<String, Integer> entry : requested.entrySet()) {
            int delta = entry.getValue() - previous.getOrDefault(entry.getKey(), 0);
            if (delta > 0) deltas.put(entry.getKey(), delta);
        }
        return deltas;
    }

    private void applyInitialPayments(Order order, String hotelId, String userId, List<PaymentInput> initialPayments) {
        if (initialPayments == null || initialPayments.isEmpty()) return;
        BigDecimal paid = BigDecimal.ZERO.setScale(2);
        for (PaymentInput input : initialPayments) {
            money(input.amount(), "Payment amount");
            paid = paid.add(input.amount());
            if (paid.compareTo(order.getGrandTotal()) > 0) throw bad("Payments exceed the order total");
            String normalizedRef = normalizeAndCheckReference(hotelId, input.reference());
            Payment saved;
            try {
                saved = payments.save(new Payment(ids.nextPaymentId(hotelId, input.method()), hotelId, order.getId(),
                        input.method(), input.amount(), normalizedRef));
                payments.flush();
            } catch (org.springframework.dao.DataIntegrityViolationException ex) {
                throw conflict("Payment reference number already recorded");
            }
            allocatePaymentAcrossItems(hotelId, order.getId(), saved.getId(), input.amount());
            audit.record(hotelId, userId, "PAYMENT_RECORDED", "Payment", saved.getId().toString(), null,
                    input.method() + " " + input.amount().toPlainString());
        }
        if (paid.signum() == 0) return;
        if (paid.compareTo(order.getGrandTotal()) == 0) {
            order.setPaymentStatus(PaymentStatus.PAID);
            order.complete();
            saveReceipt(hotelId, order);
        } else {
            order.setPaymentStatus(PaymentStatus.PARTIAL);
        }
    }

    private void saveReceipt(String hotelId, Order order) {
        if (receipts.findByHotelIdAndOrderId(hotelId, order.getId()).isPresent()) return;
        Hotel hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE").orElseThrow(() -> missing("Hotel not found"));
        List<Map<String, Object>> lineSnapshot = lines.findAllByHotelIdAndOrderIdOrderById(hotelId, order.getId())
                .stream().map(line -> Map.<String, Object>of(
                        "name", line.getNameSnapshot(), "price", line.getPriceSnapshot(),
                        "quantity", line.getQuantity(), "discount", line.getDiscountAmount(),
                        "cgst", line.getTaxCgst(), "sgst", line.getTaxSgst(), "vat", line.getTaxVat(),
                        "lineTotal", line.getLineTotal())).toList();
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("hotelName", hotel.getName());
        snapshot.put("currency", hotel.getCurrencyCode());
        snapshot.put("receiptDetails", hotel.getReceiptDetails());
        snapshot.put("orderNumber", order.getOrderNumber());
        snapshot.put("items", lineSnapshot);
        snapshot.put("subtotal", order.getSubtotal());
        snapshot.put("discountTotal", order.getDiscountTotal());
        snapshot.put("taxTotal", order.getTaxTotal());
        snapshot.put("grandTotal", order.getGrandTotal());
        PaymentSummary paymentSummary = paymentSummary(hotelId, order.getId());
        if (paymentSummary.paymentMethod() != null) {
            snapshot.put("paymentMethod", paymentSummary.paymentMethod());
            snapshot.put("paymentMethods", paymentSummary.paymentMethods());
        }
        snapshot.put("openCashDrawer", paymentSummary.openCashDrawer());
        snapshot.put("paidAt", Instant.now().toString());
        String receiptId = ids.nextReceiptId(hotelId);
        try {
            receipts.save(new Receipt(receiptId, hotelId, order.getId(), receiptId, snapshot));
        } catch (org.springframework.dao.DataIntegrityViolationException ignored) {
            // Concurrent completion already persisted the unique receipt for this order.
        }
    }

    private void enqueueOrderPaid(String hotelId, Order order) {
        PaymentSummary paymentSummary = paymentSummary(hotelId, order.getId());
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("orderId", order.getId());
        payload.put("orderNumber", order.getOrderNumber());
        payload.put("grandTotal", order.getGrandTotal());
        if (paymentSummary.paymentMethod() != null) {
            payload.put("paymentMethod", paymentSummary.paymentMethod());
            payload.put("paymentMethods", paymentSummary.paymentMethods());
        }
        payload.put("openCashDrawer", paymentSummary.openCashDrawer());
        outbox.enqueue(hotelId, "ORDER_PAID", "Order", order.getId(), payload);
    }

    private PaymentSummary paymentSummary(String hotelId, String orderId) {
        List<Payment> orderPayments = payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(hotelId, orderId);
        List<String> methods = orderPayments.stream().map(payment -> payment.getMethod().name()).distinct().toList();
        String method = summarizePaymentMethods(methods);
        boolean cash = orderPayments.stream().anyMatch(payment -> payment.getMethod() == PaymentMethod.CASH);
        return new PaymentSummary(method, methods, cash);
    }

    private static String paymentMethodFromPayments(List<Payment> orderPayments) {
        return summarizePaymentMethods(orderPayments.stream().map(payment -> payment.getMethod().name()).distinct().toList());
    }

    private static String paymentMethodFromInputs(List<PaymentInput> inputs) {
        if (inputs == null || inputs.isEmpty()) return null;
        return summarizePaymentMethods(inputs.stream().map(input -> input.method().name()).distinct().toList());
    }

    private static String summarizePaymentMethods(List<String> methods) {
        return methods.isEmpty() ? null : methods.size() == 1 ? methods.get(0) : "MIXED";
    }

    private static boolean hasCashTender(List<PaymentInput> input) {
        return input != null && input.stream().anyMatch(payment -> payment.method() == PaymentMethod.CASH);
    }

    private String currencyFor(String hotelId) {
        return hotels.findByIdAndStatus(hotelId, "ACTIVE").map(Hotel::getCurrencyCode)
                .orElseThrow(() -> missing("Hotel not found"));
    }

    private String resolveTableId(String hotelId, String tableCode) {
        if (tableCode == null) return null;
        List<String> tableIds = jdbc.query("""
                SELECT id FROM dining_table
                 WHERE hotel_id = ? AND table_code = ? AND active = TRUE
                """, (rs, rowNum) -> rs.getString("id"), hotelId, tableCode);
        if (tableIds.isEmpty()) throw bad("Dining table was not found or is inactive");
        return tableIds.getFirst();
    }

    private ChairContext resolveChair(String hotelId, String chairCode) {
        if (chairCode == null) return null;
        List<ChairContext> found = jdbc.query("""
                SELECT c.id, c.chair_code, c.dining_table_id AS table_id, t.table_code,
                       c.assigned_waiter_id
                  FROM dining_chair c
                  JOIN dining_table t ON t.hotel_id = c.hotel_id AND t.id = c.dining_table_id
                 WHERE c.hotel_id = ? AND c.chair_code = ? AND c.active = TRUE AND t.active = TRUE
                """, (rs, rowNum) -> new ChairContext(rs.getString("id"), rs.getString("chair_code"),
                rs.getString("table_id"), rs.getString("table_code"), rs.getString("assigned_waiter_id")),
                hotelId, chairCode);
        return found.stream().findFirst().orElseThrow(() -> bad("Chair was not found or is inactive"));
    }

    private void assertNoActiveGroupedPayment(String hotelId, String orderId) {
        assertNoActiveGroupedPayment(hotelId, orderId, false);
    }

    private void assertNoActiveGroupedPayment(String hotelId, String orderId, boolean releaseSingleIntent) {
        List<GroupPaymentReservation> reservations = jdbc.query("""
                SELECT o.active_customer_payment_id,
                       COALESCE(o.active_customer_payment_expires_at, payment_group.expires_at) AS expires_at,
                       payment_group.status
                  FROM pos_order o
                  LEFT JOIN customer_payment_group payment_group
                    ON payment_group.hotel_id = o.hotel_id
                   AND payment_group.id = o.active_customer_payment_id
                 WHERE o.hotel_id = ? AND o.id = ?
                """, (rs, rowNum) -> {
            Timestamp expiry = rs.getTimestamp("expires_at");
            return new GroupPaymentReservation(rs.getString("active_customer_payment_id"),
                    rs.getString("status"), expiry == null ? null : expiry.toInstant());
        }, hotelId, orderId);
        // Callers load the order first (404 if absent), so an empty result here
        // simply means there is no grouped-payment reservation to honour.
        if (reservations.isEmpty()) return;
        GroupPaymentReservation reservation = reservations.getFirst();
        if (reservation.groupId() == null) return;
        String status = reservation.status();
        boolean groupedPending = "PENDING".equals(status)
                || "PAYMENT_FAILED".equals(status)
                || "AWAITING_CASH".equals(status);
        boolean pending = (status == null && !releaseSingleIntent) || groupedPending;
        if (pending && reservation.expiresAt() != null && reservation.expiresAt().isAfter(Instant.now())) {
            throw conflict("Order is reserved by an active customer payment intent");
        }
        if (groupedPending) {
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET status = 'EXPIRED', updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                    """, hotelId, reservation.groupId());
        }
        jdbc.update("""
                UPDATE pos_order
                   SET active_customer_payment_id = NULL, active_customer_payment_expires_at = NULL
                 WHERE hotel_id = ? AND active_customer_payment_id = ?
                """, hotelId, reservation.groupId());
    }

    @Transactional
    public void assertOrderAccess(String hotelId, String userId, String callerRole, String orderId) {
        if (!"WAITER".equalsIgnoreCase(roleName(callerRole))) return;
        List<String> assignments = jdbc.query("""
                SELECT c.assigned_waiter_id
                  FROM pos_order o
                  JOIN dining_chair c ON c.hotel_id = o.hotel_id AND c.id = o.chair_id
                 WHERE o.hotel_id = ? AND o.id = ? AND c.active = TRUE
                 FOR SHARE OF c
                """, (rs, rowNum) -> rs.getString("assigned_waiter_id"), hotelId, orderId);
        if (assignments.isEmpty() || !userId.equals(assignments.getFirst())) {
            throw forbidden("Order is not on a chair assigned to this waiter");
        }
    }

    private void assertChairAssignment(String hotelId, String userId, String chairId) {
        List<String> assignments = jdbc.query("""
                SELECT assigned_waiter_id FROM dining_chair
                 WHERE hotel_id = ? AND id = ? AND active = TRUE
                 FOR SHARE
                """, (rs, rowNum) -> rs.getString("assigned_waiter_id"), hotelId, chairId);
        if (assignments.isEmpty() || !userId.equals(assignments.getFirst())) {
            throw forbidden("Chair is not assigned to this waiter");
        }
    }

    private static String roleName(String role) {
        if (role == null) return "";
        String normalized = role.toUpperCase(java.util.Locale.ROOT);
        return normalized.startsWith("ROLE_") ? normalized.substring(5) : normalized;
    }

    private static String normalizeTableCode(String tableCode) {
        if (tableCode == null) return null;
        String normalized = tableCode.trim();
        if (normalized.isEmpty() || normalized.length() > 32) {
            throw bad("Table code must contain between 1 and 32 characters");
        }
        return normalized;
    }

    private static String normalizeChairCode(String chairCode) {
        if (chairCode == null) return null;
        String normalized = chairCode.trim().toUpperCase(java.util.Locale.ROOT);
        if (!normalized.matches("[A-Z]{4}[1-9][0-9]{0,4}")) {
            throw bad("Chair code has an invalid format");
        }
        return normalized;
    }

    private static String normalizeOrderType(String orderType) {
        if (orderType == null) return "DINE_IN";
        String normalized = orderType.trim();
        if (normalized.isEmpty() || normalized.length() > 32) {
            throw bad("Order type must contain between 1 and 32 characters");
        }
        return normalized.toUpperCase(java.util.Locale.ROOT);
    }

    private Order order(String hotelId, String id) {
        return orders.findByIdAndHotelId(id, hotelId).orElseThrow(() -> missing("Order not found"));
    }

    private static void validateLines(List<LineInput> inputs) {
        if (inputs == null || inputs.isEmpty() || inputs.size() > 100) {
            throw bad("Order must contain between 1 and 100 item lines");
        }
    }

    private static void editable(Order order) {
        if (order.getStatus() != OrderStatus.OPEN || order.getPaymentStatus() != PaymentStatus.UNPAID) {
            throw conflict("Only unpaid open orders can be edited");
        }
    }

    private static void money(BigDecimal amount, String field) {
        if (amount == null || amount.signum() <= 0 || amount.scale() > 2 || amount.precision() > 12) {
            throw bad(field + " must be positive with at most two decimal places");
        }
    }

    private String normalizeAndCheckReference(String hotelId, String reference) {
        if (reference == null || reference.isBlank()) return null;
        String trimmed = reference.trim();
        if (payments.existsByHotelIdAndReferenceNo(hotelId, trimmed)) {
            throw conflict("Payment reference number already recorded");
        }
        return trimmed;
    }

    private OrderView view(Order order, List<OrderItem> items, UUID eventId, boolean openCashDrawer,
            String paymentMethod) {
        String tableCode = order.getTableCode();
        if (tableCode == null && order.getTableId() != null) {
            List<String> tableCodes = jdbc.query("""
                    SELECT table_code FROM dining_table
                     WHERE hotel_id = ? AND id = ?
                    """, (rs, rowNum) -> rs.getString("table_code"), order.getHotelId(), order.getTableId());
            if (!tableCodes.isEmpty()) tableCode = tableCodes.getFirst();
        }
        String chairCode = order.getChairCode();
        if (chairCode == null && order.getChairId() != null) {
            List<String> chairCodes = jdbc.query("""
                    SELECT chair_code FROM dining_chair WHERE hotel_id = ? AND id = ?
                    """, (rs, rowNum) -> rs.getString("chair_code"), order.getHotelId(), order.getChairId());
            if (!chairCodes.isEmpty()) chairCode = chairCodes.getFirst();
        }
        BigDecimal rawPaid = payments.sumAmount(order.getHotelId(), order.getId());
        BigDecimal paidAmount = rawPaid != null ? rawPaid : BigDecimal.ZERO.setScale(2);
        BigDecimal balanceDue = order.getGrandTotal().subtract(paidAmount).max(BigDecimal.ZERO.setScale(2));
        return new OrderView(order.getId(), order.getOrderNumber(), order.getStatus(), order.getPaymentStatus(),
                paymentMethod,
                order.getSubtotal(), order.getDiscountTotal(), order.getTaxTotal(), order.getGrandTotal(),
                order.getCreatedBy(), order.getCancelReason(), order.getCancelledAt(), order.getCreatedAt(),
                order.getUpdatedAt(), eventId,
                items.stream().map(item -> new LineView(item.getId(), item.getMenuItemId(), item.getNameSnapshot(),
                        item.getPriceSnapshot(), item.getQuantity(), item.getDiscountAmount(), item.getTaxCgst(),
                        item.getTaxSgst(), item.getTaxVat(), item.getLineTotal(), item.getKitchenStatus(),
                        item.getCancelReason(), item.getCancelledAt(), item.getCancelledBy(),
                        item.getCancelledFromStatus())).toList(), openCashDrawer,
                order.getRefundStatus(), order.getRefundedAmount(), order.getTableId(), tableCode,
                order.getOrderSource(), order.getKitchenStatus(), order.getCustomerName(), order.getCustomerPhone(),
                paidAmount, balanceDue, chairCode, order.getCancelledBy(), order.getCancelledFromStatus());
    }

    private static ResponseStatusException missing(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    private static ResponseStatusException forbidden(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }

    public record LineInput(String menuItemId, int quantity) { }
    private record KitchenAddonTicket(String id, int roundNumber, Instant createdAt) { }
    private record ChairContext(String id, String chairCode, String tableId, String tableCode,
            String assignedWaiterId) { }
    private record GroupPaymentReservation(String groupId, String status, Instant expiresAt) { }
    public record PaymentInput(PaymentMethod method, BigDecimal amount, String reference) { }
    public record LineView(String id, String menuItemId, String name, BigDecimal price, int quantity,
            BigDecimal discount, BigDecimal cgst, BigDecimal sgst, BigDecimal vat, BigDecimal lineTotal,
            String kitchenStatus, String cancelReason, Instant cancelledAt, String cancelledBy,
            String cancelledFromStatus) {
        public LineView(String id, String menuItemId, String name, BigDecimal price, int quantity,
                BigDecimal discount, BigDecimal cgst, BigDecimal sgst, BigDecimal vat, BigDecimal lineTotal,
                String kitchenStatus, String cancelReason, Instant cancelledAt) {
            this(id, menuItemId, name, price, quantity, discount, cgst, sgst, vat, lineTotal,
                    kitchenStatus, cancelReason, cancelledAt, null, null);
        }
        public LineView(String id, String menuItemId, String name, BigDecimal price, int quantity,
                BigDecimal discount, BigDecimal cgst, BigDecimal sgst, BigDecimal vat, BigDecimal lineTotal) {
            this(id, menuItemId, name, price, quantity, discount, cgst, sgst, vat, lineTotal,
                    "QUEUED", null, null, null, null);
        }
    }
    public record OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
            String paymentMethod,
            BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal, BigDecimal grandTotal,
            String createdBy, String cancelReason, Instant cancelledAt, Instant createdAt, Instant updatedAt, UUID eventId,
            List<LineView> items, boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount,
            String tableId, String tableCode, String orderSource, String kitchenStatus,
            String customerName, String customerPhone, BigDecimal paidAmount, BigDecimal balanceDue,
            String chairCode, String cancelledBy, String cancelledFromStatus) {
        public OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
                String paymentMethod, BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal,
                BigDecimal grandTotal, String createdBy, String cancelReason, Instant cancelledAt,
                Instant createdAt, Instant updatedAt, UUID eventId, List<LineView> items,
                boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount,
                String tableId, String tableCode, String orderSource, String kitchenStatus,
                String customerName, String customerPhone) {
            this(id, orderNumber, status, paymentStatus, paymentMethod, subtotal, discountTotal, taxTotal,
                    grandTotal, createdBy, cancelReason, cancelledAt, createdAt, updatedAt, eventId, items,
                    openCashDrawer, refundStatus, refundedAmount, tableId, tableCode, orderSource, kitchenStatus,
                    customerName, customerPhone, BigDecimal.ZERO.setScale(2), grandTotal, null, null, null);
        }
        public OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
                String paymentMethod, BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal,
                BigDecimal grandTotal, String createdBy, String cancelReason, Instant cancelledAt,
                Instant createdAt, Instant updatedAt, UUID eventId, List<LineView> items,
                boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount) {
            this(id, orderNumber, status, paymentStatus, paymentMethod, subtotal, discountTotal, taxTotal,
                    grandTotal, createdBy, cancelReason, cancelledAt, createdAt, updatedAt, eventId, items,
                    openCashDrawer, refundStatus, refundedAmount, null, null, "POS", "QUEUED", null, null,
                    BigDecimal.ZERO.setScale(2), grandTotal, null, null, null);
        }
    }
    public record PaymentView(String id, String orderId, PaymentMethod method, BigDecimal amount,
            String referenceNo, Instant createdAt, PaymentStatus paymentStatus, boolean openCashDrawer) { }
    private record CalculatedTotals(BigDecimal subtotal, BigDecimal discount, BigDecimal tax, BigDecimal total) { }
    private record KitchenStatusSnapshot(String status) { }
    private record PaymentSummary(String paymentMethod, List<String> paymentMethods, boolean openCashDrawer) { }
}
