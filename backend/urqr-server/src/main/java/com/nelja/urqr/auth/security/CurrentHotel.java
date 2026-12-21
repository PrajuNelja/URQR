package com.nelja.urqr.auth.security;

import com.nelja.urqr.auth.hotel.HotelRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
public class CurrentHotel {
    private final HotelRepository hotels;

    @Autowired
    public CurrentHotel(HotelRepository hotels) {
        this.hotels = hotels;
    }

    public String hotelId(Jwt jwt) {
        String claim = jwt.getClaimAsString("hotel_id");
        if (claim != null && !claim.isBlank()) {
            return validateTenantValue(claim, HttpStatus.UNAUTHORIZED, "Invalid identity token");
        }
        String principalType = jwt.getClaimAsString("principal_type");
        if ("PLATFORM_ADMIN".equals(principalType)) {
            String contextTenant = TenantContext.getTenantId();
            if (contextTenant == null || contextTenant.isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "X-Tenant-ID header is required for platform admin tenant operations");
            }
            return validateTenantValue(contextTenant, HttpStatus.BAD_REQUEST, "Invalid tenant header");
        }
        if ("PROPERTY_ADMIN".equals(principalType)) {
            String contextTenant = TenantContext.getTenantId();
            if (contextTenant == null || contextTenant.isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "X-Tenant-ID header is required for property admin tenant operations");
            }
            String hotelId = validateTenantValue(contextTenant, HttpStatus.BAD_REQUEST, "Invalid tenant header");
            String groupId = stringClaim(jwt, "hotel_group_id", 96);
            if (hotels == null || !hotels.existsByIdAndHotelGroupId(hotelId, groupId)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Hotel does not belong to your property group");
            }
            return hotelId;
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid identity token");
    }

    public String hotelGroupId(Jwt jwt) {
        return stringClaim(jwt, "hotel_group_id", 96);
    }

    private static String validateTenantValue(String value, HttpStatus status, String message) {
        String trimmed = value.trim();
        if (trimmed.isEmpty() || trimmed.length() > 64 || trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(status, message);
        }
        return trimmed;
    }
    public String userId(Jwt jwt) {
        String uid = jwt.getClaimAsString("uid");
        if (uid != null && !uid.isBlank()) {
            return stringClaim(jwt, "uid", 96);
        }
        if ("PLATFORM_ADMIN".equals(jwt.getClaimAsString("principal_type"))) {
            String subject = jwt.getSubject();
            String actor = subject == null || subject.isBlank()
                    ? "PLATFORM_ADMIN"
                    : "PLATFORM_ADMIN:" + subject.trim();
            if (actor.length() > 96 || actor.chars().anyMatch(Character::isISOControl)) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid identity token");
            }
            return actor;
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid identity token");
    }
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
        return stringClaim(jwt, name, 64);
    }

    private static String stringClaim(Jwt jwt, String name, int maxLength) {
        String value = jwt.getClaimAsString(name);
        if (value == null || value.isBlank() || value.length() > maxLength
                || value.chars().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid identity token");
        }
        return value;
    }
}
