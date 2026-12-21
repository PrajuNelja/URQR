package com.nelja.urqr.device;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/devices")
@SecurityRequirement(name = "bearerAuth")
public class DeviceController {

    private final DeviceService devices;
    private final CurrentHotel currentHotel;

    public DeviceController(DeviceService devices, CurrentHotel currentHotel) {
        this.devices = devices;
        this.currentHotel = currentHotel;
    }

    @PostMapping("/heartbeat")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK')")
    @Operation(summary = "Record terminal or bridge health for the authenticated hotel")
    public DeviceService.DeviceHeartbeat heartbeat(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody HeartbeatRequest request) {
        return devices.heartbeat(currentHotel.hotelId(jwt), new DeviceService.HeartbeatInput(
                request.deviceType().trim().toUpperCase(java.util.Locale.ROOT), request.label().trim(),
                request.bridgeOnline(), request.appVersion() == null ? null : request.appVersion().trim()));
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "List device and bridge health for the current hotel or platform")
    public List<DeviceService.DeviceHeartbeat> list(@AuthenticationPrincipal Jwt jwt, Authentication authentication) {
        boolean platformAdmin = authentication.getAuthorities().stream()
                .anyMatch(authority -> "ROLE_PLATFORM_ADMIN".equals(authority.getAuthority()));
        return platformAdmin ? devices.listForPlatform() : devices.listForHotel(currentHotel.hotelId(jwt));
    }

    public record HeartbeatRequest(
            @NotBlank @Size(max = 32) @Pattern(regexp = "[A-Za-z][A-Za-z0-9_-]*") String deviceType,
            @NotBlank @Size(max = 80) String label,
            @NotNull Boolean bridgeOnline,
            @Size(max = 64) String appVersion) { }
}
