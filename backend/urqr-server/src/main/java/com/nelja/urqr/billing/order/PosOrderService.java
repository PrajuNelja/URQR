package com.nelja.urqr.billing.order;

import com.nelja.urqr.common.access.LiveOrderEtaService;
import com.nelja.urqr.common.access.PromoSchedulePricingService;
import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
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
import com.nelja.urqr.common.payment.GatewayRefundPort;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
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
    private final WaiterChairAssignmentGuard waiterAssignments;
    private final GatewayRefundPort gatewayRefund;
    private final LiveOrderEtaService liveOrderEta;
    private final PromoSchedulePricingService promoPricing;
    private final OrderCalculationEngine calculation = new OrderCalculationEngine();
    private static final SecureRandom STAFF_LOCK_RANDOM = new SecureRandom();

    public PosOrderService(OrderRepository orders, OrderItemRepository lines, MenuItemRepository menu,
            MenuCategoryRepository categories, PaymentRepository payments, ReceiptRepository receipts,
            HotelRepository hotels, AuditService audit, OutboxWriter outbox, JdbcTemplate jdbc,
            BusinessIdGenerator ids) {
        this(orders, lines, menu, categories, payments, receipts, hotels, audit, outbox, jdbc, ids,
                new WaiterChairAssignmentGuard(jdbc), (GatewayRefundPort) null, null, null);
    }

    public PosOrderService(OrderRepository orders, OrderItemRepository lines, MenuItemRepository menu,
            MenuCategoryRepository categories, PaymentRepository payments, ReceiptRepository receipts,
            HotelRepository hotels, AuditService audit, OutboxWriter outbox, JdbcTemplate jdbc,
            BusinessIdGenerator ids, WaiterChairAssignmentGuard waiterAssignments) {
        this(orders, lines, menu, categories, payments, receipts, hotels, audit, outbox, jdbc, ids,
                waiterAssignments, (GatewayRefundPort) null, null, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public PosOrderService(OrderRepository orders, OrderItemRepository lines, MenuItemRepository menu,
            MenuCategoryRepository categories, PaymentRepository payments, ReceiptRepository receipts,
            HotelRepository hotels, AuditService audit, OutboxWriter outbox, JdbcTemplate jdbc,
            BusinessIdGenerator ids, WaiterChairAssignmentGuard waiterAssignments,
            org.springframework.beans.factory.ObjectProvider<GatewayRefundPort> gatewayRefundProvider,
            @org.springframework.beans.factory.annotation.Autowired(required = false) LiveOrderEtaService liveOrderEta,
            @org.springframework.beans.factory.annotation.Autowired(required = false) PromoSchedulePricingService promoPricing) {
        this(orders, lines, menu, categories, payments, receipts, hotels, audit, outbox, jdbc, ids,
                waiterAssignments, gatewayRefundProvider == null ? null : gatewayRefundProvider.getIfAvailable(),
                liveOrderEta, promoPricing);
    }

    public PosOrderService(OrderRepository orders, OrderItemRepository lines, MenuItemRepository menu,
            MenuCategoryRepository categories, PaymentRepository payments, ReceiptRepository receipts,
            HotelRepository hotels, AuditService audit, OutboxWriter outbox, JdbcTemplate jdbc,
            BusinessIdGenerator ids, WaiterChairAssignmentGuard waiterAssignments,
            GatewayRefundPort gatewayRefund) {
        this(orders, lines, menu, categories, payments, receipts, hotels, audit, outbox, jdbc, ids,
                waiterAssignments, gatewayRefund, null, null);
    }

    public PosOrderService(OrderRepository orders, OrderItemRepository lines, MenuItemRepository menu,
            MenuCategoryRepository categories, PaymentRepository payments, ReceiptRepository receipts,
            HotelRepository hotels, AuditService audit, OutboxWriter outbox, JdbcTemplate jdbc,
            BusinessIdGenerator ids, WaiterChairAssignmentGuard waiterAssignments,
            GatewayRefundPort gatewayRefund, LiveOrderEtaService liveOrderEta) {
        this(orders, lines, menu, categories, payments, receipts, hotels, audit, outbox, jdbc, ids,
                waiterAssignments, gatewayRefund, liveOrderEta, null);
    }

    public PosOrderService(OrderRepository orders, OrderItemRepository lines, MenuItemRepository menu,
            MenuCategoryRepository categories, PaymentRepository payments, ReceiptRepository receipts,
            HotelRepository hotels, AuditService audit, OutboxWriter outbox, JdbcTemplate jdbc,
            BusinessIdGenerator ids, WaiterChairAssignmentGuard waiterAssignments,
            GatewayRefundPort gatewayRefund, LiveOrderEtaService liveOrderEta,
            PromoSchedulePricingService promoPricing) {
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
        this.waiterAssignments = waiterAssignments;
        this.gatewayRefund = gatewayRefund;
        this.liveOrderEta = liveOrderEta;
        this.promoPricing = promoPricing;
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
        return create(hotelId, userId, inputs, initialPayments, tableCode, orderType, chairCode, callerRole, null);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView create(String hotelId, String userId, List<LineInput> inputs, List<PaymentInput> initialPayments,
            String tableCode, String orderType, String chairCode, String callerRole, String couponCode) {
        validateLines(inputs);
        String normalizedTableCode = normalizeTableCode(tableCode);
        String normalizedChairCode = normalizeChairCode(chairCode);
        if (normalizedChairCode != null && normalizedTableCode != null) {
            throw bad("Provide chairCode instead of tableCode when creating a chair-level order");
        }
        String normalizedOrderType = normalizeOrderType(orderType);
        if ("DINE_IN".equals(normalizedOrderType) && initialPayments != null && !initialPayments.isEmpty()) {
            throw bad("Dine-in orders are paid after all items are served");
        }
        String tableId = resolveTableId(hotelId, normalizedTableCode);
        ChairContext chair = resolveChair(hotelId, normalizedChairCode);
        if (chair != null && isChairAwaitingVacate(hotelId, chair.id())) {
            throw conflict("Chair is occupied, please move to another chair");
        }
        if ("WAITER".equalsIgnoreCase(roleName(callerRole))) {
            if (chair == null) throw forbidden("Waiters must create orders for an assigned chair");
            waiterAssignments.assertChairAssignedForUpdate(hotelId, userId, chair.chairCode());
        }
        String orderId = ids.nextOrderId(hotelId);
        Order newOrder = new Order(orderId, hotelId, userId, "ORD-" + orderId);
        if ("WAITER".equalsIgnoreCase(roleName(callerRole))) {
            newOrder.setOrderSource("WAITER");
        }
        if (chair != null) {
            newOrder.setDiningChair(chair.id(), chair.chairCode());
            // Preserve the guest's entered name across waiter-added rounds for the same active chair session.
            List<String> existingNames = jdbc.query("""
                    SELECT customer_name
                      FROM pos_order
                     WHERE hotel_id = ? AND chair_id = ?
                       AND status <> 'CANCELLED'
                       AND (status = 'OPEN' OR payment_status <> 'PAID')
                       AND customer_name IS NOT NULL
                       AND BTRIM(customer_name) <> ''
                     ORDER BY created_at DESC, id DESC
                     LIMIT 1
                    """, (rs, rowNum) -> rs.getString("customer_name"), hotelId, chair.id());
            if (!existingNames.isEmpty() && existingNames.getFirst() != null
                    && !existingNames.getFirst().isBlank()) {
                newOrder.setCustomerName(existingNames.getFirst().trim());
            }
        }
        else if (normalizedTableCode != null) newOrder.setDiningTable(tableId, normalizedTableCode);
        Order order = orders.save(newOrder);
        orders.flush();
        jdbc.update("UPDATE pos_order SET order_type = ? WHERE id = ? AND hotel_id = ?",
                normalizedOrderType, order.getId(), hotelId);
        CalculatedTotals totals = replaceLines(order, hotelId, inputs, couponCode);
        applyInitialPayments(order, hotelId, userId, initialPayments);
        orders.save(order);
        if (chair != null) {
            lockChairIfUnlocked(hotelId, chair.id());
        }
        audit.record(hotelId, userId, "ORDER_CREATED", "Order", order.getId().toString(), null,
                order.getGrandTotal().toPlainString());
        Map<String, Object> createdPayload = new LinkedHashMap<>();
        createdPayload.put("orderId", order.getId());
        createdPayload.put("orderNumber", order.getOrderNumber());
        createdPayload.put("grandTotal", order.getGrandTotal());
        createdPayload.put("currency", currencyFor(hotelId));
        createdPayload.put("itemCount", inputs.size());
        createdPayload.put("subtotal", totals.subtotal());
        createdPayload.put("discountTotal", totals.discount());
        createdPayload.put("taxTotal", totals.tax());
        if (chair != null) createdPayload.put("chairCode", chair.chairCode());
        UUID eventId = outbox.enqueue(hotelId, "ORDER_CREATED", "Order", order.getId(), createdPayload);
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
        if (chair != null) {
            List<String> existingChairOrderIds = jdbc.query("""
                    SELECT id FROM pos_order
                     WHERE hotel_id = ? AND chair_id = ? AND id <> ?
                       AND status <> 'CANCELLED' AND vacated_at IS NULL
                       AND order_source IN ('QR_CUSTOMER', 'WAITER', 'POS')
                    """, (rs, rowNum) -> rs.getString("id"), hotelId, chair.id(), order.getId());
            for (String existingOrderId : existingChairOrderIds) {
                outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", existingOrderId,
                        Map.of("orderId", existingOrderId,
                                "itemsUpdated", true,
                                "chairCode", chair.chairCode(),
                                "updatedAt", order.getCreatedAt().toString()));
            }
        }
        if (order.getPaymentStatus() == PaymentStatus.PAID && initialPayments != null && !initialPayments.isEmpty()) {
            enqueueOrderPaid(hotelId, order);
        }
        if (liveOrderEta != null) {
            liveOrderEta.onOrderCreated(hotelId, order.getId());
        }
        return view(order, lines.findAllByHotelIdAndOrderIdOrderById(hotelId, order.getId()), eventId,
                hasCashTender(initialPayments), paymentMethodFromInputs(initialPayments));
    }

    @Transactional(readOnly = true)
    public OrderView get(String hotelId, String id) {
        Order order = order(hotelId, id);
        FeedbackSnapshot feedback = loadFeedbackByOrderId(hotelId, List.of(id)).get(id);
        return view(order, lines.findAllByHotelIdAndOrderIdOrderById(hotelId, id), null, false,
                paymentSummary(hotelId, id).paymentMethod(), feedback);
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
        Map<String, FeedbackSnapshot> feedbackByOrder = loadFeedbackByOrderId(hotelId, orderIds);
        return page.map(order -> view(order, byOrder.getOrDefault(order.getId(), List.of()), null, false,
                paymentMethodFromPayments(paymentsByOrder.getOrDefault(order.getId(), List.of())),
                feedbackByOrder.get(order.getId())));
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
        return update(hotelId, userId, null, id, inputs, tableCode, orderType);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView update(String hotelId, String userId, String callerRole, String id,
            List<LineInput> inputs, String tableCode, String orderType) {
        return update(hotelId, userId, callerRole, id, inputs, tableCode, orderType, null);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView update(String hotelId, String userId, String callerRole, String id,
            List<LineInput> inputs, String tableCode, String orderType, String couponCode) {
        validateLines(inputs);
        String normalizedTableCode = normalizeTableCode(tableCode);
        String normalizedOrderType = normalizeOrderType(orderType);
        String tableId = resolveTableId(hotelId, normalizedTableCode);
        Order order = orders.findForUpdate(id, hotelId).orElseThrow(() -> missing("Order not found"));
        if ("WAITER".equalsIgnoreCase(roleName(callerRole))) {
            waiterAssignments.assertOrderAssignedForUpdate(hotelId, userId, id);
        }
        if (order.getChairId() != null && normalizedTableCode != null) {
            throw bad("Chair orders are independent of dining tables");
        }
        assertNoActiveGroupedPayment(hotelId, id, false);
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
        replaceLines(order, hotelId, inputs, couponCode);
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
        if (isCustomerAccessibleOrder(order)) {
            outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", id,
                    Map.of("orderId", id, "orderNumber", order.getOrderNumber(),
                            "status", order.getKitchenStatus(), "kitchenStatus", order.getKitchenStatus(),
                            "paymentStatus", order.getPaymentStatus().name(),
                            "itemsUpdated", true,
                            "updatedAt", order.getUpdatedAt().toString()));
        }
        if (liveOrderEta != null) {
            liveOrderEta.onOrderUpdated(hotelId, id);
        }
        return get(hotelId, id);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView cancel(String hotelId, String userId, String id, String reason, boolean refundConfirmed) {
        return cancel(hotelId, userId, id, reason, refundConfirmed, false);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView cancel(String hotelId, String userId, String id, String reason, boolean refundConfirmed, boolean noRefund) {
        return cancelInternal(hotelId, userId, id, reason, refundConfirmed, noRefund, false);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView cancelByWaiter(String hotelId, String userId, String id, String reason) {
        return cancelInternal(hotelId, userId, id, reason, false, false, true);
    }

    private OrderView cancelInternal(String hotelId, String userId, String id, String reason,
            boolean refundConfirmed, boolean noRefund, boolean waiterCancellation) {
        if (refundConfirmed && noRefund) {
            throw bad("Cannot both confirm refund and choose no refund");
        }
        Order order = orders.findForUpdate(id, hotelId).orElseThrow(() -> missing("Order not found"));
        if (order.getVacatedAt() != null) {
            throw conflict("Completed order cannot be cancelled after the chair has been vacated");
        }
        if (waiterCancellation) waiterAssignments.assertOrderAssignedForUpdate(hotelId, userId, id);
        assertNoActiveGroupedPayment(hotelId, id, true);
        String kitchenStatus = jdbc.queryForObject(
                "SELECT kitchen_status FROM pos_order WHERE id = ? AND hotel_id = ? FOR UPDATE",
                String.class, id, hotelId);
        List<OrderItem> lockedItems = lines.findAllForUpdate(hotelId, id);
        boolean allActiveItemsServed = !lockedItems.isEmpty()
                && lockedItems.stream()
                        .filter(item -> !"CANCELLED".equalsIgnoreCase(item.getKitchenStatus()))
                        .anyMatch(item -> "SERVED".equalsIgnoreCase(item.getKitchenStatus()))
                && lockedItems.stream()
                        .filter(item -> !"CANCELLED".equalsIgnoreCase(item.getKitchenStatus()))
                        .allMatch(item -> "SERVED".equalsIgnoreCase(item.getKitchenStatus()));
        if (!waiterCancellation
                && order.getPaymentStatus() == PaymentStatus.PAID
                && ("SERVED".equalsIgnoreCase(kitchenStatus) || allActiveItemsServed)) {
            throw conflict("Orders that have already been served and paid cannot be cancelled");
        }
        boolean isTakeawayOrder = order.getChairId() == null && order.getTableId() == null;
        boolean takeawayStartedPrep = isTakeawayOrder && (
                "PREPARING".equalsIgnoreCase(kitchenStatus)
                || "READY".equalsIgnoreCase(kitchenStatus)
                || "SERVED".equalsIgnoreCase(kitchenStatus)
                || lockedItems.stream()
                        .filter(item -> !"CANCELLED".equalsIgnoreCase(item.getKitchenStatus()))
                        .anyMatch(item -> "PREPARING".equalsIgnoreCase(item.getKitchenStatus())
                                || "READY".equalsIgnoreCase(item.getKitchenStatus())
                                || "SERVED".equalsIgnoreCase(item.getKitchenStatus())));
        if (takeawayStartedPrep) {
            throw conflict("Takeaway orders cannot be cancelled once kitchen preparation has started");
        }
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
            boolean zeroTotalPaid = order.getGrandTotal() != null
                    && order.getGrandTotal().signum() == 0
                    && order.getPaymentStatus() == PaymentStatus.PAID;
            if (!zeroTotalPaid && (order.getStatus() != OrderStatus.OPEN || order.getPaymentStatus() != PaymentStatus.UNPAID)) {
                throw conflict("Order payment state does not match its payment records");
            }
            if (refundConfirmed) {
                throw bad("Refund confirmation is not valid when no payment was recorded");
            }
            order.cancel(reason, BigDecimal.ZERO.setScale(2), null, Instant.now());
        } else if (alreadyGatewayRefunded) {
            Instant refundedAt = order.getRefundConfirmedAt() != null ? order.getRefundConfirmedAt() : Instant.now();
            order.cancel(reason, recordedTotal, userId, refundedAt);
        } else {
            boolean hasGatewayCapture = isCustomerAccessibleOrder(order)
                    && orderPayments.stream().anyMatch(payment -> payment.getMethod() != PaymentMethod.CASH
                            && payment.getReferenceNo() != null
                            && (payment.getReferenceNo().startsWith("pay_")
                            || payment.getReferenceNo().startsWith("dev_pay_")
                            || payment.getReferenceNo().startsWith("devpay_")));
            if (hasGatewayCapture && !noRefund && (!refundConfirmed || gatewayRefund == null)) {
                throw conflict("Online gateway-captured payments must be refunded through the payment gateway before cancelling the order");
            }
            BigDecimal writeOff = order.getWriteOffAmount() != null
                    ? order.getWriteOffAmount() : BigDecimal.ZERO.setScale(2);
            BigDecimal settledTotal = recordedTotal.add(writeOff);
            boolean partialPayment = order.getStatus() == OrderStatus.OPEN
                    && order.getPaymentStatus() == PaymentStatus.PARTIAL
                    && recordedTotal.signum() > 0
                    && settledTotal.compareTo(order.getGrandTotal()) < 0;
            boolean fullPayment = (order.getStatus() == OrderStatus.COMPLETED || order.getStatus() == OrderStatus.OPEN)
                    && order.getPaymentStatus() == PaymentStatus.PAID
                    && settledTotal.compareTo(order.getGrandTotal()) == 0;
            if (!partialPayment && !fullPayment) {
                throw conflict("Order payment state does not match its payment records");
            }
            if (refundConfirmed) {
                Instant refundedAt = Instant.now();
                if (hasGatewayCapture && gatewayRefund != null) {
                    refundCapturedGatewayPayments(hotelId, orderPayments, reason.trim(), refundedAt);
                }
                orderPayments.forEach(payment -> payment.markRefunded(refundedAt));
                payments.saveAll(orderPayments);
                order.cancel(reason, recordedTotal, userId, refundedAt);
            } else if (noRefund) {
                order.cancel(reason, BigDecimal.ZERO.setScale(2), null, Instant.now());
            } else {
                throw bad("Manager must confirm the manual refund before cancelling a paid order");
            }
        }

        orders.save(order);
        orders.flush();
        releaseSplitSharesOnOrderCancel(hotelId, id, order.getChairId());
        if (order.getChairId() != null) {
            Integer remainingActive = jdbc.queryForObject("""
                    SELECT COUNT(*) FROM pos_order
                     WHERE hotel_id = ? AND chair_id = ?
                       AND status <> 'CANCELLED' AND vacated_at IS NULL
                    """, Integer.class, hotelId, order.getChairId());
            if (remainingActive != null && remainingActive == 0) {
                jdbc.update("""
                        UPDATE dining_chair
                           SET active_session_token_hash = NULL,
                               session_locked_at = NULL,
                               updated_at = NOW()
                         WHERE hotel_id = ? AND id = ?
                        """, hotelId, order.getChairId());
            }
        }
        String afterStatus = order.getRefundStatus() == RefundStatus.REFUNDED
                ? "CANCELLED; REFUNDED " + order.getRefundedAmount().toPlainString() + ": " + reason.trim()
                : noRefund && !orderPayments.isEmpty()
                        ? "CANCELLED (NO REFUND): " + reason.trim()
                        : "CANCELLED: " + reason.trim();
        audit.record(hotelId, userId, "ORDER_CANCELLED", "Order", id.toString(), previousStatus.name(), afterStatus);
        java.util.Map<String, Object> statusPayload = new java.util.LinkedHashMap<>();
        statusPayload.put("orderId", id);
        statusPayload.put("orderNumber", order.getOrderNumber());
        statusPayload.put("status", OrderStatus.CANCELLED.name());
        statusPayload.put("reason", reason.trim());
        statusPayload.put("grandTotal", order.getGrandTotal());
        statusPayload.put("cancelledBy", "Manager");
        if (order.getChairId() != null) {
            statusPayload.put("chairId", order.getChairId());
        }
        String resolvedChairCode = order.getChairCode();
        if ((resolvedChairCode == null || resolvedChairCode.isBlank()) && order.getChairId() != null) {
            resolvedChairCode = jdbc.query(
                    "SELECT chair_code FROM dining_chair WHERE hotel_id = ? AND id = ?",
                    rs -> rs.next() ? rs.getString("chair_code") : null,
                    hotelId, order.getChairId());
        }
        if (resolvedChairCode != null && !resolvedChairCode.isBlank()) {
            statusPayload.put("chairCode", resolvedChairCode);
        }
        outbox.enqueue(hotelId, "ORDER_STATUS_CHANGED", "Order", id, statusPayload);
        if ("QUEUED".equals(kitchenStatus) || "PREPARING".equals(kitchenStatus)
                || "READY".equals(kitchenStatus)) {
            outbox.enqueue(hotelId, "KITCHEN_ORDER_CANCELLED", "Order", id,
                    Map.of("orderId", id, "orderNumber", order.getOrderNumber(),
                            "kitchenStatus", kitchenStatus, "reason", reason.trim()));
        }
        if (isCustomerAccessibleOrder(order)) {
            outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", id,
                    Map.of("orderId", id, "orderNumber", order.getOrderNumber(),
                            "status", "CANCELLED", "kitchenStatus", "CANCELLED",
                            "updatedAt", order.getUpdatedAt().toString()));
        }
        if (liveOrderEta != null) {
            liveOrderEta.onOrderCancelled(hotelId, id);
        }
        return get(hotelId, id);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public OrderView cancelItem(String hotelId, String userId, String callerRole, String orderId,
            String itemId, String reason) {
        Order order = orders.findForUpdate(orderId, hotelId)
                .orElseThrow(() -> missing("Order not found"));
        boolean waiterCancellation = callerRole != null
                && ("WAITER".equalsIgnoreCase(callerRole) || "ROLE_WAITER".equalsIgnoreCase(callerRole));
        if (waiterCancellation) {
            waiterAssignments.assertOrderAssignedForUpdate(hotelId, userId, orderId);
        }
        BigDecimal paidBeforeCancel = payments.sumAmount(hotelId, orderId);
        boolean unpaidOrder = order.getStatus() == OrderStatus.OPEN
                && order.getPaymentStatus() == PaymentStatus.UNPAID
                && paidBeforeCancel.signum() == 0;
        boolean partialManagerCancel = !waiterCancellation
                && order.getStatus() == OrderStatus.OPEN
                && order.getPaymentStatus() == PaymentStatus.PARTIAL;
        if (!unpaidOrder && !partialManagerCancel) {
            throw conflict("Order items can only be cancelled on open, unpaid orders");
        }
        if (reason == null || reason.isBlank()) throw bad("Cancellation reason is required");

        OrderItem item = lines.findForUpdate(itemId, hotelId, orderId)
                .orElseThrow(() -> missing("Order item not found"));
        if ("CANCELLED".equals(item.getKitchenStatus())) {
            throw conflict("Order item is already cancelled");
        }
        if ("SERVED".equals(item.getKitchenStatus())) {
            throw conflict("A served order item cannot be cancelled");
        }
        if (waiterCancellation && !"QUEUED".equals(item.getKitchenStatus())) {
            throw conflict("Waiters can cancel an item only while it is QUEUED");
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
        if (Boolean.TRUE.equals(servedAddonExists)) {
            throw conflict("An order item with already served additional quantities cannot be cancelled");
        }

        Instant cancelledAt = Instant.now();
        item.cancel(reason, cancelledAt);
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
        cancelSplitClaimsForOrderItem(hotelId, orderId, itemId, order.getChairId());
        if (activeItems == 0) {
            order.setTotals(subtotal, discounts, taxes, total);
            order.cancel(reason);
            order.setKitchenStatus("CANCELLED");
            if (paidBeforeCancel.signum() > 0 && order.getChairId() != null) {
                long overpaidPaise = paidBeforeCancel.movePointRight(2).longValueExact();
                refundOrCreditSplitOverpayment(hotelId, userId, order, overpaidPaise, reason.trim());
            }
            releaseSplitSharesOnOrderCancel(hotelId, orderId, order.getChairId());
        } else {
            order.setTotals(subtotal, discounts, taxes, total);
            if (partialManagerCancel) {
                reconcilePartialSplitAfterItemCancel(hotelId, userId, order, paidBeforeCancel, reason.trim());
            }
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
        if (isCustomerAccessibleOrder(order)) {
            outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", orderId,
                    Map.of("orderId", orderId, "orderNumber", order.getOrderNumber(),
                            "status", order.getStatus() == OrderStatus.CANCELLED
                                    ? "CANCELLED" : order.getKitchenStatus(),
                            "kitchenStatus", order.getKitchenStatus(),
                            "paymentStatus", order.getPaymentStatus().name(),
                            "itemsUpdated", true,
                            "updatedAt", order.getUpdatedAt().toString()));
        }
        if (liveOrderEta != null) {
            if (order.getStatus() == OrderStatus.CANCELLED) {
                liveOrderEta.onOrderCancelled(hotelId, orderId);
            } else {
                liveOrderEta.rebuildHotelStationQueue(hotelId);
            }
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
    public PaymentView recordPayment(String hotelId, String userId, String callerRole, String orderId,
            PaymentMethod method, BigDecimal amount, String reference) {
        Order order = orders.findForUpdate(orderId, hotelId).orElseThrow(() -> missing("Order not found"));
        if ("WAITER".equalsIgnoreCase(roleName(callerRole))) {
            waiterAssignments.assertOrderAssignedForUpdate(hotelId, userId, orderId);
        }
        if (callerRole != null && !callerRole.isBlank()) {
            assertNoActiveOnlineCustomerPayment(hotelId, orderId, order.getChairId());
        }
        if (order.getStatus() != OrderStatus.OPEN) throw conflict("Payments can only be recorded for open orders");
        assertDineInServedBeforePayment(hotelId, order);
        money(amount, "Payment amount");
        BigDecimal paid = payments.sumAmount(hotelId, orderId);
        BigDecimal writeOff = order.getWriteOffAmount() != null ? order.getWriteOffAmount() : BigDecimal.ZERO.setScale(2);
        BigDecimal outstanding = order.getGrandTotal().subtract(paid).subtract(writeOff).max(BigDecimal.ZERO.setScale(2));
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
        if (total.add(writeOff).compareTo(order.getGrandTotal()) >= 0) {
            order.setPaymentStatus(PaymentStatus.PAID);
            order.complete();
            orders.save(order);
            jdbc.update("""
                    UPDATE pos_order
                       SET active_customer_payment_id = NULL,
                           active_customer_payment_expires_at = NULL
                     WHERE hotel_id = ? AND id = ? AND active_customer_payment_id IS NOT NULL
                    """, hotelId, orderId);
            saveReceipt(hotelId, order, userId);
            closeOpenBillSettlementCallsIfSettled(hotelId, order, userId);
            settleSplitSessionIfChairFullyPaid(hotelId, order.getChairId());
            enqueueOrderPaid(hotelId, order);
            enqueueCustomerPaymentPaid(hotelId, order, method, userId);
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
        if ("WAITER".equalsIgnoreCase(roleName(callerRole))) {
            waiterAssignments.assertOrderAssignedForUpdate(hotelId, userId, orderId);
        }
        if (callerRole != null && !callerRole.isBlank()) {
            assertNoActiveOnlineCustomerPayment(hotelId, orderId, order.getChairId());
        }
        if (order.getStatus() != OrderStatus.OPEN) throw conflict("Payments can only be recorded for open orders");
        assertDineInServedBeforePayment(hotelId, order);
        if (itemIds == null || itemIds.isEmpty()) throw bad("At least one order item is required");
        String normalizedRef = normalizeAndCheckReference(hotelId, reference);

        List<Map.Entry<OrderItem, BigDecimal>> allocations = new java.util.ArrayList<>();
        BigDecimal total = BigDecimal.ZERO.setScale(2);
        for (String itemId : itemIds) {
            OrderItem item = lines.findForUpdate(itemId, hotelId, orderId)
                    .orElseThrow(() -> missing("Order item not found: " + itemId));
            if ("CANCELLED".equals(item.getKitchenStatus())) {
                throw conflict("Cancelled order item cannot be paid: " + itemId);
            }
            BigDecimal alreadyAllocated = jdbc.queryForObject("""
                    SELECT COALESCE(SUM(allocation.amount), 0)
                      FROM payment_item_allocation allocation
                      JOIN payment payment_row ON payment_row.hotel_id = allocation.hotel_id
                           AND payment_row.id = allocation.payment_id
                     WHERE allocation.hotel_id = ? AND allocation.order_item_id = ?
                       AND payment_row.refund_status = 'NONE'
                    """, BigDecimal.class, hotelId, itemId);
            BigDecimal itemBalance = item.getLineTotal().subtract(
                    alreadyAllocated == null ? BigDecimal.ZERO.setScale(2) : alreadyAllocated);
            if (itemBalance.signum() <= 0) {
                throw conflict("Order item is already paid: " + itemId);
            }
            allocations.add(Map.entry(item, itemBalance));
            total = total.add(itemBalance);
        }
        if (total.signum() <= 0) throw bad("No outstanding amount for selected items");

        BigDecimal paid = payments.sumAmount(hotelId, orderId);
        BigDecimal writeOff = order.getWriteOffAmount() != null ? order.getWriteOffAmount() : BigDecimal.ZERO.setScale(2);
        BigDecimal outstanding = order.getGrandTotal().subtract(paid).subtract(writeOff).max(BigDecimal.ZERO.setScale(2));
        if (total.compareTo(outstanding) > 0) {
            throw bad("Payment exceeds the outstanding order balance of " + outstanding.toPlainString());
        }

        Payment payment;
        try {
            payment = payments.save(new Payment(ids.nextPaymentId(hotelId, method), hotelId, orderId, method, total, normalizedRef));
            payments.flush();
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw conflict("Payment reference number already recorded");
        }
        for (Map.Entry<OrderItem, BigDecimal> entry : allocations) {
            jdbc.update("""
                    INSERT INTO payment_item_allocation (id, hotel_id, payment_id, order_item_id, amount)
                    VALUES (?, ?, ?, ?, ?)
                    """, java.util.UUID.randomUUID().toString(), hotelId, payment.getId(),
                    entry.getKey().getId(), entry.getValue());
        }

        BigDecimal newPaid = paid.add(total);
        if (newPaid.add(writeOff).compareTo(order.getGrandTotal()) >= 0) {
            order.setPaymentStatus(PaymentStatus.PAID);
            order.complete();
            orders.save(order);
            saveReceipt(hotelId, order, userId);
            closeOpenBillSettlementCallsIfSettled(hotelId, order, userId);
            settleSplitSessionIfChairFullyPaid(hotelId, order.getChairId());
            enqueueOrderPaid(hotelId, order);
            enqueueCustomerPaymentPaid(hotelId, order, method, userId);
        } else {
            order.setPaymentStatus(PaymentStatus.PARTIAL);
            orders.save(order);
        }

        audit.record(hotelId, userId, "PAYMENT_RECORDED", "Payment", payment.getId().toString(), null,
                method + " " + total.toPlainString());
        outbox.enqueue(hotelId, "PAYMENT_RECORDED", "Order", orderId,
                Map.of("orderId", orderId, "paymentId", payment.getId(), "amount", total,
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

    @Transactional(readOnly = true)
    public String resolveSettledByForOrder(String hotelId, String orderId) {
        List<String> rows = jdbc.query("""
                SELECT su.username
                  FROM payment p
                  JOIN audit_record ar ON ar.hotel_id = p.hotel_id
                    AND ar.entity = 'Payment'
                    AND ar.entity_id = p.id
                    AND ar.action = 'PAYMENT_RECORDED'
                  JOIN staff_user su ON su.hotel_id = ar.hotel_id AND su.id = ar.user_id
                 WHERE p.hotel_id = ? AND p.order_id = ?
                   AND p.refund_status = 'NONE'
                 ORDER BY p.created_at DESC, ar.created_at DESC
                 LIMIT 1
                """, (rs, rowNum) -> rs.getString("username"), hotelId, orderId);
        if (!rows.isEmpty() && rows.getFirst() != null && !rows.getFirst().isBlank()) {
            return rows.getFirst().trim();
        }
        return null;
    }

    private CalculatedTotals replaceLines(Order order, String hotelId, List<LineInput> inputs) {
        return replaceLines(order, hotelId, inputs, null);
    }

    private CalculatedTotals replaceLines(Order order, String hotelId, List<LineInput> inputs, String couponCode) {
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
        List<PendingOrderItemAddon> pendingAddons = new ArrayList<>();
        if (promoPricing != null && hotels != null && hotels.findById(hotelId).isPresent()) {
            List<PromoSchedulePricingService.OrderLinePricingRequest> pricingReqs = new ArrayList<>(inputs.size());
            Map<Integer, List<ResolvedAddon>> addonsByIndex = new HashMap<>();
            for (int idx = 0; idx < inputs.size(); idx++) {
                LineInput input = inputs.get(idx);
                MenuItem item = items.get(input.menuItemId());
                List<ResolvedAddon> selectedAddons = resolveAddons(hotelId, item.getId(), input.addonIds());
                addonsByIndex.put(idx, selectedAddons);
                long addonUnitDeltaPaise = selectedAddons.stream()
                        .map(ResolvedAddon::priceDelta)
                        .mapToLong(d -> d.movePointRight(2).longValueExact())
                        .sum();
                List<String> addonNames = selectedAddons.stream().map(ResolvedAddon::name).toList();
                pricingReqs.add(new PromoSchedulePricingService.OrderLinePricingRequest(
                        item.getId(), input.quantity(), addonUnitDeltaPaise, addonNames, input.notes(),
                        input.comboSelections(), input.expectedUnitPricePaise()));
            }
            List<PromoSchedulePricingService.CatalogItemInput> activeHotelItems = promoPricing.loadActiveHotelItems(hotelId);
            if (activeHotelItems.isEmpty()) {
                activeHotelItems = items.values().stream()
                        .map(item -> new PromoSchedulePricingService.CatalogItemInput(
                                item.getId(), item.getCategoryId(), item.getName(), item.getPrice(),
                                item.isAvailable(), item.getDiscountPercent(), item.getCgstRate(),
                                item.getSgstRate(), item.getVatRate(), item.getKitchenStation()))
                        .toList();
            }
            PromoSchedulePricingService.OrderPricingResult priced = promoPricing.priceOrder(
                    hotelId, pricingReqs, activeHotelItems, couponCode, true);
            for (int idx = 0; idx < priced.lines().size(); idx++) {
                PromoSchedulePricingService.FinalLineResult res = priced.lines().get(idx);
                MenuItem item = items.get(res.item().id());
                List<ResolvedAddon> selectedAddons = addonsByIndex.getOrDefault(idx, List.of());
                String orderItemId = ids.nextOrderItemId(order.getId());
                OrderItem orderItem = new OrderItem(orderItemId, hotelId, order.getId(), item.getId(),
                        item.getName(), res.unitPriceSnapshot(), res.quantity(), res.discount(),
                        res.cgst(), res.sgst(), res.vat(), res.total(),
                        cleanItemNote(res.request().notes()), res.buildStoredAddons());
                OrderItem previous = previousLinesByMenuId.get(item.getId());
                if (previous != null) {
                    orderItem.setKitchenProgress(previous.getKitchenStatus(), previous.getKitchenUpdatedAt());
                }
                newLines.add(orderItem);
                for (ResolvedAddon addon : selectedAddons) {
                    pendingAddons.add(new PendingOrderItemAddon(
                            UUID.randomUUID(), hotelId, orderItemId, addon.id(), addon.name(),
                            addon.priceDelta(), res.quantity()));
                }
            }
            subtotal = priced.grossSubtotal();
            discounts = priced.totalDiscount();
            taxes = priced.totalTax();
            total = priced.grandTotal();
        } else {
            for (LineInput input : inputs) {
                MenuItem item = items.get(input.menuItemId());
                List<ResolvedAddon> selectedAddons = resolveAddons(hotelId, item.getId(), input.addonIds());
                BigDecimal addonUnitDelta = selectedAddons.stream()
                        .map(ResolvedAddon::priceDelta)
                        .reduce(BigDecimal.ZERO.setScale(2), BigDecimal::add);
                List<String> addonNames = selectedAddons.stream()
                        .map(ResolvedAddon::name)
                        .toList();
                OrderCalculationEngine.LineCalculation line = calculation.calculateBaseOnly(
                        item, input.quantity(), addonUnitDelta);
                String orderItemId = ids.nextOrderItemId(order.getId());
                OrderItem orderItem = new OrderItem(orderItemId, hotelId, order.getId(), item.getId(),
                        item.getName(), item.getPrice().add(addonUnitDelta), input.quantity(), line.discount(),
                        line.cgst(), line.sgst(), line.vat(), line.total(), cleanItemNote(input.notes()), addonNames);
                OrderItem previous = previousLinesByMenuId.get(item.getId());
                if (previous != null) {
                    orderItem.setKitchenProgress(previous.getKitchenStatus(), previous.getKitchenUpdatedAt());
                }
                newLines.add(orderItem);
                for (ResolvedAddon addon : selectedAddons) {
                    pendingAddons.add(new PendingOrderItemAddon(
                            UUID.randomUUID(), hotelId, orderItemId, addon.id(), addon.name(),
                            addon.priceDelta(), input.quantity()));
                }
                subtotal = subtotal.add(line.gross());
                discounts = discounts.add(line.discount());
                taxes = taxes.add(line.cgst()).add(line.sgst()).add(line.vat());
                total = total.add(line.total());
            }
        }
        if (total.precision() > 12) throw bad("Order total exceeds supported amount");
        lines.saveAll(newLines);
        lines.flush();
        for (PendingOrderItemAddon addon : pendingAddons) {
            jdbc.update("""
                    INSERT INTO order_item_addon
                        (id, hotel_id, order_item_id, menu_item_addon_id, name_snapshot, unit_price_snapshot, quantity)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """, addon.id(), addon.hotelId(), addon.orderItemId(), addon.menuItemAddonId(),
                    addon.nameSnapshot(), addon.unitPriceSnapshot(), addon.quantity());
        }
        order.setTotals(subtotal, discounts, taxes, total);
        orders.save(order);
        if (total.signum() == 0) {
            order.setPaymentStatus(PaymentStatus.PAID);
            order.complete();
            saveReceipt(hotelId, order, order.getCreatedBy());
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
            String addonsJson = toJsonArray(item.getAddons());
            jdbc.update("""
                    INSERT INTO kitchen_addon_ticket_item
                  (id, hotel_id, ticket_id, menu_item_id, name_snapshot, quantity, customer_note, addons)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb)
                    """, UUID.randomUUID().toString(), hotelId, ticketId, item.getMenuItemId(),
                    item.getNameSnapshot(), addition.getValue(), item.getCustomerNote(), addonsJson);
        }
        return new KitchenAddonTicket(ticketId, roundNumber, createdAt);
    }

    private static String toJsonArray(List<String> values) {
        if (values == null || values.isEmpty()) return "[]";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) sb.append(',');
            String s = values.get(i) == null ? "" : values.get(i);
            sb.append('"')
              .append(s.replace("\\", "\\\\").replace("\"", "\\\""))
              .append('"');
        }
        return sb.append(']').toString();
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
            saveReceipt(hotelId, order, userId);
        } else {
            order.setPaymentStatus(PaymentStatus.PARTIAL);
        }
    }

    private void saveReceipt(String hotelId, Order order) {
        saveReceipt(hotelId, order, null);
    }

    private void saveReceipt(String hotelId, Order order, String settledByUserId) {
        if (receipts.findByHotelIdAndOrderId(hotelId, order.getId()).isPresent()) return;
        Hotel hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE").orElseThrow(() -> missing("Hotel not found"));
        List<Map<String, Object>> lineSnapshot = lines.findAllByHotelIdAndOrderIdOrderById(hotelId, order.getId())
                .stream().map(line -> {
                    Map<String, Object> itemMap = new LinkedHashMap<>();
                    itemMap.put("name", line.getNameSnapshot());
                    itemMap.put("price", line.getPriceSnapshot());
                    itemMap.put("quantity", line.getQuantity());
                    itemMap.put("discount", line.getDiscountAmount());
                    itemMap.put("cgst", line.getTaxCgst());
                    itemMap.put("sgst", line.getTaxSgst());
                    itemMap.put("vat", line.getTaxVat());
                    itemMap.put("lineTotal", line.getLineTotal());
                    if (line.getAddons() != null && !line.getAddons().isEmpty()) {
                        itemMap.put("addons", line.getAddons());
                    }
                    return itemMap;
                }).toList();
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("hotelName", hotel.getName());
        snapshot.put("currency", hotel.getCurrencyCode());
        snapshot.put("receiptDetails", hotel.getReceiptDetails());
        snapshot.put("orderNumber", order.getOrderNumber());
        snapshot.put("billNumber", "BILL-" + order.getOrderNumber().replaceFirst("^ORD-", ""));
        String orderType = (order.getChairId() != null || order.getTableId() != null) ? "DINE_IN" : "TAKEAWAY";
        snapshot.put("orderType", orderType);
        String chairCode = resolveReceiptChairCode(hotelId, order);
        if (chairCode != null) {
            snapshot.put("chairCode", chairCode);
        }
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
        String settledByName = resolveStaffDisplayName(hotelId, settledByUserId);
        if (settledByName != null) {
            snapshot.put("settledBy", settledByName);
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

    private String resolveReceiptChairCode(String hotelId, Order order) {
        if (order.getChairId() != null) {
            List<String> codes = jdbc.query(
                    "SELECT chair_code FROM dining_chair WHERE hotel_id = ? AND id = ? LIMIT 1",
                    (rs, rowNum) -> rs.getString("chair_code"), hotelId, order.getChairId());
            if (!codes.isEmpty() && codes.getFirst() != null && !codes.getFirst().isBlank()) {
                return codes.getFirst().trim();
            }
        }
        return order.getTableCode() != null && !order.getTableCode().isBlank() ? order.getTableCode().trim() : null;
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
        String chairCode = resolveOrderChairCode(order);
        if (chairCode != null) payload.put("chairCode", chairCode);
        outbox.enqueue(hotelId, "ORDER_PAID", "Order", order.getId(), payload);
    }

    private String resolveOrderChairCode(Order order) {
        String chairCode = order.getChairCode();
        if (chairCode != null && !chairCode.isBlank()) return chairCode;
        if (order.getChairId() == null) return null;
        try {
            List<String> chairCodes = jdbc.query("""
                    SELECT chair_code FROM dining_chair
                     WHERE hotel_id = ? AND id = ?
                    """, (rs, rowNum) -> rs.getString("chair_code"), order.getHotelId(), order.getChairId());
            return chairCodes.isEmpty() ? null : chairCodes.getFirst();
        } catch (Exception ignored) {
            return null;
        }
    }

    private void closeOpenBillSettlementCallsIfSettled(String hotelId, Order order, String actorUserId) {
        if (order.getChairId() != null) {
            jdbc.update("""
                    UPDATE customer_service_request
                       SET status = 'ATTENDED',
                           attended_at = clock_timestamp(),
                           attended_by = COALESCE(attended_by, ?)
                     WHERE hotel_id = ? AND chair_id = ?
                       AND request_type = 'BILL_SETTLEMENT'
                       AND status = 'OPEN'
                       AND NOT EXISTS (
                           SELECT 1 FROM pos_order o
                            WHERE o.hotel_id = ? AND o.chair_id = ?
                              AND o.status <> 'CANCELLED'
                              AND (o.status = 'OPEN' OR o.payment_status <> 'PAID')
                       )
                    """, actorUserId, hotelId, order.getChairId(), hotelId, order.getChairId());
            return;
        }
        if (order.getTableId() != null) {
            jdbc.update("""
                    UPDATE customer_service_request
                       SET status = 'ATTENDED',
                           attended_at = clock_timestamp(),
                           attended_by = COALESCE(attended_by, ?)
                     WHERE hotel_id = ? AND table_id = ?
                       AND request_type = 'BILL_SETTLEMENT'
                       AND status = 'OPEN'
                       AND NOT EXISTS (
                           SELECT 1 FROM pos_order o
                            WHERE o.hotel_id = ? AND o.table_id = ?
                              AND o.status <> 'CANCELLED'
                              AND (o.status = 'OPEN' OR o.payment_status <> 'PAID')
                       )
                    """, actorUserId, hotelId, order.getTableId(), hotelId, order.getTableId());
        }
    }

    private static boolean isCustomerAccessibleOrder(Order order) {
        return "QR_CUSTOMER".equals(order.getOrderSource())
                || (order.getChairId() != null && !order.getChairId().isBlank());
    }

    private void enqueueCustomerPaymentPaid(String hotelId, Order order, PaymentMethod method,
            String settledByUserId) {
        if (!isCustomerAccessibleOrder(order)) return;
        String receiptNo = receipts.findByHotelIdAndOrderId(hotelId, order.getId())
                .map(Receipt::getReceiptNumber).orElse(null);
        PaymentSummary summary = paymentSummary(hotelId, order.getId());
        String resolvedMethod = summary.paymentMethod() != null ? summary.paymentMethod() : method.name();
        String settledByName = resolveStaffDisplayName(hotelId, settledByUserId);
        Map<String, Object> statusPayload = new LinkedHashMap<>();
        statusPayload.put("orderId", order.getId());
        statusPayload.put("orderNumber", order.getOrderNumber());
        statusPayload.put("status", order.getKitchenStatus());
        statusPayload.put("kitchenStatus", order.getKitchenStatus());
        statusPayload.put("paymentStatus", PaymentStatus.PAID.name());
        statusPayload.put("paymentMethod", resolvedMethod);
        statusPayload.put("paymentMode", resolvedMethod);
        if (receiptNo != null) statusPayload.put("receiptNumber", receiptNo);
        if (settledByName != null) statusPayload.put("settledBy", settledByName);
        statusPayload.put("updatedAt", order.getUpdatedAt().toString());
        outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", order.getId(), statusPayload);
    }

    private String resolveStaffDisplayName(String hotelId, String userId) {
        if (userId == null || userId.isBlank()) return null;
        try {
            List<String> usernames = jdbc.query(
                    "SELECT username FROM staff_user WHERE hotel_id = ? AND id = ?",
                    (rs, rowNum) -> rs.getString("username"), hotelId, userId);
            if (usernames.isEmpty()) return null;
            String username = usernames.getFirst();
            return username == null || username.isBlank() ? null : username.trim();
        } catch (Exception ignored) {
            return null;
        }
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
                SELECT c.id, c.chair_code, c.assigned_waiter_id
                  FROM dining_chair c
                 WHERE c.hotel_id = ? AND c.chair_code = ? AND c.active = TRUE
                """, (rs, rowNum) -> new ChairContext(rs.getString("id"), rs.getString("chair_code"),
                rs.getString("assigned_waiter_id")), hotelId, chairCode);
        return found.stream().findFirst().orElseThrow(() -> bad("Chair was not found or is inactive"));
    }

    @Transactional(readOnly = true)
    public void assertOrderAccess(String hotelId, String userId, String callerRole, String orderId) {
        if (!"WAITER".equalsIgnoreCase(roleName(callerRole))) return;
        waiterAssignments.assertOrderAssigned(hotelId, userId, orderId);
    }

    private static String normalizeChairCode(String chairCode) {
        if (chairCode == null || chairCode.isBlank()) return null;
        return chairCode.trim().toUpperCase(java.util.Locale.ROOT);
    }

    private static String roleName(String role) {
        if (role == null) return "";
        String normalized = role.trim().toUpperCase(java.util.Locale.ROOT);
        return normalized.startsWith("ROLE_") ? normalized.substring(5) : normalized;
    }

    private static ResponseStatusException forbidden(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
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
        if (inputs.stream().anyMatch(input -> input == null
                || input.notes() != null && input.notes().length() > 500)) {
            throw bad("Item notes must not exceed 500 characters");
        }
    }

    private static String cleanItemNote(String note) {
        if (note == null) return null;
        String cleaned = note.trim();
        return cleaned.isEmpty() ? null : cleaned;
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
        return view(order, items, eventId, openCashDrawer, paymentMethod, null);
    }

    private OrderView view(Order order, List<OrderItem> items, UUID eventId, boolean openCashDrawer,
            String paymentMethod, FeedbackSnapshot feedback) {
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
                    SELECT chair_code FROM dining_chair
                     WHERE hotel_id = ? AND id = ?
                    """, (rs, rowNum) -> rs.getString("chair_code"), order.getHotelId(), order.getChairId());
            if (!chairCodes.isEmpty()) chairCode = chairCodes.getFirst();
        }
        BigDecimal rawPaid = payments.sumAmount(order.getHotelId(), order.getId());
        BigDecimal paidAmount = rawPaid != null ? rawPaid : BigDecimal.ZERO.setScale(2);
        BigDecimal writeOffAmount = order.getWriteOffAmount() != null ? order.getWriteOffAmount() : BigDecimal.ZERO.setScale(2);
        BigDecimal balanceDue = order.getGrandTotal()
                .subtract(paidAmount)
                .subtract(writeOffAmount)
                .max(BigDecimal.ZERO.setScale(2));
        return new OrderView(order.getId(), order.getOrderNumber(), order.getStatus(), order.getPaymentStatus(),
                paymentMethod,
                order.getSubtotal(), order.getDiscountTotal(), order.getTaxTotal(), order.getGrandTotal(),
                order.getCreatedBy(), order.getCancelReason(), order.getCancelledAt(), order.getCreatedAt(),
                order.getUpdatedAt(), eventId,
                items.stream().map(item -> new LineView(item.getId(), item.getMenuItemId(), item.getNameSnapshot(),
                        item.getPriceSnapshot(), item.getQuantity(), item.getDiscountAmount(), item.getTaxCgst(),
                        item.getTaxSgst(), item.getTaxVat(), item.getLineTotal(), item.getKitchenStatus(),
                        item.getCancelReason(), item.getCancelledAt(),
                        item.getAddons() == null ? List.of() : item.getAddons())).toList(), openCashDrawer,
                order.getRefundStatus(), order.getRefundedAmount(), order.getTableId(), tableCode,
                order.getOrderSource(), order.getKitchenStatus(), order.getCustomerName(), order.getCustomerPhone(),
                paidAmount, balanceDue, chairCode,
                feedback == null ? null : feedback.rating(),
                feedback == null ? List.of() : feedback.tags(),
                feedback == null ? null : feedback.createdAt(),
                order.getVacatedAt());
    }

    private Map<String, FeedbackSnapshot> loadFeedbackByOrderId(String hotelId, List<String> orderIds) {
        if (orderIds == null || orderIds.isEmpty()) return Map.of();
        String placeholders = orderIds.stream().map(ignored -> "?").collect(Collectors.joining(","));
        List<Object> params = new ArrayList<>(1 + orderIds.size());
        params.add(hotelId);
        params.addAll(orderIds);
        Map<String, Integer> ratings = new LinkedHashMap<>();
        Map<String, Instant> timestamps = new LinkedHashMap<>();
        Map<String, List<String>> tagsByOrder = new LinkedHashMap<>();
        jdbc.query("""
                SELECT f.order_id, f.rating, f.created_at, tag_row.tag_value
                  FROM order_feedback f
                  LEFT JOIN LATERAL jsonb_array_elements_text(f.tags) AS tag_row(tag_value) ON TRUE
                 WHERE f.hotel_id = ?
                   AND f.order_id IN (""" + placeholders + ") ORDER BY f.order_id",
                rs -> {
                    String oid = rs.getString("order_id");
                    ratings.putIfAbsent(oid, rs.getInt("rating"));
                    Timestamp ts = rs.getTimestamp("created_at");
                    if (ts != null) timestamps.putIfAbsent(oid, ts.toInstant());
                    String tagValue = rs.getString("tag_value");
                    if (tagValue != null && !tagValue.isBlank()) {
                        tagsByOrder.computeIfAbsent(oid, ignored -> new ArrayList<>()).add(tagValue);
                    }
                },
                params.toArray());
        if (ratings.isEmpty()) return Map.of();
        Map<String, FeedbackSnapshot> result = new HashMap<>(ratings.size());
        for (Map.Entry<String, Integer> entry : ratings.entrySet()) {
            String oid = entry.getKey();
            result.put(oid, new FeedbackSnapshot(
                    entry.getValue(),
                    List.copyOf(tagsByOrder.getOrDefault(oid, List.of())),
                    timestamps.get(oid)));
        }
        return result;
    }

    /** Locks an unlocked chair when a waiter or manager opens an order directly on it until vacated. */
    private void lockChairIfUnlocked(String hotelId, String chairId) {
        byte[] bytes = new byte[32];
        STAFF_LOCK_RANDOM.nextBytes(bytes);
        String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        String lockHash;
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(rawToken.getBytes(StandardCharsets.UTF_8));
            lockHash = HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
        jdbc.update("""
                UPDATE dining_chair
                   SET active_session_token_hash = ?,
                       session_locked_at = COALESCE(session_locked_at, NOW()),
                       updated_at = NOW()
                 WHERE hotel_id = ? AND id = ? AND active_session_token_hash IS NULL
                """, lockHash, hotelId, chairId);
    }

    private boolean isChairAwaitingVacate(String hotelId, String chairId) {
        Integer count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM pos_order
                 WHERE hotel_id = ? AND chair_id = ?
                   AND status <> 'CANCELLED' AND vacated_at IS NULL
                   AND payment_status = 'PAID' AND kitchen_status = 'SERVED'
                """, Integer.class, hotelId, chairId);
        return count != null && count > 0;
    }

    private void assertDineInServedBeforePayment(String hotelId, Order order) {
        String orderType = jdbc.query(
                "SELECT order_type FROM pos_order WHERE hotel_id = ? AND id = ?",
                rs -> rs.next() ? rs.getString("order_type") : null,
                hotelId, order.getId());
        boolean isDineIn = "DINE_IN".equalsIgnoreCase(orderType)
                || (orderType == null && (order.getChairId() != null || order.getTableId() != null));
        if (isDineIn && !"SERVED".equalsIgnoreCase(order.getKitchenStatus())) {
            throw conflict("Order must be SERVED before payment");
        }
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

    private List<ResolvedAddon> resolveAddons(String hotelId, String menuItemId, List<String> rawAddonIds) {
        if (rawAddonIds == null || rawAddonIds.isEmpty()) return List.of();
        List<UUID> parsedIds = new ArrayList<>(rawAddonIds.size());
        Set<UUID> seen = new HashSet<>();
        for (String raw : rawAddonIds) {
            if (raw == null || raw.isBlank()) throw bad("Add-on ID must not be blank");
            UUID parsed;
            try {
                parsed = UUID.fromString(raw.trim());
            } catch (IllegalArgumentException ex) {
                throw bad("Invalid add-on ID");
            }
            if (!seen.add(parsed)) throw bad("Duplicate add-on ID in order line");
            parsedIds.add(parsed);
        }
        String placeholders = parsedIds.stream().map(ignored -> "?").collect(Collectors.joining(","));
        List<Object> params = new ArrayList<>(2 + parsedIds.size());
        params.add(hotelId);
        params.add(menuItemId);
        params.addAll(parsedIds);
        List<ResolvedAddon> rows = jdbc.query("""
                SELECT id, name, price_delta
                  FROM menu_item_addon
                 WHERE hotel_id = ?
                   AND menu_item_id = ?
                   AND active = TRUE
                   AND available = TRUE
                   AND id IN (""" + placeholders + ") ORDER BY sort_order, name, id",
                (rs, rowNum) -> new ResolvedAddon(
                        rs.getObject("id", UUID.class),
                        rs.getString("name"),
                        rs.getBigDecimal("price_delta")),
                params.toArray());
        if (rows.size() != parsedIds.size()) {
            throw bad("One or more selected add-ons are unavailable for this menu item");
        }
        return rows;
    }

    public record LineInput(String menuItemId, int quantity, List<String> addonIds, String notes,
            Map<String, String> comboSelections, Long expectedUnitPricePaise) {
        public LineInput(String menuItemId, int quantity, List<String> addonIds, String notes) {
            this(menuItemId, quantity, addonIds, notes, null, null);
        }
        public LineInput(String menuItemId, int quantity) { this(menuItemId, quantity, List.of(), null, null, null); }
        public LineInput(String menuItemId, int quantity, List<String> addonIds) {
            this(menuItemId, quantity, addonIds, null, null, null);
        }
    }
    private record ResolvedAddon(UUID id, String name, BigDecimal priceDelta) { }
    private record PendingOrderItemAddon(UUID id, String hotelId, String orderItemId, UUID menuItemAddonId,
            String nameSnapshot, BigDecimal unitPriceSnapshot, int quantity) { }
    private record KitchenAddonTicket(String id, int roundNumber, Instant createdAt) { }
    private record ChairContext(String id, String chairCode, String assignedWaiterId) { }
    private record FeedbackSnapshot(int rating, List<String> tags, Instant createdAt) { }
    private record GroupPaymentReservation(String groupId, String status, Instant expiresAt) { }
    public record PaymentInput(PaymentMethod method, BigDecimal amount, String reference) { }
    public record LineView(String id, String menuItemId, String name, BigDecimal price, int quantity,
            BigDecimal discount, BigDecimal cgst, BigDecimal sgst, BigDecimal vat, BigDecimal lineTotal,
            String kitchenStatus, String cancelReason, Instant cancelledAt, List<String> addons) {
        public LineView(String id, String menuItemId, String name, BigDecimal price, int quantity,
                BigDecimal discount, BigDecimal cgst, BigDecimal sgst, BigDecimal vat, BigDecimal lineTotal,
                String kitchenStatus, String cancelReason, Instant cancelledAt) {
            this(id, menuItemId, name, price, quantity, discount, cgst, sgst, vat, lineTotal,
                    kitchenStatus, cancelReason, cancelledAt, List.of());
        }
        public LineView(String id, String menuItemId, String name, BigDecimal price, int quantity,
                BigDecimal discount, BigDecimal cgst, BigDecimal sgst, BigDecimal vat, BigDecimal lineTotal) {
            this(id, menuItemId, name, price, quantity, discount, cgst, sgst, vat, lineTotal,
                    "QUEUED", null, null, List.of());
        }
    }
    public record OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
            String paymentMethod,
            BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal, BigDecimal grandTotal,
            String createdBy, String cancelReason, Instant cancelledAt, Instant createdAt, Instant updatedAt, UUID eventId,
            List<LineView> items, boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount,
            String tableId, String tableCode, String orderSource, String kitchenStatus,
            String customerName, String customerPhone, BigDecimal paidAmount, BigDecimal balanceDue,
            String chairCode, Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt,
            Instant vacatedAt) {
        public OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
                String paymentMethod,
                BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal, BigDecimal grandTotal,
                String createdBy, String cancelReason, Instant cancelledAt, Instant createdAt, Instant updatedAt, UUID eventId,
                List<LineView> items, boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount,
                String tableId, String tableCode, String orderSource, String kitchenStatus,
                String customerName, String customerPhone, BigDecimal paidAmount, BigDecimal balanceDue,
                String chairCode, Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt) {
            this(id, orderNumber, status, paymentStatus, paymentMethod, subtotal, discountTotal, taxTotal,
                    grandTotal, createdBy, cancelReason, cancelledAt, createdAt, updatedAt, eventId, items,
                    openCashDrawer, refundStatus, refundedAmount, tableId, tableCode, orderSource, kitchenStatus,
                    customerName, customerPhone, paidAmount, balanceDue, chairCode, feedbackRating, feedbackTags,
                    feedbackCreatedAt, null);
        }
        public OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
                String paymentMethod,
                BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal, BigDecimal grandTotal,
                String createdBy, String cancelReason, Instant cancelledAt, Instant createdAt, Instant updatedAt, UUID eventId,
                List<LineView> items, boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount,
                String tableId, String tableCode, String orderSource, String kitchenStatus,
                String customerName, String customerPhone, BigDecimal paidAmount, BigDecimal balanceDue,
                String chairCode) {
            this(id, orderNumber, status, paymentStatus, paymentMethod, subtotal, discountTotal, taxTotal,
                    grandTotal, createdBy, cancelReason, cancelledAt, createdAt, updatedAt, eventId, items,
                    openCashDrawer, refundStatus, refundedAmount, tableId, tableCode, orderSource, kitchenStatus,
                    customerName, customerPhone, paidAmount, balanceDue, chairCode, null, List.of(), null);
        }
        public OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
                String paymentMethod, BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal,
                BigDecimal grandTotal, String createdBy, String cancelReason, Instant cancelledAt,
                Instant createdAt, Instant updatedAt, UUID eventId, List<LineView> items,
                boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount,
                String tableId, String tableCode, String orderSource, String kitchenStatus,
                String customerName, String customerPhone, BigDecimal paidAmount, BigDecimal balanceDue) {
            this(id, orderNumber, status, paymentStatus, paymentMethod, subtotal, discountTotal, taxTotal,
                    grandTotal, createdBy, cancelReason, cancelledAt, createdAt, updatedAt, eventId, items,
                    openCashDrawer, refundStatus, refundedAmount, tableId, tableCode, orderSource, kitchenStatus,
                    customerName, customerPhone, paidAmount, balanceDue, null);
        }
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
                    customerName, customerPhone, BigDecimal.ZERO.setScale(2), grandTotal, null);
        }
        public OrderView(String id, String orderNumber, OrderStatus status, PaymentStatus paymentStatus,
                String paymentMethod, BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal,
                BigDecimal grandTotal, String createdBy, String cancelReason, Instant cancelledAt,
                Instant createdAt, Instant updatedAt, UUID eventId, List<LineView> items,
                boolean openCashDrawer, RefundStatus refundStatus, BigDecimal refundedAmount) {
            this(id, orderNumber, status, paymentStatus, paymentMethod, subtotal, discountTotal, taxTotal,
                    grandTotal, createdBy, cancelReason, cancelledAt, createdAt, updatedAt, eventId, items,
                    openCashDrawer, refundStatus, refundedAmount, null, null, "POS", "QUEUED", null, null,
                    BigDecimal.ZERO.setScale(2), grandTotal, null);
        }
    }
    public record PaymentView(String id, String orderId, PaymentMethod method, BigDecimal amount,
            String referenceNo, Instant createdAt, PaymentStatus paymentStatus, boolean openCashDrawer) { }
    private record CalculatedTotals(BigDecimal subtotal, BigDecimal discount, BigDecimal tax, BigDecimal total) { }
    private record KitchenStatusSnapshot(String status) { }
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
        if (reservations.isEmpty()) return;
        GroupPaymentReservation reservation = reservations.getFirst();
        if (reservation.groupId() == null) return;
        String status = reservation.status();
        boolean groupedPending = "PENDING".equals(status)
                || "PAYMENT_FAILED".equals(status)
                || "AWAITING_CASH".equals(status);
        boolean pending = (status == null && !releaseSingleIntent) || groupedPending;
        if (pending && reservation.expiresAt() != null && reservation.expiresAt().isAfter(Instant.now())) {
            boolean splitGroup = Boolean.TRUE.equals(jdbc.query(
                    "SELECT (split_session_id IS NOT NULL) FROM customer_payment_group WHERE hotel_id = ? AND id = ?",
                    rs -> rs.next() && rs.getBoolean(1), hotelId, reservation.groupId()));
            if (!splitGroup) {
                throw conflict("Order is reserved by an active customer payment intent");
            }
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
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public ChairRemainingSettlementView settleChairRemainingBalance(String hotelId, String userId,
            String callerRole, String rawChairCode, PaymentMethod method, String reference,
            boolean writeOff, String reason) {
        String chairCode = normalizeChairCode(rawChairCode);
        if (chairCode == null) throw bad("Chair code is required");
        String normalizedRole = roleName(callerRole);
        if ("WAITER".equalsIgnoreCase(normalizedRole)) {
            waiterAssignments.assertChairAssignedForUpdate(hotelId, userId, chairCode);
        }
        if (writeOff) {
            if (!"MANAGER".equalsIgnoreCase(normalizedRole)) {
                throw forbidden("Only a manager can write off unpaid chair split balance");
            }
            if (reason == null || reason.isBlank()) {
                throw bad("Write-off reason is required");
            }
        } else {
            if (method != PaymentMethod.CASH && method != PaymentMethod.CARD) {
                throw bad("Staff settlement method must be CASH or CARD");
            }
        }

        String chairId = jdbc.query(
                "SELECT id FROM dining_chair WHERE hotel_id = ? AND UPPER(chair_code) = ?",
                rs -> rs.next() ? rs.getString("id") : null, hotelId, chairCode);
        if (chairId == null) throw missing("Chair not found: " + chairCode);

        if (!writeOff && method == PaymentMethod.CASH) {
            assertNoActiveOnlineCustomerPayment(hotelId, null, chairId);
        }

        List<String> orderIds = jdbc.query("""
                SELECT id FROM pos_order
                 WHERE hotel_id = ? AND chair_id = ?
                   AND status <> 'CANCELLED' AND vacated_at IS NULL
                 ORDER BY created_at ASC, id ASC
                 FOR UPDATE
                """, (rs, rowNum) -> rs.getString("id"), hotelId, chairId);
        if (orderIds.isEmpty()) throw conflict("No open orders found for chair " + chairCode);

        Instant now = Instant.now();
        BigDecimal totalSettled = BigDecimal.ZERO.setScale(2);
        int settledOrderCount = 0;
        String baseRef = writeOff ? null : normalizeAndCheckReference(hotelId, reference);
        for (int i = 0; i < orderIds.size(); i++) {
            String orderId = orderIds.get(i);
            Order order = orders.findForUpdate(orderId, hotelId).orElseThrow(() -> missing("Order not found"));
            if (order.getPaymentStatus() == PaymentStatus.PAID) continue;
            if (!writeOff) {
                assertDineInServedBeforePayment(hotelId, order);
            }
            BigDecimal paid = payments.sumAmount(hotelId, orderId);
            BigDecimal existingWriteOff = order.getWriteOffAmount() != null
                    ? order.getWriteOffAmount() : BigDecimal.ZERO.setScale(2);
            BigDecimal outstanding = order.getGrandTotal()
                    .subtract(paid)
                    .subtract(existingWriteOff)
                    .max(BigDecimal.ZERO.setScale(2));
            if (outstanding.signum() <= 0) continue;

            if (writeOff) {
                order.recordWriteOff(outstanding, reason.trim(), userId, now);
                order.setPaymentStatus(PaymentStatus.PAID);
                order.complete();
                orders.save(order);
                audit.record(hotelId, userId, "CHAIR_SPLIT_WRITE_OFF", "Order", orderId, null,
                        outstanding.toPlainString() + ": " + reason.trim());
            } else {
                String orderRef = baseRef == null ? null : (i == 0 ? baseRef : baseRef + "-" + (i + 1));
                Payment payment;
                try {
                    payment = payments.save(new Payment(
                            ids.nextPaymentId(hotelId, method), hotelId, orderId, method, outstanding, orderRef));
                    payments.flush();
                } catch (org.springframework.dao.DataIntegrityViolationException ex) {
                    throw conflict("Payment reference number already recorded");
                }
                order.setPaymentStatus(PaymentStatus.PAID);
                order.complete();
                orders.save(order);
                audit.record(hotelId, userId, "PAYMENT_RECORDED", "Payment", payment.getId(), null,
                        method + " " + outstanding.toPlainString());
                outbox.enqueue(hotelId, "PAYMENT_RECORDED", "Order", orderId,
                        Map.of("orderId", orderId, "paymentId", payment.getId(), "amount", outstanding,
                                "method", method.name(), "paymentStatus", PaymentStatus.PAID.name(),
                                "chairCode", chairCode));
            }

            jdbc.update("""
                    UPDATE pos_order
                       SET active_customer_payment_id = NULL,
                           active_customer_payment_expires_at = NULL
                     WHERE hotel_id = ? AND id = ? AND active_customer_payment_id IS NOT NULL
                    """, hotelId, orderId);
            saveReceipt(hotelId, order, userId);
            closeOpenBillSettlementCallsIfSettled(hotelId, order, userId);
            enqueueOrderPaid(hotelId, order);
            enqueueCustomerPaymentPaid(hotelId, order, writeOff ? PaymentMethod.CASH : method, userId);
            totalSettled = totalSettled.add(outstanding);
            settledOrderCount++;
        }

        jdbc.update("""
                UPDATE chair_split_unit_claim uc
                   SET status = 'RELEASED'
                 WHERE uc.hotel_id = ? AND uc.status = 'CLAIMED'
                   AND EXISTS (
                       SELECT 1 FROM chair_split_session s
                        WHERE s.hotel_id = uc.hotel_id AND s.id = uc.split_session_id AND s.chair_id = ?
                   )
                """, hotelId, chairId);
        jdbc.update("""
                UPDATE customer_payment_group
                   SET status = 'CANCELLED', updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND chair_id = ? AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                """, hotelId, chairId);
        jdbc.update("""
                UPDATE chair_split_session
                   SET status = 'SETTLED', updated_at = NOW()
                 WHERE hotel_id = ? AND chair_id = ? AND status IN ('OPEN', 'PARTIALLY_PAID')
                """, hotelId, chairId);

        return new ChairRemainingSettlementView(
                chairCode, settledOrderCount, totalSettled, writeOff,
                writeOff ? "WRITE_OFF" : method.name());
    }

    private void refundCapturedGatewayPayments(String hotelId, List<Payment> orderPayments,
            String reason, Instant refundedAt) {
        Map<String, Long> refundByProviderId = new LinkedHashMap<>();
        for (Payment payment : orderPayments) {
            if (payment.getMethod() == PaymentMethod.CASH || payment.getReferenceNo() == null) continue;
            String ref = payment.getReferenceNo().trim();
            if (!ref.startsWith("pay_") && !ref.startsWith("dev_pay_") && !ref.startsWith("devpay_")) continue;
            long amountPaise = payment.getAmount().movePointRight(2).longValueExact();
            if (amountPaise > 0) refundByProviderId.merge(ref, amountPaise, Long::sum);
        }
        for (Map.Entry<String, Long> entry : refundByProviderId.entrySet()) {
            String groupId = jdbc.query(
                    "SELECT id FROM customer_payment_group WHERE hotel_id = ? AND provider_payment_id = ? LIMIT 1",
                    rs -> rs.next() ? rs.getString("id") : null, hotelId, entry.getKey());
            GatewayRefundPort.RefundOutcome result = gatewayRefund.refund(
                    hotelId, entry.getKey(), entry.getValue(),
                    groupId != null ? groupId : entry.getKey(), "order_cancelled:" + reason);
            if (result == null || !result.succeeded()) {
                jdbc.update("""
                        UPDATE customer_payment_group
                           SET refund_status = 'FAILED', updated_at = clock_timestamp()
                         WHERE hotel_id = ? AND provider_payment_id = ?
                        """, hotelId, entry.getKey());
                throw conflict("Gateway refund failed for payment " + entry.getKey()
                        + (result != null && result.failureMessage() != null ? ": " + result.failureMessage() : ""));
            }
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET refund_status = 'REFUNDED',
                           provider_refund_id = ?,
                           refunded_at = ?,
                           updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND provider_payment_id = ?
                    """, result.refundId(), Timestamp.from(refundedAt), hotelId, entry.getKey());
        }
    }

    private void assertNoActiveOnlineCustomerPayment(String hotelId, String orderId, String chairId) {
        List<Integer> liveMatches = List.of();
        if (chairId != null && !chairId.isBlank()) {
            liveMatches = jdbc.query("""
                    SELECT 1 FROM customer_payment_group
                     WHERE hotel_id = ? AND chair_id = ?
                       AND status = 'PENDING'
                       AND payment_method IN ('UPI', 'CARD')
                       AND expires_at > NOW()
                     LIMIT 1
                    """, (rs, rowNum) -> rs.getInt(1), hotelId, chairId);
        } else if (orderId != null && !orderId.isBlank()) {
            liveMatches = jdbc.query("""
                    SELECT 1
                      FROM customer_payment_group g
                      JOIN customer_payment_group_order go
                        ON go.hotel_id = g.hotel_id AND go.payment_group_id = g.id
                     WHERE g.hotel_id = ? AND go.order_id = ?
                       AND g.status = 'PENDING'
                       AND g.payment_method IN ('UPI', 'CARD')
                       AND g.expires_at > NOW()
                     LIMIT 1
                    """, (rs, rowNum) -> rs.getInt(1), hotelId, orderId);
        }
        if (liveMatches != null && !liveMatches.isEmpty()) {
            throw conflict("Guest has an active online split payment in progress; wait or cancel it before collecting cash or card");
        }
    }

    private void releaseSplitSharesOnOrderCancel(String hotelId, String orderId, String chairId) {
        jdbc.update("""
                UPDATE chair_split_unit_claim
                   SET status = 'RELEASED'
                 WHERE hotel_id = ? AND order_id = ? AND status = 'CLAIMED'
                """, hotelId, orderId);
        jdbc.update("""
                UPDATE chair_split_unit_claim
                   SET status = 'CANCELLED'
                 WHERE hotel_id = ? AND order_id = ? AND status = 'PAID'
                """, hotelId, orderId);
        jdbc.update("""
                UPDATE customer_payment_group g
                   SET status = 'CANCELLED', updated_at = clock_timestamp()
                 WHERE g.hotel_id = ?
                   AND g.status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                   AND (
                       EXISTS (
                           SELECT 1 FROM customer_payment_group_order go
                            WHERE go.hotel_id = g.hotel_id AND go.payment_group_id = g.id AND go.order_id = ?
                       )
                       OR (? IS NOT NULL AND g.chair_id = ? AND g.split_session_id IS NOT NULL)
                   )
                """, hotelId, orderId, chairId, chairId);
        jdbc.update("""
                UPDATE pos_order
                   SET active_customer_payment_id = NULL,
                       active_customer_payment_expires_at = NULL
                 WHERE hotel_id = ? AND id = ? AND active_customer_payment_id IS NOT NULL
                """, hotelId, orderId);
        if (chairId != null && !chairId.isBlank()) {
            Integer activeChairOrders = jdbc.queryForObject("""
                    SELECT COUNT(*) FROM pos_order
                     WHERE hotel_id = ? AND chair_id = ?
                       AND status <> 'CANCELLED' AND vacated_at IS NULL
                    """, Integer.class, hotelId, chairId);
            if (activeChairOrders != null && activeChairOrders == 0) {
                jdbc.update("""
                        UPDATE chair_split_session
                           SET status = 'CANCELLED',
                               split_join_token_hash = NULL,
                               updated_at = NOW()
                         WHERE hotel_id = ? AND chair_id = ? AND status IN ('OPEN', 'PARTIALLY_PAID')
                        """, hotelId, chairId);
            }
        }
    }

    private void cancelSplitClaimsForOrderItem(String hotelId, String orderId, String itemId, String chairId) {
        List<String> impactedPendingGroups = jdbc.queryForList("""
                SELECT DISTINCT uc.payment_group_id
                  FROM chair_split_unit_claim uc
                  JOIN customer_payment_group g
                    ON g.hotel_id = uc.hotel_id AND g.id = uc.payment_group_id
                 WHERE uc.hotel_id = ? AND uc.order_id = ? AND uc.order_item_id = ?
                   AND uc.status = 'CLAIMED'
                   AND g.status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                """, String.class, hotelId, orderId, itemId);
        jdbc.update("""
                UPDATE chair_split_unit_claim
                   SET status = CASE WHEN status = 'CLAIMED' THEN 'RELEASED' ELSE 'CANCELLED' END
                 WHERE hotel_id = ? AND order_id = ? AND order_item_id = ?
                   AND status IN ('CLAIMED', 'PAID')
                """, hotelId, orderId, itemId);
        for (String groupId : impactedPendingGroups) {
            cancelPendingSplitGroup(hotelId, groupId);
        }
        if (chairId != null && !chairId.isBlank()) {
            jdbc.update("""
                    UPDATE customer_payment_group g
                       SET status = 'CANCELLED', updated_at = clock_timestamp()
                     WHERE g.hotel_id = ? AND g.chair_id = ?
                       AND g.split_session_id IS NOT NULL
                       AND g.status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                       AND g.amount_paise > COALESCE((
                           SELECT SUM(GREATEST(0, ROUND((o.grand_total - COALESCE((
                               SELECT SUM(p.amount) FROM payment p
                                WHERE p.hotel_id = o.hotel_id AND p.order_id = o.id AND p.refund_status = 'NONE'
                           ), 0) - COALESCE(o.write_off_amount, 0)) * 100)))
                             FROM pos_order o
                            WHERE o.hotel_id = g.hotel_id AND o.chair_id = g.chair_id
                              AND o.status <> 'CANCELLED' AND o.vacated_at IS NULL
                       ), 0)
                    """, hotelId, chairId);
        }
    }

    private void cancelPendingSplitGroup(String hotelId, String groupId) {
        jdbc.update("""
                UPDATE customer_payment_group
                   SET status = 'CANCELLED', updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ?
                   AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                """, hotelId, groupId);
        jdbc.update("""
                UPDATE chair_split_unit_claim
                   SET status = 'RELEASED'
                 WHERE hotel_id = ? AND payment_group_id = ? AND status = 'CLAIMED'
                """, hotelId, groupId);
        jdbc.update("""
                UPDATE pos_order
                   SET active_customer_payment_id = NULL,
                       active_customer_payment_expires_at = NULL
                 WHERE hotel_id = ? AND active_customer_payment_id = ?
                """, hotelId, groupId);
    }

    private void reconcilePartialSplitAfterItemCancel(String hotelId, String userId, Order order,
            BigDecimal paidTotal, String reason) {
        if (paidTotal == null || paidTotal.signum() <= 0) return;
        BigDecimal writeOff = order.getWriteOffAmount() != null ? order.getWriteOffAmount() : BigDecimal.ZERO.setScale(2);
        BigDecimal settledTotal = paidTotal.add(writeOff);
        if (settledTotal.compareTo(order.getGrandTotal()) >= 0) {
            order.setPaymentStatus(PaymentStatus.PAID);
            if ("SERVED".equalsIgnoreCase(order.getKitchenStatus())) {
                order.complete();
            }
            orders.save(order);
            saveReceipt(hotelId, order, userId);
            closeOpenBillSettlementCallsIfSettled(hotelId, order, userId);
            settleSplitSessionIfChairFullyPaid(hotelId, order.getChairId());
            if (paidTotal.compareTo(order.getGrandTotal()) > 0 && order.getChairId() != null) {
                long overpaidPaise = paidTotal.subtract(order.getGrandTotal()).movePointRight(2).longValueExact();
                refundOrCreditSplitOverpayment(hotelId, userId, order, overpaidPaise, reason);
            }
        }
    }

    /**
     * Automatically refunds online gateway overpayment after item cancellation when a captured
     * gateway payment exists, and credits any remaining non-gateway balance (e.g. cash) on the
     * split session (Scenario 1.8).
     */
    private void refundOrCreditSplitOverpayment(String hotelId, String userId, Order order,
            long overpaidPaise, String reason) {
        if (overpaidPaise <= 0 || order.getChairId() == null) return;
        long remainingToRefund = overpaidPaise;
        if (gatewayRefund != null) {
            List<Payment> captured = payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(
                            hotelId, order.getId()).stream()
                    .filter(p -> p.getRefundStatus() == RefundStatus.NONE)
                    .toList();
            Instant now = Instant.now();
            for (Payment payment : captured) {
                if (remainingToRefund <= 0) break;
                if (payment.getMethod() == PaymentMethod.CASH || payment.getReferenceNo() == null) continue;
                String ref = payment.getReferenceNo().trim();
                if (!ref.startsWith("pay_") && !ref.startsWith("dev_pay_") && !ref.startsWith("devpay_")) continue;
                long paymentPaise = payment.getAmount().movePointRight(2).longValueExact();
                long refundPaise = Math.min(remainingToRefund, paymentPaise);
                if (refundPaise <= 0) continue;
                GatewayRefundPort.RefundOutcome outcome = gatewayRefund.refund(
                        hotelId, ref, refundPaise, order.getId(),
                        "item_cancelled_overpay:" + (reason == null ? "" : reason));
                if (outcome != null && outcome.succeeded()) {
                    remainingToRefund -= refundPaise;
                    if (refundPaise == paymentPaise) {
                        payment.markRefunded(now);
                        payments.save(payment);
                    }
                    audit.record(hotelId, userId, "SPLIT_AUTO_REFUND", "Payment", payment.getId().toString(),
                            payment.getAmount().toPlainString(), "refundPaise=" + refundPaise + " ref=" + outcome.refundId());
                }
            }
        }
        if (remainingToRefund > 0) {
            addSplitOverpaidCredit(hotelId, userId, order.getId(), order.getChairId(), remainingToRefund);
        }
    }

    private void addSplitOverpaidCredit(String hotelId, String userId, String orderId, String chairId,
            long overpaidPaise) {
        if (overpaidPaise <= 0 || chairId == null) return;
        jdbc.update("""
                UPDATE chair_split_session
                   SET overpaid_credit_paise = overpaid_credit_paise + ?,
                       updated_at = NOW()
                 WHERE hotel_id = ? AND chair_id = ? AND status IN ('OPEN', 'PARTIALLY_PAID', 'SETTLED')
                """, overpaidPaise, hotelId, chairId);
        audit.record(hotelId, userId, "SPLIT_OVERPAID_CREDIT", "Order", orderId, null,
                "overpaidPaise=" + overpaidPaise);
    }

    private void settleSplitSessionIfChairFullyPaid(String hotelId, String chairId) {
        if (chairId == null || chairId.isBlank()) return;
        Integer unpaidOrders = jdbc.queryForObject("""
                SELECT COUNT(*) FROM pos_order
                 WHERE hotel_id = ? AND chair_id = ?
                   AND status <> 'CANCELLED' AND vacated_at IS NULL
                   AND payment_status <> 'PAID'
                """, Integer.class, hotelId, chairId);
        if (unpaidOrders != null && unpaidOrders == 0) {
            jdbc.update("""
                    UPDATE chair_split_unit_claim uc
                       SET status = 'RELEASED'
                     WHERE uc.hotel_id = ? AND uc.status = 'CLAIMED'
                       AND EXISTS (
                           SELECT 1 FROM chair_split_session s
                            WHERE s.hotel_id = uc.hotel_id AND s.id = uc.split_session_id AND s.chair_id = ?
                       )
                    """, hotelId, chairId);
            jdbc.update("""
                    UPDATE chair_split_session
                       SET status = 'SETTLED', updated_at = NOW()
                     WHERE hotel_id = ? AND chair_id = ? AND status IN ('OPEN', 'PARTIALLY_PAID')
                    """, hotelId, chairId);
        }
    }

    public record ChairRemainingSettlementView(String chairCode, int settledOrders, BigDecimal settledAmount,
            boolean writeOff, String method) { }
    private record PaymentSummary(String paymentMethod, List<String> paymentMethods, boolean openCashDrawer) { }
}
