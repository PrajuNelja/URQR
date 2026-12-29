package com.nelja.urqr.customer;

import java.util.List;
import java.util.Optional;

/** Provider-neutral contract for creating a hosted guest-payment checkout. */
public interface PaymentGatewayClient {

    PaymentLink createPaymentLink(PaymentRequest request);

    /** Refunds an already captured provider payment. Implementations must honor receipt idempotency. */
    default RefundResponse refundCapturedPayment(RefundRequest request) {
        throw new UnsupportedOperationException("Payment refunds are not supported by this gateway");
    }

    /** Finds an earlier refund request by its provider receipt idempotency key. */
    default Optional<RefundResponse> findRefundByReceipt(String paymentId, String receipt) {
        return Optional.empty();
    }

    record PaymentRequest(String intentId, String hotelId, String orderId, long amountPaise,
            String currency, String method, List<String> orderIds) {
        public PaymentRequest(String intentId, String hotelId, String orderId, long amountPaise,
                String currency, String method) {
            this(intentId, hotelId, orderId, amountPaise, currency, method, List.of(orderId));
        }
    }

    record PaymentLink(String providerTransactionId, String paymentUrl) { }
    record RefundRequest(String paymentId, long amountPaise, String receipt, String reason) { }
    record RefundResponse(String providerRefundId, String status) { }
}
