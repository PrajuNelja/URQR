package com.nelja.urqr.kitchen;

/** Kitchen workflow state, intentionally independent of the POS order lifecycle. */
public enum KitchenStatus {
    QUEUED,
    PREPARING,
    READY,
    SERVED;

    public boolean canTransitionTo(KitchenStatus target) {
        return target != null && ordinal() + 1 == target.ordinal();
    }
}
