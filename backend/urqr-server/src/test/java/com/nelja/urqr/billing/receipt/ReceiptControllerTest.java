package com.nelja.urqr.billing.receipt;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.billing.order.PosOrderService;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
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

        ReceiptController.ReceiptView response = controller.forOrder(jwt, orderId);

        assertEquals("CASH", response.paymentMethod());
        assertEquals(true, response.openCashDrawer());
        assertEquals(Instant.class, response.createdAt().getClass());
    }
}
