package com.nelja.urqr.auth.access.role;

import java.util.Locale;

/** The supported hotel staff roles and the capabilities assigned by the API. */
public enum HotelStaffRole {
    MANAGER,
    CASHIER,
    COOK,
    WAITER;

    public static String normalize(String name) {

        return name == null ? "" : name.trim().toUpperCase(Locale.ROOT);
    }

    public static boolean supports(String name) {
        try {
            valueOf(normalize(name));
            return true;
        } catch (IllegalArgumentException exception) {
            return false;
        }
    }

    public static boolean managerCreatedRole(String name) {
        String normalized = normalize(name);
        return COOK.name().equals(normalized) || WAITER.name().equals(normalized);
    }

    public static boolean managerCanCreateRole(String name) {
        String normalized = normalize(name);
        return CASHIER.name().equals(normalized) || managerCreatedRole(normalized);
    }

    /**
     * Roles a PROPERTY_ADMIN may create or assign across hotels in their group.
     * Property Owners may provision all supported hotel staff roles, including
     * multiple MANAGER, CASHIER, COOK, and WAITER accounts.
     */
    public static boolean propertyAdminCanCreateRole(String name) {
        return supports(name);
    }
}
