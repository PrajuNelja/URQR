package com.nelja.urqr.kitchen;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.common.access.HotelKitchenStationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/kitchen/stations")
@SecurityRequirement(name = "bearerAuth")
public class KitchenStationController {

    private final HotelKitchenStationService stations;
    private final CurrentHotel tenant;

    public KitchenStationController(HotelKitchenStationService stations, CurrentHotel tenant) {
        this.stations = stations;
        this.tenant = tenant;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "List kitchen stations configured for the active hotel")
    public List<HotelKitchenStationService.StationDto> list(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "false") boolean includeInactive) {
        return stations.listStations(tenant.hotelId(jwt), includeInactive);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Create a custom kitchen station for the active hotel")
    public HotelKitchenStationService.StationDto create(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateStationRequest request) {
        return stations.createStation(tenant.hotelId(jwt), request.code(), request.label());
    }

    @PatchMapping("/{code}")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Rename, enable, or disable a kitchen station for the active hotel")
    public HotelKitchenStationService.StationDto update(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String code,
            @Valid @RequestBody UpdateStationRequest request) {
        return stations.updateStation(tenant.hotelId(jwt), code, request.label(), request.active());
    }

    public record CreateStationRequest(
            @NotBlank @Size(min = 2, max = 32) String code,
            @NotBlank @Size(max = 80) String label) { }

    public record UpdateStationRequest(
            @Size(min = 1, max = 80) String label,
            Boolean active) { }
}
