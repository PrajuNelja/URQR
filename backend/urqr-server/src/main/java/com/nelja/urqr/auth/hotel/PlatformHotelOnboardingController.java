package com.nelja.urqr.auth.hotel;

import com.nelja.urqr.auth.hotel.dto.PlatformHotelOnboardingRequest;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Platform-only onboarding endpoint for hotels owned by a Property Admin. */
@RestController
@RequestMapping("/api/v1/platform/hotels")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PlatformHotelOnboardingController {

    private final PlatformHotelOnboardingService onboarding;

    public PlatformHotelOnboardingController(PlatformHotelOnboardingService onboarding) {
        this.onboarding = onboarding;
    }

    @PostMapping("/onboard")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    @Operation(summary = "Create a hotel under a new or existing Property Admin owner")
    public PlatformHotelOnboardingService.OnboardingResult onboard(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody PlatformHotelOnboardingRequest request) {
        String actorId = jwt == null ? "PLATFORM_ADMIN" : jwt.getClaimAsString("uid");
        if (actorId == null || actorId.isBlank()) actorId = jwt == null ? "PLATFORM_ADMIN" : jwt.getSubject();
        return onboarding.onboard(request, actorId);
    }
}
