package com.nelja.urqr.auth.security;

import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class CurrentHotel {
    public String hotelId(Jwt jwt) {
        String claim = jwt.getClaimAsString("hotel_id");
        if (claim != null && !claim.isBlank()) {
            return validateTenantValue(claim, HttpStatus.UNAUTHORIZED, "Invalid identity token");
        }
        if ("PLATFORM_ADMIN".equals(jwt.getClaimAsString("principal_type"))) {
            String contextTenant = TenantContext.getTenantId();
            if (contextTenant == null || contextTenant.isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "X-Tenant-ID header is required for platform admin tenant operations");
            }
            return validateTenantValue(contextTenant, HttpStatus.BAD_REQUEST, "Invalid tenant header");
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid identity token");
    }

    private static String validateTenantValue(String value, HttpStatus status, String message) {
        String trimmed = value.trim();
        if (trimmed.isEmpty() || trimmed.length() > 64 || trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(status, message);
        }
        return trimmed;
    }
    public String userId(Jwt jwt) { return stringClaim(jwt, "uid"); }
    public String username(Jwt jwt) { return jwt.getSubject(); }
    public String role(Jwt jwt) {
        Object roles = jwt.getClaims().get("roles");
        if (roles instanceof java.util.Collection<?> collection && !collection.isEmpty()) {
            return collection.iterator().next().toString();
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid identity token");
    }

    public String kitchenStation(Jwt jwt) {
        String value = jwt.getClaimAsString("kitchen_station");
        if (value == null || value.isBlank()) {
            return "ALL";
        }
        String trimmed = value.trim().toUpperCase(java.util.Locale.ROOT);
        if (trimmed.length() > 32 || trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid identity token");
        }
        return trimmed;
    }
    private static String stringClaim(Jwt jwt, String name) {
        String value = jwt.getClaimAsString(name);
        if (value == null || value.isBlank() || value.length() > 64 || value.chars().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid identity token");
        }
        return value;
    }
}
