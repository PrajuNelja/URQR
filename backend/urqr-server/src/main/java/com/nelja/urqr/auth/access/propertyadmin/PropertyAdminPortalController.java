package com.nelja.urqr.auth.access.propertyadmin;

import com.nelja.urqr.auth.access.role.HotelStaffRole;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Multi-hotel owner (PROPERTY_ADMIN) discovery and helper endpoints. */
@RestController
@RequestMapping("/api/v1/property-admin")
@PreAuthorize("hasRole('PROPERTY_ADMIN')")
@Transactional(readOnly = true)
@SecurityRequirement(name = "bearerAuth")
public class PropertyAdminPortalController {

    private final HotelRepository hotels;
    private final RoleRepository roles;
    private final CurrentHotel tenant;

    public PropertyAdminPortalController(HotelRepository hotels, RoleRepository roles, CurrentHotel tenant) {
        this.hotels = hotels;
        this.roles = roles;
        this.tenant = tenant;
    }

    /** Does NOT require X-Tenant-ID: returns all properties in the owner's hotel group. */
    @GetMapping("/hotels")
    @Operation(summary = "List hotels in the authenticated PROPERTY_ADMIN's hotel group")
    public List<GroupHotelSummary> listHotels(@AuthenticationPrincipal Jwt jwt) {
        String groupId = tenant.hotelGroupId(jwt);
        return hotels.findByHotelGroupIdOrderByNameAscIdAsc(groupId).stream()
                .map(h -> new GroupHotelSummary(
                        h.getId(), h.getName(), h.getStatus(), h.getCurrencyCode(), h.getTimezone()))
                .toList();
    }

    /** Requires X-Tenant-ID: lists staff roles for the selected hotel in the owner's group. */
    @GetMapping("/roles")
    @Operation(summary = "List staff roles for the selected hotel")
    public List<HotelRoleDto> listRoles(@AuthenticationPrincipal Jwt jwt) {
        String hotelId = tenant.hotelId(jwt);
        return roles.findAllByHotelIdOrderByName(hotelId).stream()
                .filter(role -> HotelStaffRole.propertyAdminCanCreateRole(role.getName()))
                .map(role -> new HotelRoleDto(role.getId(), role.getName()))
                .toList();
    }

    public record GroupHotelSummary(
            String hotelId, String name, String status, String currencyCode, String timezone) { }

    public record HotelRoleDto(String id, String name) { }
}
