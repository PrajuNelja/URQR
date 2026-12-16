package com.nelja.urqr.common.exception;

/** Signals that valid staff credentials belong to a deactivated hotel. */
public final class HotelSubscriptionInactiveException extends RuntimeException {

    public static final String MESSAGE = "Your subscription has expired, so access is paused. "
            + "Please renew to continue. For details, contact NelejaTech To Renew.";

    public HotelSubscriptionInactiveException() {
        super(MESSAGE);
    }
}
