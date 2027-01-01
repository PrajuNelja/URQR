package com.nelja.urqr.billing.payment;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.billing.order.PosOrderService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@SecurityRequirement(name = "bearerAuth")
public class PaymentController {
    private final PosOrderService service;
    private final CurrentHotel tenant;

    public PaymentController(PosOrderService service, CurrentHotel tenant) {
        this.service = service;
        this.tenant = tenant;
    }

    @GetMapping("/orders/{orderId}/payments")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "List payment rows for a Manager reviewing an order refund")
    public List<PosOrderService.RefundablePaymentView> listForRefund(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String orderId) {
        return service.listPaymentsForRefund(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), orderId);
    }

    @PostMapping("/orders/{orderId}/payments")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
    @Operation(summary = "Record a whole-order payment or an amount toward the open balance")
    public PosOrderService.PaymentView pay(@AuthenticationPrincipal Jwt jwt, @PathVariable String orderId,
            @Valid @RequestBody PaymentRequest request) {
        return service.recordPayment(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), orderId,
                request.method(), request.amount(), request.referenceNo());
    }

    @PostMapping("/orders/group-payments")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
    @Operation(summary = "Settle a combined chair bill in one transaction",
            description = "The server verifies assignment, bill scope, service status, and each remaining balance. "
                    + "All selected orders are recorded together or none are.")
    public List<PosOrderService.PaymentView> payGroup(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody GroupPaymentRequest request) {
        return service.recordGroupedPayment(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt),
                request.orderIds(), request.method(), request.referenceNo());
    }

    @PostMapping("/orders/{orderId}/payments/items")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
    @Operation(summary = "Pay the remaining balances of selected order items",
            description = "The amount is calculated by the server. Cancelled or fully paid items cannot be selected.")
    public PosOrderService.PaymentView payItems(@AuthenticationPrincipal Jwt jwt, @PathVariable String orderId,
            @Valid @RequestBody ItemPaymentRequest request) {
        return service.recordItemsPayment(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), orderId,
                request.itemIds(), request.method(), request.referenceNo());
    }

    public record PaymentRequest(@NotNull PaymentMethod method,
            @NotNull @DecimalMin(value = "0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
            @Size(max = 120) @Pattern(regexp = "^[A-Za-z0-9_-]+$") String referenceNo) { }

    public record ItemPaymentRequest(@NotEmpty @Size(max = 100) List<@NotBlank @Size(max = 96) String> itemIds,
            @NotNull PaymentMethod method,
            @Size(max = 120) @Pattern(regexp = "^[A-Za-z0-9_-]+$") String referenceNo) { }

    public record GroupPaymentRequest(@NotEmpty @Size(min = 2, max = 100)
            List<@NotBlank @Size(max = 96) String> orderIds,
            @NotNull PaymentMethod method,
            @Size(max = 120) @Pattern(regexp = "^[A-Za-z0-9_-]+$") String referenceNo) { }
}
