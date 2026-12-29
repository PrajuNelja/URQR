package com.nelja.urqr.auth.hotel;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.hotel.dto.HotelResponse;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettings;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettingsPatch;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.common.access.HotelEntitlementService;
import com.nelja.urqr.common.access.HotelEntitlementService.HotelEntitlements;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalTime;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/hotel")
@Transactional
@SecurityRequirement(name = "bearerAuth")
public class HotelController {

    private final HotelService hotels;
    private final CurrentHotel tenant;
    private final AuditService audit;
    private final HotelEntitlementService entitlements;

    @org.springframework.beans.factory.annotation.Autowired
    public HotelController(HotelService hotels, CurrentHotel tenant, AuditService audit,
            HotelEntitlementService entitlements) {
        this.hotels = hotels;
        this.tenant = tenant;
        this.audit = audit;
        this.entitlements = entitlements;
    }

    public HotelController(HotelService hotels, CurrentHotel tenant, AuditService audit) {
        this(hotels, tenant, audit, null);
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public HotelResponse get(@AuthenticationPrincipal Jwt jwt) {
        return hotels.getCurrentHotel(tenant.hotelId(jwt));
    }

    @GetMapping("/entitlements")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public HotelEntitlementResponse entitlements(@AuthenticationPrincipal Jwt jwt) {
        String hotelId = tenant.hotelId(jwt);
        if (entitlements == null) {
            var def = com.nelja.urqr.common.access.HotelPackage.ALL_IN_ONE_FLAGSHIP;
            return new HotelEntitlementResponse(hotelId, def.code(), def.displayName(), def.priceInr(), def.moduleNames());
        }
        HotelEntitlements e = entitlements.getEntitlements(hotelId);
        return new HotelEntitlementResponse(hotelId, e.packageCode(), e.packageName(), e.packagePriceInr(), e.moduleNames());
    }

    @GetMapping("/chair-code")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public ChairCodeResponse chairCode(@AuthenticationPrincipal Jwt jwt) {
        return new ChairCodeResponse(hotels.getChairCode(tenant.hotelId(jwt)));
    }

    @PostMapping("/chair-code")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public ChairCodeResponse setChairCode(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody ChairCodeRequest request) {
        String hotelId = tenant.hotelId(jwt);
        String code = hotels.setChairCodeOnce(hotelId, request.chairCode());
        audit.record(hotelId, tenant.userId(jwt), "HOTEL_CHAIR_CODE_SET", "Hotel", hotelId, null, code);
        return new ChairCodeResponse(code);
    }

    @PatchMapping
    @PreAuthorize("hasAnyRole('PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public HotelResponse update(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody HotelUpdate request) {
        String hotelId = tenant.hotelId(jwt);
        HotelResponse hotel = hotels.update(hotelId, request.name(), request.currency(), request.timezone(),
                request.dayCutoff(), request.receiptDetails());
        audit.record(hotelId, tenant.userId(jwt), "HOTEL_SETTINGS_CHANGED", "Hotel", hotel.id(), null,
                "hotel details updated");
        return hotel;
    }

    @GetMapping("/promos")
    @PreAuthorize("hasAnyRole('MANAGER', 'CASHIER', 'WAITER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
    public com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfig getPromos(
            @AuthenticationPrincipal Jwt jwt) {
        return hotels.getPromoConfig(tenant.hotelId(jwt));
    }

    @PatchMapping("/promos")
    @PreAuthorize("hasAnyRole('MANAGER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
    public com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfig updatePromos(
            @AuthenticationPrincipal Jwt jwt,
            @RequestBody PromoConfigUpdateRequest request) {
        String hotelId = tenant.hotelId(jwt);
        var updated = hotels.updatePromoConfig(hotelId, request.combosHappyHourEnabled(), request.promoRules());
        audit.record(hotelId, tenant.userId(jwt), "HOTEL_SETTINGS_CHANGED", "Hotel", hotelId, null,
                "combos, happy hour, and scheduled menu rules updated");
        return updated;
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('MANAGER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
    public HotelSettings getSettings(@AuthenticationPrincipal Jwt jwt, @PathVariable String id) {
        requireCurrentHotel(id, jwt);
        return hotels.getSettings(id);
    }

    @PatchMapping("/{id}")
    @Transactional
    @PreAuthorize("hasAnyRole('MANAGER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
    public HotelSettings updateSettings(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @Valid @RequestBody HotelSettingsPatch request) {
        requireCurrentHotel(id, jwt);
        HotelSettings settings = hotels.updateSettings(id, request);
        audit.record(id, tenant.userId(jwt), "HOTEL_SETTINGS_CHANGED", "Hotel", id, null,
                "tax, receipt, and checkout settings updated");
        return settings;
    }

    public record PromoConfigUpdateRequest(
            Boolean combosHappyHourEnabled,
            com.nelja.urqr.common.access.PromoSchedulePricingService.PromoScheduleConfigPatch promoRules) { }

    private void requireCurrentHotel(String id, Jwt jwt) {
        if (!tenant.hotelId(jwt).equals(id)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found");
        }
    }

    public record HotelUpdate(@NotBlank @Size(max = 160) String name,
            @NotBlank @Size(min = 3, max = 3) String currency,
            @NotBlank String timezone,
            @NotNull LocalTime dayCutoff,
            Map<String, Object> receiptDetails) { }

    public record ChairCodeRequest(@NotBlank @Size(min = 3, max = 3)
            @jakarta.validation.constraints.Pattern(regexp = "[A-Za-z]{3}") String chairCode) { }
    public record ChairCodeResponse(String chairCode) { }
    public record HotelEntitlementResponse(String hotelId, String packageCode, String packageName,
            int packagePriceInr, java.util.List<String> enabledModules) { }
}
