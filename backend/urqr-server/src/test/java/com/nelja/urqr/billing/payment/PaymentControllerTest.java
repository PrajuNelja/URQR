package com.nelja.urqr.billing.payment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.billing.order.PaymentStatus;
import com.nelja.urqr.billing.order.PosOrderService;
import java.math.BigDecimal;
import java.time.Instant;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.oauth2.jwt.Jwt;

@ExtendWith(MockitoExtension.class)
class PaymentControllerTest {

    @Mock private PosOrderService service;
    @Mock private CurrentHotel tenant;
    @InjectMocks private PaymentController controller;

    @ParameterizedTest
    @CsvSource({"CASH, true", "UPI, false", "CARD, false"})
    void payDelegatesAndPreservesOpenCashDrawerFlag(PaymentMethod method, boolean expectedDrawer) {
        String hotelId = "HTLGRA0001";
        String userId = "MGRGRA01";
        String orderId = "GRA202612010001";
        BigDecimal amount = new BigDecimal("150.00");
        String ref = method.name() + "-REF-1";
        Jwt jwt = Jwt.withTokenValue("mock-jwt").header("alg", "none").claim("sub", "manager").build();

        PosOrderService.PaymentView expected = new PosOrderService.PaymentView(
                method.name() + "GRA001", orderId, method, amount, ref,
                Instant.now(), PaymentStatus.PAID, expectedDrawer);

        when(tenant.hotelId(jwt)).thenReturn(hotelId);
        when(tenant.userId(jwt)).thenReturn(userId);
        when(tenant.role(jwt)).thenReturn("MANAGER");
        when(service.recordPayment(hotelId, userId, "MANAGER", orderId, method, amount, ref)).thenReturn(expected);

        PosOrderService.PaymentView actual = controller.pay(jwt, orderId,
                new PaymentController.PaymentRequest(method, amount, ref));

        assertEquals(method, actual.method());
        assertEquals(expectedDrawer, actual.openCashDrawer());
        assertEquals(PaymentStatus.PAID, actual.paymentStatus());
        verify(service).recordPayment(hotelId, userId, "MANAGER", orderId, method, amount, ref);
    }
}
