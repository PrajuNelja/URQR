package com.nelja.urqr.customer;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Manager-only online refund requests. Refund totals settle only after the provider confirms. */
@RestController
@RequestMapping("/api/v1")
@SecurityRequirement(name = "bearerAuth")
public class PaymentRefundController {
    private final PaymentRefundService refunds;
    private final CurrentHotel tenant;

    public PaymentRefundController(PaymentRefundService refunds, CurrentHotel tenant) {
        this.refunds = refunds;
        this.tenant = tenant;
    }

    @Operation(summary = "Request a full or partial refund for a captured online payment")
    @PostMapping("/payments/{paymentId}/refund")
    @PreAuthorize("hasRole('MANAGER')")
    public PaymentRefundService.RefundView refund(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String paymentId,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody RefundRequest request) {
        String hotelId = tenant.hotelId(jwt);
        PaymentRefundService.RefundView created = refunds.createRequest(hotelId, tenant.userId(jwt),
                paymentId, request.amount(), request.reason(), idempotencyKey);
        return refunds.dispatch(hotelId, created.id());
    }

    @Operation(summary = "Read the provider refund state")
    @GetMapping("/payment-refunds/{refundId}")
    @PreAuthorize("hasRole('MANAGER')")
    public PaymentRefundService.RefundView get(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String refundId) {
        return refunds.get(tenant.hotelId(jwt), refundId);
    }

    @Operation(summary = "Reconcile a pending refund and retry by its original idempotency receipt if absent")
    @PostMapping("/payment-refunds/{refundId}/reconcile")
    @PreAuthorize("hasRole('MANAGER')")
    public PaymentRefundService.RefundView reconcile(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String refundId) {
        return refunds.reconcile(tenant.hotelId(jwt), refundId);
    }

    public record RefundRequest(@NotNull @DecimalMin("0.01") BigDecimal amount,
            @NotBlank @Size(max = 500) String reason) { }
}
