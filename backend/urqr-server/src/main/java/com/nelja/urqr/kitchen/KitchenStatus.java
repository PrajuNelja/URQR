package com.nelja.urqr.kitchen;

/** Per-line kitchen workflow state, independent of POS payment and order completion. */
public enum KitchenStatus {
    /** Order line is accepted and waiting for a cook to start it. */
    QUEUED,
    /** A cook has started preparing this line. */
    PREPARING,
    /** Kitchen work is complete; the line is waiting for waiter pickup. */
    READY,
    /** The waiter has delivered this line to the diner. */
    SERVED;

    public boolean canTransitionTo(KitchenStatus target) {
        return target != null && ordinal() + 1 == target.ordinal();
    }
}
