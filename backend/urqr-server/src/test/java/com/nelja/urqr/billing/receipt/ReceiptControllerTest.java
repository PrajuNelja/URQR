package com.nelja.urqr.billing.receipt;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.billing.order.OrderStatus;
import com.nelja.urqr.billing.order.PaymentStatus;
import com.nelja.urqr.billing.order.PosOrderService;
import com.nelja.urqr.billing.order.RefundStatus;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.oauth2.jwt.Jwt;

@ExtendWith(MockitoExtension.class)
class ReceiptControllerTest {

    @Mock private PosOrderService service;
    @Mock private CurrentHotel tenant;
    @InjectMocks private ReceiptController controller;

    @Test
    void receiptResponseIncludesTenderMethodAndCashDrawerFlag() {
        String hotelId = "HOTEL001";
        String orderId = "ORDER001";
        Jwt jwt = Jwt.withTokenValue("test-token").header("alg", "none").claim("sub", "cashier").build();
        Receipt receipt = new Receipt("RECEIPT001", hotelId, orderId, "RCP001",
                Map.of("grandTotal", 42.00, "paymentMethod", "CASH", "openCashDrawer", true));
        when(tenant.hotelId(jwt)).thenReturn(hotelId);
        when(service.receiptForOrder(hotelId, orderId)).thenReturn(receipt);
        when(service.get(hotelId, orderId)).thenReturn(orderView(orderId, "CASH", true));

        ReceiptController.ReceiptView response = controller.forOrder(jwt, orderId);

        assertEquals("CASH", response.paymentMethod());
        assertEquals(true, response.openCashDrawer());
        assertEquals(Instant.class, response.createdAt().getClass());
    }

    @Test
    void receiptByOrderIncludesCancelledOrderStatus() {
        String hotelId = "HOTEL001";
        String orderId = "ORDER-CANCELLED";
        Jwt jwt = Jwt.withTokenValue("test-token").header("alg", "none").claim("sub", "manager").build();
        Receipt receipt = new Receipt("RECEIPT-CANCELLED", hotelId, orderId, "RCP-CANCELLED",
                Map.of("grandTotal", 42.00, "paymentMethod", "CASH", "openCashDrawer", true));
        when(tenant.hotelId(jwt)).thenReturn(hotelId);
        when(service.receiptForOrder(hotelId, orderId)).thenReturn(receipt);
        when(service.get(hotelId, orderId)).thenReturn(cancelledOrderView(orderId));

        ReceiptController.ReceiptView response = controller.forOrder(jwt, orderId);

        assertEquals(OrderStatus.CANCELLED, response.orderStatus());
        assertEquals(RefundStatus.REFUNDED, response.refundStatus());
        assertEquals(new BigDecimal("42.00"), response.refundedAmount());
    }

    @Test
    void receiptByNumberIncludesCancelledOrderStatus() {
        String hotelId = "HOTEL001";
        String orderId = "ORDER-CANCELLED-BY-NUMBER";
        String receiptNumber = "RCP-CANCELLED-BY-NUMBER";
        Jwt jwt = Jwt.withTokenValue("test-token").header("alg", "none").claim("sub", "manager").build();
        Receipt receipt = new Receipt("RECEIPT-CANCELLED-2", hotelId, orderId, receiptNumber,
                Map.of("grandTotal", 42.00, "paymentMethod", "CASH", "openCashDrawer", true));
        when(tenant.hotelId(jwt)).thenReturn(hotelId);
        when(service.receiptByNumber(hotelId, receiptNumber)).thenReturn(receipt);
        when(service.get(hotelId, orderId)).thenReturn(cancelledOrderView(orderId));

        ReceiptController.ReceiptView response = controller.byNumber(jwt, receiptNumber);

        assertEquals(OrderStatus.CANCELLED, response.orderStatus());
        assertEquals(RefundStatus.REFUNDED, response.refundStatus());
        assertEquals(new BigDecimal("42.00"), response.refundedAmount());
    }

    @ParameterizedTest
    @CsvSource({"CASH, true", "UPI, false", "CARD, false"})
    void receiptResponseIncludesPaymentMethodAndDrawerFlagForAllMethods(String method, boolean expectedDrawer) {
        String hotelId = "HOTEL001";
        String orderId = "ORDER002";
        Jwt jwt = Jwt.withTokenValue("test-token").header("alg", "none").claim("sub", "cashier").build();
        Receipt receipt = new Receipt("RECEIPT002", hotelId, orderId, "RCP002",
                Map.of("grandTotal", 99.00, "paymentMethod", method, "openCashDrawer", expectedDrawer));
        when(tenant.hotelId(jwt)).thenReturn(hotelId);
        when(service.receiptForOrder(hotelId, orderId)).thenReturn(receipt);
        when(service.get(hotelId, orderId)).thenReturn(orderView(orderId, method, expectedDrawer));

        ReceiptController.ReceiptView response = controller.forOrder(jwt, orderId);

        assertEquals(method, response.paymentMethod());
        assertEquals(expectedDrawer, response.openCashDrawer());
    }

    private static PosOrderService.OrderView orderView(String orderId, String method, boolean drawer) {
        return new PosOrderService.OrderView(orderId, "ORD-" + orderId, OrderStatus.COMPLETED,
                PaymentStatus.PAID, method, new BigDecimal("40.00"), BigDecimal.ZERO, new BigDecimal("2.00"),
                new BigDecimal("42.00"), "MANAGER1", null, null, Instant.now(), Instant.now(), null,
                List.of(), drawer, RefundStatus.NONE, BigDecimal.ZERO.setScale(2));
    }

    private static PosOrderService.OrderView cancelledOrderView(String orderId) {
        return new PosOrderService.OrderView(orderId, "ORD-" + orderId, OrderStatus.CANCELLED,
                PaymentStatus.PAID, "CASH", new BigDecimal("40.00"), BigDecimal.ZERO, new BigDecimal("2.00"),
                new BigDecimal("42.00"), "MANAGER1", "Manual refund", Instant.now(), Instant.now(), Instant.now(), null,
                List.of(), true, RefundStatus.REFUNDED, new BigDecimal("42.00"));
    }
}
