package com.nelja.urqr.customer;

import com.nelja.urqr.common.payment.GatewayRefundPort;
import org.springframework.stereotype.Component;

/** Adapts PaymentGatewayClient refunds to the billing module boundary port. */
@Component
public class GatewayRefundAdapter implements GatewayRefundPort {

    private final PaymentGatewayClient gateway;

    public GatewayRefundAdapter(PaymentGatewayClient gateway) {
        this.gateway = gateway;
    }

    @Override
    public RefundOutcome refund(String hotelId, String providerPaymentId, long amountPaise,
            String intentId, String reason) {
        PaymentGatewayClient.RefundResult result = gateway.refundPayment(
                new PaymentGatewayClient.RefundRequest(hotelId, providerPaymentId, amountPaise, intentId, reason));
        return new RefundOutcome(result.refundId(), result.succeeded(), result.failureMessage());
    }
}
