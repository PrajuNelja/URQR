package com.nelja.urqr.auth.security;

import com.nelja.urqr.common.access.HotelEntitlementService;
import com.nelja.urqr.common.access.HotelEntitlementService.HotelEntitlements;
import com.nelja.urqr.common.access.HotelModule;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * Enforces per-hotel commercial package entitlements for authenticated staff routes
 * without breaking legacy ALL_IN_ONE_FLAGSHIP hotels.
 */
@Component
public class PackageEntitlementInterceptor implements HandlerInterceptor {

    private final HotelEntitlementService entitlements;

    public PackageEntitlementInterceptor(HotelEntitlementService entitlements) {
        this.entitlements = entitlements;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws Exception {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || !(auth.getPrincipal() instanceof Jwt jwt)) {
            return true;
        }
        String hotelId = jwt.getClaimAsString("hotel_id");
        String role = extractRole(jwt, auth);
        if (hotelId == null || hotelId.isBlank() || role == null) {
            return true;
        }
        if ("PLATFORM_ADMIN".equalsIgnoreCase(role) || "PROPERTY_ADMIN".equalsIgnoreCase(role)) {
            return true;
        }

        String path = request.getRequestURI().substring(request.getContextPath().length());
        HotelEntitlements ent = entitlements.getEntitlements(hotelId);
        // Fast path: full flagship suite allows every staff module.
        if (ent.modules().size() == HotelModule.values().length) {
            return true;
        }

        HotelModule required = resolveRequiredModule(path, request.getMethod(), role, ent);
        if (required != null && !ent.modules().contains(required)) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            response.setContentType("application/json");
            response.getWriter().write(
                    "{\"code\":\"PACKAGE_MODULE_DISABLED\",\"requiredModule\":\"" + required.name()
                            + "\",\"currentPackage\":\"" + ent.packageCode()
                            + "\",\"message\":\"This feature is not included in your current Nelja Tech package.\"}");
            return false;
        }
        return true;
    }

    private static HotelModule resolveRequiredModule(String path, String method, String role,
            HotelEntitlements ent) {
        if (path.startsWith("/api/v1/kitchen")) {
            if ("WAITER".equalsIgnoreCase(role) && "GET".equalsIgnoreCase(method)) {
                return hasAnyWaiter(ent) ? null : HotelModule.KITCHEN_KDS;
            }
            return HotelModule.KITCHEN_KDS;
        }
        if (path.startsWith("/api/v1/reports")
                || path.startsWith("/api/v1/users")
                || path.startsWith("/api/v1/cancel")
                || path.startsWith("/api/v1/pay")) {
            return HotelModule.MANAGER_POS;
        }
        if (path.startsWith("/api/v1/orders")
                || path.startsWith("/api/v1/tables")
                || path.startsWith("/api/v1/chairs")
                || path.startsWith("/api/v1/menu")) {
            if ("WAITER".equalsIgnoreCase(role)) {
                return hasAnyWaiter(ent) ? null : HotelModule.WAITER_MOBILE;
            }
            if ("COOK".equalsIgnoreCase(role)) {
                return HotelModule.KITCHEN_KDS;
            }
            return HotelModule.MANAGER_POS;
        }
        return null;
    }

    private static boolean hasAnyWaiter(HotelEntitlements ent) {
        return ent.modules().contains(HotelModule.WAITER_MOBILE)
                || ent.modules().contains(HotelModule.WAITER_TABLET);
    }

    private static String extractRole(Jwt jwt, Authentication auth) {
        String single = jwt.getClaimAsString("role");
        if (single != null && !single.isBlank()) {
            return single.trim();
        }
        List<String> roles = jwt.getClaimAsStringList("roles");
        if (roles != null) {
            for (String r : roles) {
                if (r != null && !r.isBlank()) {
                    return r.trim();
                }
            }
        }
        for (GrantedAuthority authority : auth.getAuthorities()) {
            String raw = authority.getAuthority();
            if (raw != null && !raw.isBlank()) {
                return raw.startsWith("ROLE_") ? raw.substring(5) : raw;
            }
        }
        return null;
    }
}
