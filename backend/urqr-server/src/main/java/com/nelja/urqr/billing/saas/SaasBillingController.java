package com.nelja.urqr.billing.saas;

import com.nelja.urqr.auth.access.reauth.PropertyAdminReauthentication;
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
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Self-serve billing for a PROPERTY_ADMIN's hotel group. */
@RestController
@RequestMapping("/api/v1/property-admin/billing")
@PreAuthorize("hasRole('PROPERTY_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class SaasBillingController {

    private final SaasSubscriptionService billing;
    private final CurrentHotel tenant;
    private final PropertyAdminReauthentication reauth;

    public SaasBillingController(SaasSubscriptionService billing, CurrentHotel tenant,
            PropertyAdminReauthentication reauth) {
        this.billing = billing;
        this.tenant = tenant;
        this.reauth = reauth;
    }

    @GetMapping
    @Operation(summary = "Get subscription, chair quotas, invoices, and payment notices for the property group")
    public SaasSubscriptionService.BillingOverview overview(@AuthenticationPrincipal Jwt jwt) {
        return billing.overview(groupId(jwt));
    }

    @GetMapping("/plans")
    @Operation(summary = "List published SaaS plans")
    public List<SaasSubscriptionService.PlanView> plans(@AuthenticationPrincipal Jwt jwt) {
        return billing.availablePlans(groupId(jwt));
    }

    @PutMapping("/profile")
    @Operation(summary = "Save the consolidated group billing profile and GSTIN")
    public SaasSubscriptionService.BillingProfile saveProfile(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody SaasSubscriptionService.BillingProfileRequest request) {
        return billing.saveBillingProfile(groupId(jwt), request);
    }

    @PostMapping("/checkout")
    @Operation(summary = "Start a Razorpay subscription checkout, optionally with a one-time trial")
    public SaasSubscriptionService.CheckoutResult checkout(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody SecureCheckoutRequest request) {
        String groupId = groupId(jwt);
        String adminId = tenant.userId(jwt);
        reauth.requirePassword(groupId, adminId, request.password());
        return billing.checkout(groupId, adminId,
                new SaasSubscriptionService.CheckoutRequest(request.planCode(), request.billingInterval(), request.startTrial()));
    }

    @PostMapping("/change-plan")
    @Operation(summary = "Upgrade now or schedule a plan downgrade at the current billing period end")
    public SaasSubscriptionService.PlanChangeResult changePlan(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody SecurePlanChangeRequest request) {
        String groupId = groupId(jwt);
        String adminId = tenant.userId(jwt);
        reauth.requirePassword(groupId, adminId, request.password());
        return billing.changePlan(groupId, adminId,
                new SaasSubscriptionService.PlanChangeRequest(request.planCode(), request.billingInterval(), request.atCycleEnd()));
    }

    @PostMapping("/activate-for-testing")
    @Operation(summary = "Activate a published plan without payment in an enabled testing environment")
    public SaasSubscriptionService.TestPlanActivationResult activateForTesting(
            @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SecureTestPlanActivationRequest request) {
        String groupId = groupId(jwt);
        String adminId = tenant.userId(jwt);
        reauth.requirePassword(groupId, adminId, request.password());
        return billing.activatePlanForTesting(groupId, adminId,
                new SaasSubscriptionService.TestPlanActivationRequest(request.planCode(), request.billingInterval()));
    }

    @PostMapping("/cancel")
    @Operation(summary = "Cancel a group subscription now or at the current billing period end")
    public void cancel(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody SecureCancelRequest request) {
        String groupId = groupId(jwt);
        String adminId = tenant.userId(jwt);
        reauth.requirePassword(groupId, adminId, request.password());
        billing.cancel(groupId, adminId, new SaasSubscriptionService.CancelRequest(request.atPeriodEnd()));
    }

    @PostMapping("/notices/{noticeId}/read")
    @Operation(summary = "Dismiss an in-app billing or dunning notice")
    public void dismissNotice(@AuthenticationPrincipal Jwt jwt, @PathVariable String noticeId) {
        billing.markDunningRead(groupId(jwt), noticeId);
    }

    private String groupId(Jwt jwt) { return tenant.hotelGroupId(jwt); }

    public record SecureCheckoutRequest(@NotBlank String password, @NotBlank String planCode,
            @NotBlank String billingInterval, Boolean startTrial) { }
    public record SecurePlanChangeRequest(@NotBlank String password, @NotBlank String planCode,
            @NotBlank String billingInterval, Boolean atCycleEnd) { }
    public record SecureTestPlanActivationRequest(@NotBlank String password, @NotBlank String planCode,
            @NotBlank String billingInterval) { }
    public record SecureCancelRequest(@NotBlank String password, boolean atPeriodEnd) { }
}
