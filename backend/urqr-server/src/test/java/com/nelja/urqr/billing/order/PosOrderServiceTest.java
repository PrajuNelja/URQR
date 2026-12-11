package com.nelja.urqr.billing.order;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.billing.catalog.category.MenuCategory;
import com.nelja.urqr.billing.catalog.category.MenuCategoryRepository;
import com.nelja.urqr.billing.catalog.item.MenuItem;
import com.nelja.urqr.billing.catalog.item.MenuItemRepository;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.billing.payment.Payment;
import com.nelja.urqr.billing.payment.PaymentMethod;
import com.nelja.urqr.billing.payment.PaymentRepository;
import com.nelja.urqr.billing.receipt.ReceiptRepository;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class PosOrderServiceTest {

    private static final String HOTEL_ID = UUID.randomUUID().toString();
    private static final String USER_ID = "MGRGRA01";
    private static final String CATEGORY_ID = "CATGRA001";
    private static final String ITEM_ID = "MAIGRA0001";

    @Mock private OrderRepository orders;
    @Mock private OrderItemRepository lines;
    @Mock private MenuItemRepository menu;
    @Mock private MenuCategoryRepository categories;
    @Mock private PaymentRepository payments;
    @Mock private ReceiptRepository receipts;
    @Mock private HotelRepository hotels;
    @Mock private AuditService audit;
    @Mock private OutboxWriter outbox;
    @Mock private JdbcTemplate jdbc;
    @Mock private BusinessIdGenerator ids;

    @InjectMocks private PosOrderService service;

    private Hotel activeHotel;
    private MenuItem menuItem;
    private MenuCategory menuCategory;

    @BeforeEach
    void setUp() {
        activeHotel = mock(Hotel.class);
        lenient().when(activeHotel.getCurrencyCode()).thenReturn("INR");
        lenient().when(activeHotel.getName()).thenReturn("Grand Horizon");
        lenient().when(activeHotel.getReceiptDetails()).thenReturn(java.util.Map.of());
        lenient().when(hotels.findByIdAndStatus(HOTEL_ID, "ACTIVE")).thenReturn(Optional.of(activeHotel));

        menuItem = new MenuItem(ITEM_ID, HOTEL_ID, CATEGORY_ID, "Masala Dosa", new BigDecimal("120.00"));
        menuItem.update(CATEGORY_ID, "Masala Dosa", new BigDecimal("120.00"), new BigDecimal("2.50"),
                new BigDecimal("2.50"), BigDecimal.ZERO, BigDecimal.ZERO);

        menuCategory = mock(MenuCategory.class);
        lenient().when(menuCategory.getId()).thenReturn(CATEGORY_ID);
        lenient().when(menuCategory.isActive()).thenReturn(true);
        lenient().when(menu.findAllForOrderUpdate(HOTEL_ID, Set.of(ITEM_ID))).thenReturn(List.of(menuItem));
        lenient().when(categories.findAllActiveForOrderUpdate(HOTEL_ID, Set.of(CATEGORY_ID)))
                .thenReturn(List.of(menuCategory));

        lenient().when(orders.save(any(Order.class))).thenAnswer(invocation -> {
            Order o = invocation.getArgument(0);
            if (o.getId() == null) {
                ReflectionTestUtils.setField(o, "id", "GRA202611280001");
            }
            return o;
        });

        lenient().when(outbox.enqueue(eq(HOTEL_ID), any(), any(), any(), any())).thenReturn(UUID.randomUUID());
        lenient().when(ids.nextOrderId(HOTEL_ID)).thenReturn("GRA202611280001");
        lenient().when(ids.nextOrderItemId("GRA202611280001")).thenReturn("OIGRA202611280001001");
        lenient().when(ids.nextPaymentId(eq(HOTEL_ID), any())).thenReturn("CASHGRA20261128001");
        lenient().when(payments.save(any(Payment.class))).thenAnswer(invocation -> invocation.getArgument(0));
        lenient().when(ids.nextReceiptId(HOTEL_ID)).thenReturn("RPTGRA20261128001");
    }

    @Test
    void createOrderCalculatesTotalsAndPersistsSuccessfully() {
        when(menu.findAllForOrderUpdate(HOTEL_ID, Set.of(ITEM_ID))).thenReturn(List.of(menuItem));
        when(categories.findAllActiveForOrderUpdate(HOTEL_ID, Set.of(CATEGORY_ID))).thenReturn(List.of(menuCategory));

        OrderItem lineItem = new OrderItem("OIGRA202611280001001", HOTEL_ID, "GRA202611280001", ITEM_ID, "Masala Dosa",
                new BigDecimal("120.00"), 2, BigDecimal.ZERO, new BigDecimal("6.00"),
                new BigDecimal("6.00"), BigDecimal.ZERO, new BigDecimal("252.00"));
        when(lines.findAllByHotelIdAndOrderIdOrderById(eq(HOTEL_ID), any())).thenReturn(List.of(lineItem));

        List<PosOrderService.LineInput> inputs = List.of(new PosOrderService.LineInput(ITEM_ID, 2));

        PosOrderService.OrderView view = service.create(HOTEL_ID, USER_ID, inputs, List.of());

        assertNotNull(view);
        assertEquals(OrderStatus.OPEN, view.status());
        assertNull(view.paymentMethod());
        assertEquals(new BigDecimal("240.00"), view.subtotal());
        assertEquals(new BigDecimal("12.00"), view.taxTotal());
        assertEquals(new BigDecimal("252.00"), view.grandTotal());
        verify(audit).record(eq(HOTEL_ID), eq(USER_ID), eq("ORDER_CREATED"), eq("Order"), any(), any(), any());
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_CREATED"), eq("Order"), any(), any());
        verify(jdbc).update(contains("SET order_type"), eq("DINE_IN"), eq("GRA202611280001"), eq(HOTEL_ID));
        verify(menu).findAllForOrderUpdate(HOTEL_ID, Set.of(ITEM_ID));
        verify(categories).findAllActiveForOrderUpdate(HOTEL_ID, Set.of(CATEGORY_ID));
    }

    @Test
    void posCreateCanAttachAnActiveDiningTableAndKeepsPosSource() {
        when(jdbc.query(contains("FROM dining_table"), org.mockito.ArgumentMatchers.<RowMapper<String>>any(),
                eq(HOTEL_ID), eq("T1"))).thenReturn(List.of("TABLE-1"));
        when(menu.findAllForOrderUpdate(HOTEL_ID, Set.of(ITEM_ID))).thenReturn(List.of(menuItem));
        when(categories.findAllActiveForOrderUpdate(HOTEL_ID, Set.of(CATEGORY_ID))).thenReturn(List.of(menuCategory));
        when(lines.findAllByHotelIdAndOrderIdOrderById(HOTEL_ID, "GRA202611280001")).thenReturn(List.of());

        PosOrderService.OrderView view = service.create(HOTEL_ID, USER_ID,
                List.of(new PosOrderService.LineInput(ITEM_ID, 1)), List.of(), " T1 ", "DINE_IN");

        assertEquals("TABLE-1", view.tableId());
        assertEquals("T1", view.tableCode());
        assertEquals("POS", view.orderSource());
        assertEquals("QUEUED", view.kitchenStatus());
    }

    @Test
    void waiterAppendValidatesTableAndPublishesQrTrackingUpdate() {
        String orderId = "GRA202612110001";
        Order qrOrder = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        qrOrder.setOrderSource("QR_CUSTOMER");
        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(qrOrder));
        when(orders.findByIdAndHotelId(orderId, HOTEL_ID)).thenReturn(Optional.of(qrOrder));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);
        when(jdbc.query(contains("FROM dining_table"),
                org.mockito.ArgumentMatchers.<RowMapper<String>>any(), eq(HOTEL_ID), eq("T9")))
                .thenReturn(List.of("TABLE-T9"));
        when(lines.findAllByHotelIdAndOrderIdOrderById(HOTEL_ID, orderId)).thenReturn(List.of());

        PosOrderService.OrderView result = service.update(HOTEL_ID, USER_ID, orderId,
                List.of(new PosOrderService.LineInput(ITEM_ID, 2)), "T9", null);

        assertEquals("TABLE-T9", result.tableId());
        assertEquals("T9", result.tableCode());
        verify(jdbc).update(contains("SET order_type = ?"), eq("DINE_IN"), eq("TABLE-T9"),
                eq(orderId), eq(HOTEL_ID));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<java.util.Map<String, ?>> payload = ArgumentCaptor.forClass(java.util.Map.class);
        verify(outbox).enqueue(eq(HOTEL_ID), eq("CUSTOMER_ORDER_STATUS_CHANGED"), eq("Order"),
                eq(orderId), payload.capture());
        assertEquals("QUEUED", payload.getValue().get("status"));
        assertEquals("UNPAID", payload.getValue().get("paymentStatus"));
    }

    @Test
    void createOrderRejectsEmptyLines() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.create(HOTEL_ID, USER_ID, List.of(), List.of()));
        assertEquals(400, ex.getStatusCode().value());
    }

    @Test
    void createOrderRejectsInvalidQuantity() {
        List<PosOrderService.LineInput> inputs = List.of(new PosOrderService.LineInput(ITEM_ID, 0));
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.create(HOTEL_ID, USER_ID, inputs, List.of()));
        assertEquals(400, ex.getStatusCode().value());
    }

    @Test
    void createOrderRejectsUnavailableMenuItem() {
        menuItem.setAvailable(false);
        when(menu.findAllForOrderUpdate(HOTEL_ID, Set.of(ITEM_ID))).thenReturn(List.of(menuItem));

        List<PosOrderService.LineInput> inputs = List.of(new PosOrderService.LineInput(ITEM_ID, 1));
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.create(HOTEL_ID, USER_ID, inputs, List.of()));
        assertEquals(400, ex.getStatusCode().value());
    }

    @Test
    void createOrderRejectsInactiveCategory() {
        when(menu.findAllForOrderUpdate(HOTEL_ID, Set.of(ITEM_ID))).thenReturn(List.of(menuItem));
        when(categories.findAllActiveForOrderUpdate(HOTEL_ID, Set.of(CATEGORY_ID))).thenReturn(List.of());

        List<PosOrderService.LineInput> inputs = List.of(new PosOrderService.LineInput(ITEM_ID, 1));
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.create(HOTEL_ID, USER_ID, inputs, List.of()));
        assertEquals(400, ex.getStatusCode().value());
    }

    @ParameterizedTest
    @EnumSource(PaymentMethod.class)
    void createOrderWithFullInitialPaymentReturnsSelectedMethod(PaymentMethod method) {
        when(menu.findAllForOrderUpdate(HOTEL_ID, Set.of(ITEM_ID))).thenReturn(List.of(menuItem));
        when(categories.findAllActiveForOrderUpdate(HOTEL_ID, Set.of(CATEGORY_ID))).thenReturn(List.of(menuCategory));

        // 1 item @ 120 + 5% tax (6.00) = 126.00
        List<PosOrderService.LineInput> inputs = List.of(new PosOrderService.LineInput(ITEM_ID, 1));
        List<PosOrderService.PaymentInput> paymentsList = List.of(
                new PosOrderService.PaymentInput(method, new BigDecimal("126.00"), method + "-001"));

        PosOrderService.OrderView view = service.create(HOTEL_ID, USER_ID, inputs, paymentsList);

        assertNotNull(view);
        assertEquals(OrderStatus.COMPLETED, view.status());
        assertEquals(method.name(), view.paymentMethod());
        assertEquals(method == PaymentMethod.CASH, view.openCashDrawer());
        verify(receipts).save(any());
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_PAID"), eq("Order"), any(), any());
    }

    @Test
    void getOrderReturnsPaymentMethodFromRecordedPayment() {
        String orderId = "GRA202611280008";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        Payment cardPayment = new Payment("CARD-PAYMENT-1", HOTEL_ID, orderId, PaymentMethod.CARD,
                new BigDecimal("105.00"), "CARD-REF");
        when(orders.findByIdAndHotelId(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId))
                .thenReturn(List.of(cardPayment));

        PosOrderService.OrderView view = service.get(HOTEL_ID, orderId);

        assertEquals("CARD", view.paymentMethod());
    }

    @Test
    void getOrderReturnsMixedWhenMultipleMethodsWereRecorded() {
        String orderId = "GRA202611280009";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        when(orders.findByIdAndHotelId(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId))
                .thenReturn(List.of(
                        new Payment("CASH-PAYMENT-1", HOTEL_ID, orderId, PaymentMethod.CASH,
                                new BigDecimal("50.00"), "CASH-REF"),
                        new Payment("UPI-PAYMENT-1", HOTEL_ID, orderId, PaymentMethod.UPI,
                                new BigDecimal("55.00"), "UPI-REF")));

        PosOrderService.OrderView view = service.get(HOTEL_ID, orderId);

        assertEquals("MIXED", view.paymentMethod());
    }

    @Test
    void createOrderWithPartialInitialPaymentSetsStatusPartial() {
        when(menu.findAllForOrderUpdate(HOTEL_ID, Set.of(ITEM_ID))).thenReturn(List.of(menuItem));
        when(categories.findAllActiveForOrderUpdate(HOTEL_ID, Set.of(CATEGORY_ID))).thenReturn(List.of(menuCategory));

        List<PosOrderService.LineInput> inputs = List.of(new PosOrderService.LineInput(ITEM_ID, 1));
        List<PosOrderService.PaymentInput> paymentsList = List.of(
                new PosOrderService.PaymentInput(PaymentMethod.UPI, new BigDecimal("50.00"), "UPI-REF"));

        PosOrderService.OrderView view = service.create(HOTEL_ID, USER_ID, inputs, paymentsList);

        assertNotNull(view);
        assertEquals(OrderStatus.OPEN, view.status());
        assertEquals("UPI", view.paymentMethod());
        assertEquals(false, view.openCashDrawer());
    }

    @Test
    void cancelOrderSuccessfullyCancelsOpenUnpaidOrder() {
        String orderId = "GRA202611280001";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);

        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(orders.findByIdAndHotelId(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);

        PosOrderService.OrderView view = service.cancel(HOTEL_ID, USER_ID, orderId, "Customer changed mind", false);

        assertNotNull(view);
        assertEquals(OrderStatus.CANCELLED, order.getStatus());
        assertEquals(RefundStatus.NONE, view.refundStatus());
        assertEquals(BigDecimal.ZERO.setScale(2), view.refundedAmount());
        assertEquals("Customer changed mind", view.cancelReason());
        assertNotNull(view.cancelledAt());
        verify(orders).save(order);
        verify(audit).record(eq(HOTEL_ID), eq(USER_ID), eq("ORDER_CANCELLED"), eq("Order"), eq(orderId.toString()), any(), any());
        org.mockito.ArgumentCaptor<java.util.Map<String, ?>> payloadCaptor =
                org.mockito.ArgumentCaptor.forClass(java.util.Map.class);
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_STATUS_CHANGED"), eq("Order"), eq(orderId),
                payloadCaptor.capture());
        assertEquals(orderId, payloadCaptor.getValue().get("orderId"));
        assertEquals("CANCELLED", payloadCaptor.getValue().get("status"));
        assertEquals("Customer changed mind", payloadCaptor.getValue().get("reason"));
    }

    @Test
    void cancellingQrOrderNotifiesTheCustomerTrackingChannel() {
        String orderId = "GRA202612090001";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        order.setOrderSource("QR_CUSTOMER");
        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(orders.findByIdAndHotelId(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);

        service.cancel(HOTEL_ID, USER_ID, orderId, "Guest cancelled", false);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<java.util.Map<String, ?>> payload = ArgumentCaptor.forClass(java.util.Map.class);
        verify(outbox).enqueue(eq(HOTEL_ID), eq("CUSTOMER_ORDER_STATUS_CHANGED"), eq("Order"),
                eq(orderId), payload.capture());
        assertEquals("CANCELLED", payload.getValue().get("status"));
        assertEquals("CANCELLED", payload.getValue().get("kitchenStatus"));
    }

    @Test
    void cancelOrderRejectsAlreadyCancelledOrderWithConflict() {
        String orderId = "GRA202611280007";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.cancel("First cancellation");
        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.cancel(HOTEL_ID, USER_ID, orderId, "Second cancellation", false));

        assertEquals(409, ex.getStatusCode().value());
        verify(outbox, org.mockito.Mockito.never()).enqueue(any(), any(), any(), any(), any());
    }

    @Test
    void cancelOrderRejectsCompletedOrderWithConflict() {
        String orderId = "GRA202611280008";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.complete();
        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId)).thenReturn(List.of());
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.cancel(HOTEL_ID, USER_ID, orderId, "Cancel completed order", false));

        assertEquals(409, ex.getStatusCode().value());
        verify(outbox, org.mockito.Mockito.never()).enqueue(any(), any(), any(), any(), any());
    }

    @Test
    void cancelOrderRequiresManagerConfirmationWhenPaymentsWereRecorded() {
        String orderId = "GRA202611280002";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("5.00"), new BigDecimal("105.00"));
        order.setPaymentStatus(PaymentStatus.PARTIAL);
        Payment payment = new Payment("PAY-" + orderId, HOTEL_ID, orderId, PaymentMethod.UPI,
                new BigDecimal("50.00"), "UPI-REF");

        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId))
                .thenReturn(List.of(payment));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(new BigDecimal("50.00"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.cancel(HOTEL_ID, USER_ID, orderId, "Cancel request", false));
        assertEquals(400, ex.getStatusCode().value());
        assertEquals(RefundStatus.NONE, payment.getRefundStatus());
        verify(orders, org.mockito.Mockito.never()).save(order);
        verify(outbox, org.mockito.Mockito.never()).enqueue(any(), any(), any(), any(), any());
    }

    @Test
    void cancelOrderRefundsEveryRecordedPaymentForAPartiallyPaidOrder() {
        String orderId = "GRA202611280009";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("5.00"), new BigDecimal("105.00"));
        order.setPaymentStatus(PaymentStatus.PARTIAL);
        Payment cash = new Payment("PAY-CASH-" + orderId, HOTEL_ID, orderId, PaymentMethod.CASH,
                new BigDecimal("20.00"), "CASH-REF");
        Payment upi = new Payment("PAY-UPI-" + orderId, HOTEL_ID, orderId, PaymentMethod.UPI,
                new BigDecimal("30.00"), "UPI-REF");
        List<Payment> paymentRows = List.of(cash, upi);

        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(orders.findByIdAndHotelId(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId))
                .thenReturn(paymentRows);
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(new BigDecimal("50.00"));

        PosOrderService.OrderView view = service.cancel(
                HOTEL_ID, USER_ID, orderId, "Guest left after partial payment", true);

        assertEquals(OrderStatus.CANCELLED, view.status());
        assertEquals(PaymentStatus.PARTIAL, view.paymentStatus());
        assertEquals(RefundStatus.REFUNDED, view.refundStatus());
        assertEquals(new BigDecimal("50.00"), view.refundedAmount());
        assertEquals(RefundStatus.REFUNDED, cash.getRefundStatus());
        assertEquals(RefundStatus.REFUNDED, upi.getRefundStatus());
        assertEquals(new BigDecimal("20.00"), cash.getAmount());
        assertEquals(new BigDecimal("30.00"), upi.getAmount());
        assertNotNull(cash.getRefundedAt());
        assertEquals(cash.getRefundedAt(), upi.getRefundedAt());
        verify(payments).saveAll(paymentRows);
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_STATUS_CHANGED"), eq("Order"), eq(orderId), any());
    }

    @Test
    void cancelOrderRefundsAllRecordedPaymentsForACompletedPaidOrder() {
        String orderId = "GRA202611280010";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("5.00"), new BigDecimal("105.00"));
        order.setPaymentStatus(PaymentStatus.PAID);
        order.complete();
        Payment card = new Payment("PAY-CARD-" + orderId, HOTEL_ID, orderId, PaymentMethod.CARD,
                new BigDecimal("105.00"), "CARD-REF");
        List<Payment> paymentRows = List.of(card);

        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(orders.findByIdAndHotelId(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId))
                .thenReturn(paymentRows);
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(new BigDecimal("105.00"));

        PosOrderService.OrderView view = service.cancel(
                HOTEL_ID, USER_ID, orderId, "Wrong order paid at counter", true);

        assertEquals(OrderStatus.CANCELLED, view.status());
        assertEquals(PaymentStatus.PAID, view.paymentStatus());
        assertEquals(RefundStatus.REFUNDED, view.refundStatus());
        assertEquals(new BigDecimal("105.00"), view.refundedAmount());
        assertEquals(RefundStatus.REFUNDED, card.getRefundStatus());
        assertEquals(new BigDecimal("105.00"), card.getAmount());
        assertEquals(USER_ID, order.getRefundConfirmedBy());
        assertNotNull(order.getRefundConfirmedAt());
        verify(payments).saveAll(paymentRows);
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_STATUS_CHANGED"), eq("Order"), eq(orderId), any());
    }

    @Test
    void recordPaymentCompletesOrderOnFullBalance() {
        String orderId = "GRA202611280003";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("5.00"), new BigDecimal("105.00"));

        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);
        when(payments.save(any(Payment.class))).thenAnswer(invocation -> {
            Payment p = invocation.getArgument(0);
            ReflectionTestUtils.setField(p, "id", "UPIGRA20261128001");
            return p;
        });

        PosOrderService.PaymentView paymentView = service.recordPayment(HOTEL_ID, USER_ID, orderId,
                PaymentMethod.UPI, new BigDecimal("105.00"), "UPI-REF");

        assertNotNull(paymentView);
        assertEquals(PaymentStatus.PAID, paymentView.paymentStatus());
        assertEquals(false, paymentView.openCashDrawer());
        assertEquals(OrderStatus.COMPLETED, order.getStatus());
        verify(receipts).save(any());
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_PAID"), eq("Order"), eq(orderId), any());
        verify(audit).record(eq(HOTEL_ID), eq(USER_ID), eq("PAYMENT_RECORDED"), eq("Payment"), any(), any(), any());
    }

    @Test
    void settlingQrOrderNotifiesTheCustomerTrackingChannel() {
        String orderId = "GRA202612090002";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        order.setOrderSource("QR_CUSTOMER");
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("5.00"),
                new BigDecimal("105.00"));
        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);
        when(payments.save(any(Payment.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId))
                .thenReturn(List.of(new Payment("PAY-QR", HOTEL_ID, orderId, PaymentMethod.UPI,
                        new BigDecimal("105.00"), "UPI-REF")));

        service.recordPayment(HOTEL_ID, USER_ID, orderId, PaymentMethod.UPI,
                new BigDecimal("105.00"), "UPI-REF");

        @SuppressWarnings("unchecked")
        ArgumentCaptor<java.util.Map<String, ?>> payload = ArgumentCaptor.forClass(java.util.Map.class);
        verify(outbox).enqueue(eq(HOTEL_ID), eq("CUSTOMER_ORDER_STATUS_CHANGED"), eq("Order"),
                eq(orderId), payload.capture());
        assertEquals("QUEUED", payload.getValue().get("status"));
        assertEquals("QUEUED", payload.getValue().get("kitchenStatus"));
        assertEquals("PAID", payload.getValue().get("paymentStatus"));
    }

    @ParameterizedTest
    @EnumSource(PaymentMethod.class)
    void recordPaymentAuditIncludesSelectedMethod(PaymentMethod method) {
        String orderId = "GRA202611280007";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("5.00"), new BigDecimal("105.00"));

        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);
        when(payments.save(any(Payment.class))).thenAnswer(invocation -> {
            Payment payment = invocation.getArgument(0);
            ReflectionTestUtils.setField(payment, "id", method.name() + "-PAYMENT-1");
            return payment;
        });

        service.recordPayment(HOTEL_ID, USER_ID, orderId, method, new BigDecimal("105.00"), "TEST-REF");

        ArgumentCaptor<String> auditValue = ArgumentCaptor.forClass(String.class);
        verify(audit).record(eq(HOTEL_ID), eq(USER_ID), eq("PAYMENT_RECORDED"), eq("Payment"), any(),
                isNull(), auditValue.capture());
        assertEquals(method + " 105.00", auditValue.getValue());
    }

    @Test
    void cardPaymentIsRecordedAndReceiptAndPaidEventCarryMethodAndDrawerFlag() {
        String orderId = "GRA202611280005";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("100.00"));
        Payment card = new Payment("CARDGRA20261128001", HOTEL_ID, orderId, PaymentMethod.CARD,
                new BigDecimal("100.00"), "CARD-REF");
        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);
        when(payments.save(any(Payment.class))).thenAnswer(invocation -> {
            Payment saved = invocation.getArgument(0);
            ReflectionTestUtils.setField(saved, "id", card.getId());
            return saved;
        });
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId))
                .thenReturn(List.of(card));

        PosOrderService.PaymentView paymentView = service.recordPayment(HOTEL_ID, USER_ID, orderId,
                PaymentMethod.CARD, new BigDecimal("100.00"), "CARD-REF");

        assertEquals(PaymentMethod.CARD, paymentView.method());
        assertEquals(false, paymentView.openCashDrawer());
        org.mockito.ArgumentCaptor<com.nelja.urqr.billing.receipt.Receipt> receiptCaptor =
                org.mockito.ArgumentCaptor.forClass(com.nelja.urqr.billing.receipt.Receipt.class);
        verify(receipts).save(receiptCaptor.capture());
        assertEquals("CARD", receiptCaptor.getValue().getSnapshot().get("paymentMethod"));
        assertEquals(false, receiptCaptor.getValue().getSnapshot().get("openCashDrawer"));
        org.mockito.ArgumentCaptor<java.util.Map<String, ?>> payloadCaptor =
                org.mockito.ArgumentCaptor.forClass(java.util.Map.class);
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_PAID"), eq("Order"), eq(orderId), payloadCaptor.capture());
        assertEquals("CARD", payloadCaptor.getValue().get("paymentMethod"));
        assertEquals(false, payloadCaptor.getValue().get("openCashDrawer"));
    }

    @Test
    void cashPaymentResponseRequestsOpeningTheDrawer() {
        String orderId = "GRA202611280006";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("50.00"), BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("50.00"));
        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);
        when(payments.save(any(Payment.class))).thenAnswer(invocation -> {
            Payment saved = invocation.getArgument(0);
            ReflectionTestUtils.setField(saved, "id", "CASHGRA20261128006");
            return saved;
        });

        PosOrderService.PaymentView paymentView = service.recordPayment(HOTEL_ID, USER_ID, orderId,
                PaymentMethod.CASH, new BigDecimal("50.00"), "CASH-REF");

        assertEquals(true, paymentView.openCashDrawer());
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_PAID"), eq("Order"), eq(orderId), any());
    }

    @Test
    void recordPaymentRejectsOverpayment() {
        String orderId = "GRA202611280004";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("5.00"), new BigDecimal("105.00"));

        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(new BigDecimal("100.00"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.recordPayment(HOTEL_ID, USER_ID, orderId, PaymentMethod.CASH,
                        new BigDecimal("10.00"), "REF"));
        assertEquals(400, ex.getStatusCode().value());
    }

    @ParameterizedTest
    @EnumSource(PaymentMethod.class)
    void createWithInitialPaymentRecordsPaymentAuditEntry(PaymentMethod method) {
        when(ids.nextPaymentId(HOTEL_ID, method)).thenReturn(method.name() + "GRA20261128009");
        when(lines.findAllByHotelIdAndOrderIdOrderById(HOTEL_ID, "GRA202611280001")).thenReturn(List.of());

        service.create(HOTEL_ID, USER_ID,
                List.of(new PosOrderService.LineInput(ITEM_ID, 1)),
                List.of(new PosOrderService.PaymentInput(method, new BigDecimal("126.00"), "INIT-REF")));

        ArgumentCaptor<String> auditValue = ArgumentCaptor.forClass(String.class);
        verify(audit).record(eq(HOTEL_ID), eq(USER_ID), eq("PAYMENT_RECORDED"), eq("Payment"),
                eq(method.name() + "GRA20261128009"), isNull(), auditValue.capture());
        assertEquals(method + " 126.00", auditValue.getValue());
    }

    @Test
    void upiPaymentIsRecordedAndReceiptAndPaidEventCarryMethodAndDrawerFalse() {
        String orderId = "GRA202611280007";
        Order order = new Order(orderId, HOTEL_ID, USER_ID, "ORD-" + orderId);
        ReflectionTestUtils.setField(order, "id", orderId);
        order.setTotals(new BigDecimal("100.00"), BigDecimal.ZERO, BigDecimal.ZERO, new BigDecimal("100.00"));
        Payment upi = new Payment("UPIGRA20261128001", HOTEL_ID, orderId, PaymentMethod.UPI,
                new BigDecimal("100.00"), "UPI-REF");
        when(orders.findForUpdate(orderId, HOTEL_ID)).thenReturn(Optional.of(order));
        when(payments.sumAmount(HOTEL_ID, orderId)).thenReturn(BigDecimal.ZERO);
        when(payments.save(any(Payment.class))).thenAnswer(invocation -> {
            Payment saved = invocation.getArgument(0);
            ReflectionTestUtils.setField(saved, "id", upi.getId());
            return saved;
        });
        when(payments.findAllByHotelIdAndOrderIdOrderByCreatedAtAscIdAsc(HOTEL_ID, orderId))
                .thenReturn(List.of(upi));

        PosOrderService.PaymentView paymentView = service.recordPayment(HOTEL_ID, USER_ID, orderId,
                PaymentMethod.UPI, new BigDecimal("100.00"), "UPI-REF");

        assertEquals(PaymentMethod.UPI, paymentView.method());
        assertEquals(false, paymentView.openCashDrawer());
        org.mockito.ArgumentCaptor<com.nelja.urqr.billing.receipt.Receipt> receiptCaptor =
                org.mockito.ArgumentCaptor.forClass(com.nelja.urqr.billing.receipt.Receipt.class);
        verify(receipts).save(receiptCaptor.capture());
        assertEquals("UPI", receiptCaptor.getValue().getSnapshot().get("paymentMethod"));
        assertEquals(false, receiptCaptor.getValue().getSnapshot().get("openCashDrawer"));
        @SuppressWarnings("unchecked")
        org.mockito.ArgumentCaptor<java.util.Map<String, ?>> payloadCaptor =
                org.mockito.ArgumentCaptor.forClass(java.util.Map.class);
        verify(outbox).enqueue(eq(HOTEL_ID), eq("ORDER_PAID"), eq("Order"), eq(orderId), payloadCaptor.capture());
        assertEquals("UPI", payloadCaptor.getValue().get("paymentMethod"));
        assertEquals(false, payloadCaptor.getValue().get("openCashDrawer"));
    }
}
