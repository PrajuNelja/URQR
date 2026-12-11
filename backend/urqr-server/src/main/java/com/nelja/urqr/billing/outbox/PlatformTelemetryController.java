package com.nelja.urqr.billing.outbox;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/platform")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PlatformTelemetryController {

    private final PlatformTelemetryService telemetry;

    public PlatformTelemetryController(PlatformTelemetryService telemetry) {
        this.telemetry = telemetry;
    }

    @GetMapping("/telemetry")
    @Operation(summary = "View outbox and device fleet health")
    public PlatformTelemetryService.Telemetry telemetry() {
        return telemetry.overview();
    }

    @PostMapping("/outbox/{id}/retry")
    @Operation(summary = "Reset and retry a dead-letter outbox event")
    public PlatformTelemetryService.RetryResponse retry(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        String uid = jwt.getClaimAsString("uid");
        return telemetry.retry(id, uid == null || uid.isBlank() ? jwt.getSubject() : uid);
    }
}
