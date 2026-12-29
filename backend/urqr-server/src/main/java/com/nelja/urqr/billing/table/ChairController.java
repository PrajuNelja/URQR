package com.nelja.urqr.billing.table;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@SecurityRequirement(name = "bearerAuth")
public class ChairController {
    private final ChairService chairs;
    private final CurrentHotel currentHotel;

    public ChairController(ChairService chairs, CurrentHotel currentHotel) {
        this.chairs = chairs;
        this.currentHotel = currentHotel;
    }

    @PostMapping("/chairs/bulk")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create standalone QR chairs in bulk",
            description = "Each new chair is independent of dining tables and includes a one-time QR URL.")
    public java.util.List<ChairService.ChairResponse> createBulk(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody BulkCreateRequest request) {
        return chairs.createBulk(currentHotel.hotelId(jwt),
                new ChairService.BulkCreateRequest(request.section(), request.firstNumber(), request.lastNumber()));
    }

    @GetMapping("/chairs")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "List hotel chairs without exposing QR secrets")
    public java.util.List<ChairService.ChairResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return chairs.list(currentHotel.hotelId(jwt));
    }

    @GetMapping("/chairs/assigned")
    @PreAuthorize("hasRole('WAITER')")
    @Operation(summary = "List active chairs assigned to the signed-in waiter")
    public java.util.List<ChairService.ChairResponse> assigned(@AuthenticationPrincipal Jwt jwt) {
        return chairs.assignedTo(currentHotel.hotelId(jwt), currentHotel.userId(jwt));
    }

    @GetMapping("/chairs/live")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
    @Operation(summary = "List active chairs with their latest live order status",
            description = "Managers and cashiers can read all active chairs. Waiters see only their assigned "
                    + "active chairs. Each chair includes the latest open or unpaid order status.")
    public java.util.List<ChairService.LiveChairStatusDto> live(@AuthenticationPrincipal Jwt jwt) {
        String hotelId = currentHotel.hotelId(jwt);
        if ("WAITER".equals(currentHotel.role(jwt))) {
            return chairs.liveForWaiter(hotelId, currentHotel.userId(jwt));
        }
        return chairs.live(hotelId);
    }

    @PostMapping("/chairs/assignments")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Assign or unassign a continuous chair-code range")
    public java.util.List<ChairService.ChairResponse> assignRange(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody RangeAssignmentRequest request) {
        return chairs.assignRange(currentHotel.hotelId(jwt), new ChairService.RangeAssignmentRequest(
                request.fromChairCode(), request.toChairCode(), request.waiterId()));
    }

    @PutMapping("/chairs/{chairCode}/assignment")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Assign one chair to a waiter or clear its assignment")
    public ChairService.ChairResponse assign(@AuthenticationPrincipal Jwt jwt, @PathVariable String chairCode,
            @RequestBody AssignmentRequest request) {
        return chairs.assign(currentHotel.hotelId(jwt), chairCode, request == null ? null : request.waiterId());
    }

    @GetMapping("/chairs/{chairCode}/qr")
    @PreAuthorize("hasRole('MANAGER')")
    @Operation(summary = "View the existing chair QR URL without rotating it")
    public ChairService.ChairResponse viewQr(@AuthenticationPrincipal Jwt jwt, @PathVariable String chairCode) {
        return chairs.getQr(currentHotel.hotelId(jwt), chairCode);
    }

    @PostMapping("/chairs/{chairCode}/rotate-qr")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Regenerate the chair secret and its QR URL")
    public ChairService.ChairResponse rotateQr(@AuthenticationPrincipal Jwt jwt, @PathVariable String chairCode) {
        return chairs.rotateQr(currentHotel.hotelId(jwt), chairCode);
    }

    @PatchMapping("/chairs/{chairCode}/status")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Activate or deactivate a chair")
    public ChairService.ChairResponse setStatus(@AuthenticationPrincipal Jwt jwt, @PathVariable String chairCode,
            @Valid @RequestBody ChairStatusRequest request) {
        return chairs.setActive(currentHotel.hotelId(jwt), chairCode, request.active());
    }

    @PostMapping("/chairs/{chairCode}/vacate")
    @PreAuthorize("hasAnyRole('MANAGER','WAITER')")
    @Operation(summary = "Vacate a paid and served or cancelled chair",
            description = "Marks settled or cancelled orders on the chair as vacated so the chair returns to FREE. Restricted to MANAGER and WAITER.")
    public ChairService.LiveChairStatusDto vacate(@AuthenticationPrincipal Jwt jwt, @PathVariable String chairCode) {
        return chairs.vacate(currentHotel.hotelId(jwt), currentHotel.userId(jwt), currentHotel.role(jwt), chairCode);
    }

    @PostMapping("/chairs/{chairCode}/reset-lock")
    @PreAuthorize("hasAnyRole('MANAGER','WAITER')")
    @Operation(summary = "Clear the active customer device lock on a chair",
            description = "Allows a manager or assigned waiter to unlock a chair if a customer's phone dies mid-meal.")
    public ChairService.ChairResponse resetLock(@AuthenticationPrincipal Jwt jwt, @PathVariable String chairCode) {
        return chairs.resetDeviceLock(
                currentHotel.hotelId(jwt), currentHotel.userId(jwt), currentHotel.role(jwt), chairCode);
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.nelja.urqr.billing.order.PosOrderService posOrders;

    @PostMapping("/chairs/{chairCode}/split-session/settle-remaining")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
    @Operation(summary = "Settle or write off remaining unpaid split balance on a chair",
            description = "Settles all open unpaid chair order balances via CASH/CARD, or Manager-only WRITE_OFF for walk-out balances.")
    public com.nelja.urqr.billing.order.PosOrderService.ChairRemainingSettlementView settleRemaining(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode,
            @Valid @RequestBody SettleRemainingRequest request) {
        if (posOrders == null) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE, "Order service unavailable");
        }
        return posOrders.settleChairRemainingBalance(
                currentHotel.hotelId(jwt),
                currentHotel.userId(jwt),
                currentHotel.role(jwt),
                chairCode,
                request.method(),
                request.reference(),
                Boolean.TRUE.equals(request.writeOff()),
                request.reason());
    }

    public record BulkCreateRequest(@NotBlank @Pattern(regexp = "[A-Za-z]") String section,
            @Min(1) @Max(99_999) int firstNumber, @Min(1) @Max(99_999) int lastNumber) { }
    public record RangeAssignmentRequest(@NotBlank @Pattern(regexp = "[A-Za-z]{4}[1-9][0-9]{0,4}")
            String fromChairCode, @NotBlank @Pattern(regexp = "[A-Za-z]{4}[1-9][0-9]{0,4}") String toChairCode,
            String waiterId) { }
    public record AssignmentRequest(String waiterId) { }
    public record ChairStatusRequest(@NotNull Boolean active) { }
    public record SettleRemainingRequest(com.nelja.urqr.billing.payment.PaymentMethod method,
            String reference, Boolean writeOff, String reason) { }
}
