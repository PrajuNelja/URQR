package com.nelja.urqr.customer;

import java.util.List;

/** Provider-neutral contract for creating a hosted guest-payment checkout. */
public interface PaymentGatewayClient {

    PaymentLink createPaymentLink(PaymentRequest request);

    record PaymentRequest(String intentId, String hotelId, String orderId, long amountPaise,
            String currency, String method, List<String> orderIds) {
        public PaymentRequest(String intentId, String hotelId, String orderId, long amountPaise,
                String currency, String method) {
            this(intentId, hotelId, orderId, amountPaise, currency, method, List.of(orderId));
        }
    }

    record PaymentLink(String providerTransactionId, String paymentUrl) { }
}
