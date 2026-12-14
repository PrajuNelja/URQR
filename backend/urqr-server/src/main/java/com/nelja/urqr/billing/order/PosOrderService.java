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
        validateLines(inputs);
        String normalizedTableCode = normalizeTableCode(tableCode);
        String normalizedOrderType = normalizeOrderType(orderType);
        String tableId = resolveTableId(hotelId, normalizedTableCode);
        String orderId = ids.nextOrderId(hotelId);
        Order newOrder = new Order(orderId, hotelId, userId, "ORD-" + orderId);
        if (normalizedTableCode != null) newOrder.setDiningTable(tableId, normalizedTableCode);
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
        editable(order);
        if (payments.sumAmount(hotelId, id).signum() > 0) {
            throw conflict("An order with payments cannot be edited");
        }
        Map<String, Integer> previousQuantities = quantityByOrderLines(
                lines.findAllByHotelIdAndOrderIdOrderById(hotelId, id));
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
        Order order = orders.findForUpdate(id, hotelId).orElseThrow(() -> missing("Order not found"));
        String kitchenStatus = jdbc.queryForObject(
                "SELECT kitchen_status FROM pos_order WHERE id = ? AND hotel_id = ? FOR UPDATE",
                String.class, id, hotelId);
        OrderStatus previousStatus = order.getStatus();
        if (order.getStatus() != OrderStatus.OPEN && order.getStatus() != OrderStatus.COMPLETED) {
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

        if (orderPayments.isEmpty()) {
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

        orders.save(order);
        String afterStatus = order.getRefundStatus() == RefundStatus.REFUNDED
                ? "CANCELLED; REFUNDED " + order.getRefundedAmount().toPlainString() + ": " + reason.trim()
                : "CANCELLED: " + reason.trim();
        audit.record(hotelId, userId, "ORDER_CANCELLED", "Order", id.toString(), previousStatus.name(), afterStatus);
        outbox.enqueue(hotelId, "ORDER_STATUS_CHANGED", "Order", id,
                Map.of("orderId", id, "status", OrderStatus.CANCELLED.name(), "reason", reason.trim()));
        if ("PREPARING".equals(kitchenStatus) || "READY".equals(kitchenStatus)) {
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

    @Transactional(readOnly = true)
    public OrderView bill(String hotelId, String id) { return get(hotelId, id); }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public PaymentView recordPayment(String hotelId, String userId, String orderId,
            PaymentMethod method, BigDecimal amount, String reference) {
        Order order = orders.findForUpdate(orderId, hotelId).orElseThrow(() -> missing("Order not found"));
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

    private static String normalizeTableCode(String tableCode) {
        if (tableCode == null) return null;
        String normalized = tableCode.trim();
        if (normalized.isEmpty() || normalized.length() > 32) {
            throw bad("Table code must contain between 1 and 32 characters");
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
                        item.getTaxSgst(), item.getTaxVat(), item.getLineTotal())).toList(), openCashDrawer,
                order.getRefundStatus(), order.getRefundedAmount(), order.getTableId(), tableCode,
                order.getOrderSource(), order.getKitchenStatus(), order.getCustomerName(), order.getCustomerPhone(),
                paidAmount, balanceDue);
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

    public record LineInput(String menuItemId, int quantity) { }
    private record KitchenAddonTicket(String id, int roundNumber, Instant createdAt) { }
    public record PaymentInput(PaymentMethod method, BigDecimal amount, String reference) { }
    public record LineView(String id, String menuItemId, String name, BigDecimal price, int quantity,
            BigDecimal discount, BigDecimal cgst, BigDecimal sgst, BigDecimal vat, BigDecimal lineTotal) { }
    public record OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
            String paymentMethod,
            BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal, BigDecimal grandTotal,
            String createdBy, String cancelReason, Instant cancelledAt, Instant createdAt, Instant updatedAt, UUID eventId,
            List<LineView> items, boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount,
            String tableId, String tableCode, String orderSource, String kitchenStatus,
            String customerName, String customerPhone, BigDecimal paidAmount, BigDecimal balanceDue) {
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
                    customerName, customerPhone, BigDecimal.ZERO.setScale(2), grandTotal);
        }
        public OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
                String paymentMethod, BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal,
                BigDecimal grandTotal, String createdBy, String cancelReason, Instant cancelledAt,
                Instant createdAt, Instant updatedAt, UUID eventId, List<LineView> items,
                boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount) {
            this(id, orderNumber, status, paymentStatus, paymentMethod, subtotal, discountTotal, taxTotal,
                    grandTotal, createdBy, cancelReason, cancelledAt, createdAt, updatedAt, eventId, items,
                    openCashDrawer, refundStatus, refundedAmount, null, null, "POS", "QUEUED", null, null,
                    BigDecimal.ZERO.setScale(2), grandTotal);
        }
    }
    public record PaymentView(String id, String orderId, PaymentMethod method, BigDecimal amount,
            String referenceNo, Instant createdAt, PaymentStatus paymentStatus, boolean openCashDrawer) { }
    private record CalculatedTotals(BigDecimal subtotal, BigDecimal discount, BigDecimal tax, BigDecimal total) { }
    private record PaymentSummary(String paymentMethod, List<String> paymentMethods, boolean openCashDrawer) { }
}
