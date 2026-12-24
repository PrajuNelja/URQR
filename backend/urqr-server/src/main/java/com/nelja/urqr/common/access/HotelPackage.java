package com.nelja.urqr.common.access;

import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Nelja Tech URQR commercial packages.
 * Existing hotels default to ALL_IN_ONE_FLAGSHIP so current workflows remain 100% unchanged.
 */
public enum HotelPackage {
    ALL_IN_ONE_FLAGSHIP(
            "All-In-One Flagship Suite",
            49999,
            EnumSet.allOf(HotelModule.class)),
    CUSTOMER_KITCHEN(
            "Customer and Kitchen",
            17999,
            EnumSet.of(HotelModule.CUSTOMER_QR, HotelModule.KITCHEN_KDS)),
    WAITER_SINGLE(
            "Waiter",
            13999,
            EnumSet.of(HotelModule.WAITER_MOBILE));

    private final String displayName;
    private final int priceInr;
    private final Set<HotelModule> modules;

    HotelPackage(String displayName, int priceInr, Set<HotelModule> modules) {
        this.displayName = displayName;
        this.priceInr = priceInr;
        this.modules = EnumSet.copyOf(modules);
    }

    public String code() {
        return name();
    }

    public String displayName() {
        return displayName;
    }

    public int priceInr() {
        return priceInr;
    }

    public Set<HotelModule> modules() {
        return EnumSet.copyOf(modules);
    }

    public List<String> moduleNames() {
        return modules.stream().map(Enum::name).sorted().toList();
    }

    public static HotelPackage fromCode(String raw) {
        if (raw == null || raw.isBlank()) {
            return ALL_IN_ONE_FLAGSHIP;
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        for (HotelPackage pkg : values()) {
            if (pkg.name().equals(normalized)) {
                return pkg;
            }
        }
        throw new IllegalArgumentException("Unknown hotel package: " + raw);
    }
}
