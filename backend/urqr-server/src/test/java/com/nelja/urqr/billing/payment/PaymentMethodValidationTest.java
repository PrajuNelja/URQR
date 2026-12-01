package com.nelja.urqr.billing.payment;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.billing.order.OrderController;
import java.math.BigDecimal;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class PaymentMethodValidationTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @ParameterizedTest
    @CsvSource({"CASH, CASH", "UPI, UPI", "CARD, CARD"})
    void orderPaymentRequestAcceptsSupportedMethods(String jsonMethod, PaymentMethod expected) throws Exception {
        String json = "{\"method\":\"" + jsonMethod + "\",\"amount\":12.50}";

        OrderController.PaymentRequest request = objectMapper.readValue(json, OrderController.PaymentRequest.class);

        assertEquals(expected, request.method());
        assertEquals(new BigDecimal("12.50"), request.amount());
    }

    @ParameterizedTest
    @ValueSource(strings = {"BITCOIN", "CARDX", "cash", ""})
    void orderPaymentRequestRejectsUnsupportedMethods(String jsonMethod) {
        String json = "{\"method\":\"" + jsonMethod + "\",\"amount\":12.50}";

        assertThrows(JsonProcessingException.class,
                () -> objectMapper.readValue(json, OrderController.PaymentRequest.class));
    }

    @ParameterizedTest
    @CsvSource({"CASH, CASH", "UPI, UPI", "CARD, CARD"})
    void paymentControllerRequestAcceptsSupportedMethods(String jsonMethod, PaymentMethod expected) throws Exception {
        String json = "{\"method\":\"" + jsonMethod + "\",\"amount\":12.50}";

        PaymentController.PaymentRequest request = objectMapper.readValue(json, PaymentController.PaymentRequest.class);

        assertEquals(expected, request.method());
        assertEquals(new BigDecimal("12.50"), request.amount());
    }

    @ParameterizedTest
    @ValueSource(strings = {"BITCOIN", "CARDX", "cash", ""})
    void paymentControllerRequestRejectsUnsupportedMethods(String jsonMethod) {
        String json = "{\"method\":\"" + jsonMethod + "\",\"amount\":12.50}";

        assertThrows(JsonProcessingException.class,
                () -> objectMapper.readValue(json, PaymentController.PaymentRequest.class));
    }
}
