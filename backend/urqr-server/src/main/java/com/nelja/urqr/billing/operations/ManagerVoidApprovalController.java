package com.nelja.urqr.billing.operations;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/manager/void-pin")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasRole('MANAGER')")
public class ManagerVoidApprovalController {
    private final ManagerVoidApprovalService approvals;
    private final CurrentHotel tenant;

    public ManagerVoidApprovalController(ManagerVoidApprovalService approvals, CurrentHotel tenant) {
        this.approvals = approvals;
        this.tenant = tenant;
    }

    @Operation(summary = "Set or rotate the authenticated Manager's void PIN")
    @PostMapping
    public ManagerVoidApprovalService.PinSetupResult setPin(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody SetPinRequest request) {
        var result = approvals.setPin(tenant.hotelId(jwt), tenant.userId(jwt), request.pin(), request.currentPin());
        if (!result.success()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, result.message());
        return result;
    }

    @Operation(summary = "Issue a short-lived approval for one unpaid post-kitchen item void")
    @PostMapping("/approvals")
    public ManagerVoidApprovalService.ApprovalResult approve(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody ApprovalRequest request) {
        var result = approvals.issue(tenant.hotelId(jwt), tenant.userId(jwt), request.orderId(),
                request.itemId(), request.pin(), request.reason());
        if (!result.success()) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, result.message());
        return result;
    }

    public record SetPinRequest(@NotBlank @Pattern(regexp = "[0-9]{6}") String pin,
            @Pattern(regexp = "[0-9]{6}") String currentPin) { }
    public record ApprovalRequest(@NotBlank @Size(max = 96) String orderId,
            @NotBlank @Size(max = 96) String itemId,
            @NotBlank @Pattern(regexp = "[0-9]{6}") String pin,
            @NotBlank @Size(max = 500) String reason) { }
}
