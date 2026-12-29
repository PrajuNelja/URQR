package com.nelja.urqr.common.access;

import java.util.Optional;
import java.util.Set;

/** Optional SaaS module override; an empty result preserves legacy hotel packages. */
public interface SaasEntitlementProvider {
    Optional<Set<HotelModule>> enabledModulesForHotel(String hotelId);
}
