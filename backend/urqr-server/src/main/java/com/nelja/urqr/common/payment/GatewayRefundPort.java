package com.nelja.urqr.common.payment;

/** Application port allowing billing to trigger gateway refunds across split or single payments. */
public interface GatewayRefundPort {

    RefundOutcome refund(String hotelId, String providerPaymentId, long amountPaise, String intentId, String reason);

    record RefundOutcome(String refundId, boolean succeeded, String failureMessage) { }
}
