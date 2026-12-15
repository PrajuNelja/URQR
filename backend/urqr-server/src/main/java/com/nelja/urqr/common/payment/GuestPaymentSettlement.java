package com.nelja.urqr.common.payment;

import java.math.BigDecimal;

/** Application port for settling a guest payment through the billing module. */
public interface GuestPaymentSettlement {

    void settle(String hotelId, String orderId, String method, BigDecimal amount, String providerPaymentId);

    void settleWithStaff(String hotelId, String userId, String callerRole, String orderId,
            String method, BigDecimal amount, String referenceNo);
}
