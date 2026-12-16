package com.nelja.urqr.billing.payment;

import com.nelja.urqr.billing.order.PosOrderService;
import com.nelja.urqr.common.payment.GuestPaymentSettlement;
import java.math.BigDecimal;
import org.springframework.stereotype.Component;

/** Keeps guest payment requests outside billing while settling with the established POS payment flow. */
@Component
public class GuestPaymentSettlementAdapter implements GuestPaymentSettlement {

    private final PosOrderService posOrders;

    public GuestPaymentSettlementAdapter(PosOrderService posOrders) {
        this.posOrders = posOrders;
    }

    @Override
    public void settle(String hotelId, String orderId, String method, BigDecimal amount, String providerPaymentId) {
        posOrders.recordPayment(hotelId, null, null, orderId, PaymentMethod.valueOf(method), amount, providerPaymentId);
    }

    @Override
    public void settleWithStaff(String hotelId, String userId, String callerRole, String orderId,
            String method, BigDecimal amount, String referenceNo) {
        posOrders.recordPayment(hotelId, userId, callerRole, orderId,
                PaymentMethod.valueOf(method), amount, referenceNo);
    }

    @Override
    public void settleWithStaff(String hotelId, String userId, String callerRole, String orderId,
            String method, BigDecimal amount, String referenceNo) {
        posOrders.recordPayment(hotelId, userId, callerRole, orderId,
                PaymentMethod.valueOf(method), amount, referenceNo);
    }
}
