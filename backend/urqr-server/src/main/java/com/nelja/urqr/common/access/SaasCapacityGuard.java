package com.nelja.urqr.common.access;

/** Public cross-module contract for subscription-based outlet and chair capacity. */
public interface SaasCapacityGuard {

    /** Checks whether a property group can add another hotel outlet. */
    void assertCanLinkHotel(String hotelGroupId);

    /** Checks chair capacity before inserting {@code count} active chairs. */
    void assertCanAddChairs(String hotelId, int count);

    /** Checks capacity before an inactive chair is activated. */
    void assertCanActivateChair(String hotelId);

    /** Checks active Manager or non-Manager staff capacity before an account is activated. */
    void assertCanAddStaff(String hotelId, String roleName, int count);

    /** Blocks new chair sessions after grace or on soft-locked chairs, preserving open sessions. */
    void assertCanStartChairOrder(String hotelId, String chairCode);
}
