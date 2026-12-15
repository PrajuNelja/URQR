package com.nelja.urqr.common.realtime;

import java.util.List;

/** Supplies the active chair scopes a waiter may subscribe to without exposing billing entities to auth. */
public interface WaiterChairSubscriptionProvider {
    List<String> activeAssignedChairCodes(String hotelId, String waiterId);
}
