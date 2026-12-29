package com.nelja.urqr.common.access;

import java.time.Instant;

/** Public boundary for marking a released course complete after all its items are served. */
public interface OrderCourseLifecycle {
    void completeIfServed(String hotelId, String orderId, String itemId, String actorId, Instant at);
}
