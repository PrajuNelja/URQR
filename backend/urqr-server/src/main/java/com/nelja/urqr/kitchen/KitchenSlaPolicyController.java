package com.nelja.urqr.kitchen;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/kitchen/sla-policy")
@SecurityRequirement(name = "bearerAuth")
public class KitchenSlaPolicyController {

    private final KitchenSlaPolicyService policies;
    private final CurrentHotel tenant;

    public KitchenSlaPolicyController(KitchenSlaPolicyService policies, CurrentHotel tenant) {
        this.policies = policies;
        this.tenant = tenant;
    }

    @Operation(summary = "Read the shared station SLA policy")
    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','COOK')")
    public KitchenSlaPolicyService.Policy get(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "ALL") String stationCode) {
        return policies.get(tenant.hotelId(jwt), stationCode);
    }

    @Operation(summary = "Set station warning and overdue thresholds")
    @PutMapping
    @PreAuthorize("hasRole('MANAGER')")
    public KitchenSlaPolicyService.Policy update(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody UpdatePolicyRequest request) {
        return policies.upsert(tenant.hotelId(jwt), tenant.userId(jwt), request.stationCode(),
                request.warningSeconds(), request.overdueSeconds(), request.startEvent(), request.completionState());
    }

    public record UpdatePolicyRequest(@NotBlank String stationCode,
            @Min(30) @Max(86_400) int warningSeconds,
            @Min(31) @Max(172_800) int overdueSeconds,
            @NotBlank String startEvent, String completionState) { }
}
