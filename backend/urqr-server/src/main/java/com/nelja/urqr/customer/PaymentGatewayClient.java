package com.nelja.urqr.customer;

import java.util.List;

/** Provider-neutral contract for creating and refunding hosted guest payments. */
public interface PaymentGatewayClient {

    PaymentLink createPaymentLink(PaymentRequest request);

    default RefundResult refundPayment(RefundRequest request) {
        return new RefundResult("rfnd_stub_" + request.providerPaymentId(), "PROCESSED", null);
    }

    record PaymentRequest(String intentId, String hotelId, String orderId, long amountPaise,
            String currency, String method, List<String> orderIds) {
        public PaymentRequest(String intentId, String hotelId, String orderId, long amountPaise,
                String currency, String method) {
            this(intentId, hotelId, orderId, amountPaise, currency, method, List.of(orderId));
        }
    }

    record PaymentLink(String providerTransactionId, String paymentUrl) { }

    record RefundRequest(String hotelId, String providerPaymentId, long amountPaise,
            String intentId, String reason) { }

    record RefundResult(String refundId, String status, String failureMessage) {
        public boolean succeeded() {
            return "PROCESSED".equalsIgnoreCase(status) || "PENDING".equalsIgnoreCase(status);
        }
    }
}
