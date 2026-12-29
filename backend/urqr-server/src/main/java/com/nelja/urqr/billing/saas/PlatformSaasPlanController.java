package com.nelja.urqr.billing.saas;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Platform-only SaaS price, entitlement, and outlet multiplier administration. */
@RestController
@RequestMapping("/api/v1/platform/saas-plans")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PlatformSaasPlanController {

    private final SaasSubscriptionService billing;
    private final CurrentHotel tenant;

    public PlatformSaasPlanController(SaasSubscriptionService billing, CurrentHotel tenant) {
        this.billing = billing;
        this.tenant = tenant;
    }

    @GetMapping
    @Operation(summary = "List configured SaaS plans, including unpublished drafts")
    public List<SaasSubscriptionService.PlanView> plans() { return billing.platformPlans(); }

    @PutMapping("/{planCode}")
    @Operation(summary = "Configure or publish a SaaS plan and its Razorpay billing intervals")
    public SaasSubscriptionService.PlanView configure(@PathVariable String planCode,
            @Valid @RequestBody SaasSubscriptionService.PlanConfigRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return billing.configurePlan(planCode, request, tenant.userId(jwt));
    }

    @PutMapping("/hotels/{hotelId}/chair-quota")
    @Operation(summary = "Set an outlet-specific multiplier for its plan chair allowance")
    public void setChairQuota(@PathVariable String hotelId,
            @Valid @RequestBody HotelQuotaRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        billing.setHotelQuota(hotelId, request.chairQuotaMultiplier(), tenant.userId(jwt));
    }

    @GetMapping("/hotels/{hotelId}/chair-quota")
    @Operation(summary = "Read an outlet-specific chair quota multiplier")
    public HotelQuotaView chairQuota(@PathVariable String hotelId) {
        return new HotelQuotaView(hotelId, billing.hotelQuotaMultiplier(hotelId));
    }

    public record HotelQuotaRequest(BigDecimal chairQuotaMultiplier) { }
    public record HotelQuotaView(String hotelId, BigDecimal chairQuotaMultiplier) { }
}
