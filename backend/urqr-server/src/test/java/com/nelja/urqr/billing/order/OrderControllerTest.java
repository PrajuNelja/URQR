package com.nelja.urqr.billing.order;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.auth.security.TableOrderingFeature;
import com.nelja.urqr.billing.payment.PaymentMethod;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.security.oauth2.jwt.Jwt;

@ExtendWith(MockitoExtension.class)
class OrderControllerTest {

    private static final String HOTEL_ID = UUID.randomUUID().toString();
    private static final String USER_ID = "MGRGRA01";
    private static final String ORDER_ID = "GRA202611280001";
    private static final String ITEM_ID = "MAIGRA0001";

    @Mock private PosOrderService service;
    @Mock private CurrentHotel tenant;
    @Mock private TableOrderingFeature tableOrdering;

    @InjectMocks private OrderController controller;

    private Jwt jwt;
    private PosOrderService.OrderView orderView;

    @BeforeEach
    void setUp() {
        jwt = Jwt.withTokenValue("mock-jwt-token")
                .header("alg", "none")
                .claim("sub", "cashier")
                .build();

        orderView = new PosOrderService.OrderView(ORDER_ID, "ORD-" + ORDER_ID, OrderStatus.OPEN,
                PaymentStatus.UNPAID, null, new BigDecimal("100.00"), BigDecimal.ZERO, new BigDecimal("5.00"),
                new BigDecimal("105.00"), USER_ID, null, null, Instant.now(), Instant.now(), UUID.randomUUID(),
                List.of(new PosOrderService.LineView("OIGRA001", ITEM_ID, "Coffee", new BigDecimal("100.00"),
                        1, BigDecimal.ZERO, new BigDecimal("2.50"), new BigDecimal("2.50"), BigDecimal.ZERO,
                        new BigDecimal("105.00"))), false, RefundStatus.NONE, BigDecimal.ZERO);
    }

    @Test
    void createDelegatesToServiceWithTenantHotelAndUser() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn(USER_ID);
        when(tenant.role(jwt)).thenReturn("MANAGER");
        when(service.create(eq(HOTEL_ID), eq(USER_ID), any(), any(), eq(null), eq("DINE_IN"), eq("HTLA1"),
                eq("MANAGER")))
                .thenReturn(orderView);

        OrderController.OrderRequest request = new OrderController.OrderRequest(
                List.of(new OrderController.LineRequest(ITEM_ID, 1)),
                List.of(new OrderController.PaymentRequest(PaymentMethod.CASH, new BigDecimal("105.00"), "CASH-1")),
                null, "DINE_IN", "HTLA1"
        );

        PosOrderService.OrderView result = controller.create("checkout-test-key", jwt, request);

        assertNotNull(result);
        assertEquals(ORDER_ID, result.id());
        assertEquals("ORD-" + ORDER_ID, result.orderNumber());
        verify(service).create(eq(HOTEL_ID), eq(USER_ID), any(), any(), eq(null), eq("DINE_IN"), eq("HTLA1"),
                eq("MANAGER"));
    }

    @Test
    void getDelegatesToServiceWithTenantHotel() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(service.get(HOTEL_ID, ORDER_ID)).thenReturn(orderView);

        PosOrderService.OrderView result = controller.get(jwt, ORDER_ID);

        assertNotNull(result);
        assertEquals(ORDER_ID, result.id());
        verify(service).get(HOTEL_ID, ORDER_ID);
    }

    @Test
    void listDelegatesToServiceWithStatusAndDateRange() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        Page<PosOrderService.OrderView> page = new PageImpl<>(List.of(orderView));
        when(service.list(eq(HOTEL_ID), eq(OrderStatus.OPEN), any(), any(), any())).thenReturn(page);

        Instant from = Instant.now().minusSeconds(3600);
        Instant to = Instant.now();
        Page<PosOrderService.OrderView> result = controller.list(jwt, OrderStatus.OPEN, from, to, PageRequest.of(0, 10));

        assertNotNull(result);
        assertEquals(1, result.getTotalElements());
        verify(service).list(eq(HOTEL_ID), eq(OrderStatus.OPEN), eq(from), eq(to), any());
    }

    @Test
    void updateDelegatesToServiceWithTenantHotelAndUser() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn(USER_ID);
        when(tenant.role(jwt)).thenReturn("MANAGER");
        when(service.update(eq(HOTEL_ID), eq(USER_ID), eq("MANAGER"), eq(ORDER_ID), any(), eq(null), eq(null)))
                .thenReturn(orderView);

        OrderController.OrderRequest request = new OrderController.OrderRequest(
                List.of(new OrderController.LineRequest(ITEM_ID, 2))
        );

        PosOrderService.OrderView result = controller.update(jwt, ORDER_ID, request);

        assertNotNull(result);
        verify(service).update(eq(HOTEL_ID), eq(USER_ID), eq("MANAGER"), eq(ORDER_ID), any(), eq(null), eq(null));
    }

    @Test
    void orderCreateAndAppendEndpointsAllowWaitersWhileCancelRemainsManagerOnly() throws NoSuchMethodException {
        assertEquals("hasAnyRole('MANAGER','CASHIER','WAITER')",
                OrderController.class.getAnnotation(org.springframework.security.access.prepost.PreAuthorize.class)
                        .value());
        var cancel = OrderController.class.getMethod("cancel", Jwt.class, String.class,
                OrderController.CancelRequest.class);
        assertEquals("hasAnyRole('MANAGER','WAITER')",
                cancel.getAnnotation(org.springframework.security.access.prepost.PreAuthorize.class).value());
        var list = OrderController.class.getMethod("list", Jwt.class, OrderStatus.class,
                Instant.class, Instant.class, Pageable.class);
        assertEquals("hasAnyRole('MANAGER','CASHIER','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')",
                list.getAnnotation(org.springframework.security.access.prepost.PreAuthorize.class).value());
    }

    @Test
    void cancelDelegatesToServiceWithReason() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn(USER_ID);
        when(service.cancel(HOTEL_ID, USER_ID, ORDER_ID, "Customer request", false)).thenReturn(orderView);

        OrderController.CancelRequest cancelRequest = new OrderController.CancelRequest("Customer request");
        PosOrderService.OrderView result = controller.cancel(jwt, ORDER_ID, cancelRequest);

        assertNotNull(result);
        verify(service).cancel(HOTEL_ID, USER_ID, ORDER_ID, "Customer request", false);
    }

    @Test
    void cancelDelegatesExplicitNoRefundToSixArgServiceMethod() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn(USER_ID);
        when(service.cancel(HOTEL_ID, USER_ID, ORDER_ID, "No refund policy", false, true)).thenReturn(orderView);

        OrderController.CancelRequest cancelRequest = new OrderController.CancelRequest("No refund policy", false, true);
        PosOrderService.OrderView result = controller.cancel(jwt, ORDER_ID, cancelRequest);

        assertNotNull(result);
        verify(service).cancel(HOTEL_ID, USER_ID, ORDER_ID, "No refund policy", false, true);
    }

    @Test
    void billDelegatesToService() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(service.bill(HOTEL_ID, ORDER_ID)).thenReturn(orderView);

        PosOrderService.OrderView result = controller.bill(jwt, ORDER_ID);

        assertNotNull(result);
        verify(service).bill(HOTEL_ID, ORDER_ID);
    }

    @Test
    void cancelAllowsManagerAndWaiterRoles() throws NoSuchMethodException {
        var method = OrderController.class.getMethod("cancel", Jwt.class, String.class, OrderController.CancelRequest.class);
        var preAuthorize = method.getAnnotation(org.springframework.security.access.prepost.PreAuthorize.class);
        assertNotNull(preAuthorize);
        assertEquals("hasAnyRole('MANAGER','WAITER')", preAuthorize.value());
    }
}
