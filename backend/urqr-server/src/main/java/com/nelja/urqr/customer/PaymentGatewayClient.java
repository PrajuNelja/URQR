package com.nelja.urqr.customer;

/** Provider-neutral contract for creating a hosted guest-payment checkout. */
public interface PaymentGatewayClient {

    PaymentLink createPaymentLink(PaymentRequest request);

    record PaymentRequest(String intentId, String hotelId, String orderId, long amountPaise,
            String currency, String method) { }

    record PaymentLink(String providerTransactionId, String paymentUrl) { }
}
