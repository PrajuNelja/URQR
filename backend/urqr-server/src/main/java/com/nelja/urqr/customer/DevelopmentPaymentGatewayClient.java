package com.nelja.urqr.customer;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/** Safe local/test substitute. Production uses Razorpay and never emits a usable checkout URL here. */
@Component
@Profile("!prod")
public class DevelopmentPaymentGatewayClient implements PaymentGatewayClient {

    private final ConcurrentMap<String, DevelopmentRefund> refundsByReceipt = new ConcurrentHashMap<>();

    @Override
    public PaymentLink createPaymentLink(PaymentRequest request) {
        return new PaymentLink("test_" + request.intentId(),
                "https://checkout.test.invalid/" + request.intentId());
    }

    @Override
    public RefundResponse refundCapturedPayment(RefundRequest request) {
        if (request == null || request.paymentId() == null || request.paymentId().isBlank()
                || request.receipt() == null || request.receipt().isBlank() || request.amountPaise() <= 0) {
            throw new IllegalArgumentException("A test refund needs a payment, receipt, and positive amount");
        }
        DevelopmentRefund refund = new DevelopmentRefund(request.paymentId(), request.amountPaise());
        DevelopmentRefund existing = refundsByReceipt.putIfAbsent(request.receipt(), refund);
        if (existing != null && !existing.equals(refund)) {
            throw new IllegalArgumentException("A test refund receipt cannot be reused for another payment or amount");
        }
        return new RefundResponse("test_refund_" + request.receipt(), "processed");
    }

    @Override
    public Optional<RefundResponse> findRefundByReceipt(String paymentId, String receipt) {
        DevelopmentRefund refund = refundsByReceipt.get(receipt);
        if (refund == null || !refund.paymentId().equals(paymentId)) return Optional.empty();
        return Optional.of(new RefundResponse("test_refund_" + receipt, "processed"));
    }

    private record DevelopmentRefund(String paymentId, long amountPaise) { }
}
