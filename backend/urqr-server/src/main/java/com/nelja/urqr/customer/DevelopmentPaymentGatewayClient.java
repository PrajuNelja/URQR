package com.nelja.urqr.customer;

import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** Safe local/test substitute. Production uses Razorpay and never emits a usable checkout URL here. */
@Component
@Profile("!prod")
public class DevelopmentPaymentGatewayClient implements PaymentGatewayClient {

    @Override
    public PaymentLink createPaymentLink(PaymentRequest request) {
        return new PaymentLink("test_" + request.intentId(),
                "https://checkout.test.invalid/" + request.intentId());
    }

    @Override
    public RefundResult refundPayment(RefundRequest request) {
        return new RefundResult("rfnd_dev_" + request.providerPaymentId(), "PROCESSED", null);
    }
}
