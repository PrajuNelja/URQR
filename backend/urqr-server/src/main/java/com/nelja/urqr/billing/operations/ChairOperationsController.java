package com.nelja.urqr.billing.operations;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import java.util.List;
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

/** Manager operations on chair-level service sessions and bills. */
@RestController
@RequestMapping("/api/v1/chair-operations")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasRole('MANAGER')")
public class ChairOperationsController {

    private final ChairOperationsService operations;
    private final CurrentHotel tenant;

    public ChairOperationsController(ChairOperationsService operations, CurrentHotel tenant) {
        this.operations = operations;
        this.tenant = tenant;
    }

    @Operation(summary = "Transfer a live chair session")
    @PostMapping("/{chairCode}/transfer")
    public ChairOperationsService.OperationResult transfer(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody TransferRequest request) {
        return operations.transfer(tenant.hotelId(jwt), tenant.userId(jwt), chairCode,
                request.targetChairCode(), request.reason(), idempotencyKey);
    }

    @Operation(summary = "Merge chair sessions and bills into one chair")
    @PostMapping("/merge")
    public ChairOperationsService.OperationResult merge(@AuthenticationPrincipal Jwt jwt,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody MergeRequest request) {
        return operations.merge(tenant.hotelId(jwt), tenant.userId(jwt), request.chairCodes(),
                request.targetChairCode(), request.reason(), idempotencyKey);
    }

    @Operation(summary = "Split selected unpaid orders to another chair")
    @PostMapping("/{chairCode}/split")
    public ChairOperationsService.OperationResult split(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody SplitRequest request) {
        return operations.split(tenant.hotelId(jwt), tenant.userId(jwt), chairCode,
                request.targetChairCode(), request.orderIds(), request.reason(), idempotencyKey);
    }

    @Operation(summary = "Get the active session and bill-group state for a chair")
    @GetMapping("/{chairCode}")
    public ChairOperationsService.SessionView session(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode) {
        return operations.session(tenant.hotelId(jwt), chairCode);
    }

    public record TransferRequest(@NotBlank @Size(max = 32) String targetChairCode,
            @NotBlank @Size(max = 500) String reason) { }

    public record MergeRequest(@NotEmpty @Size(min = 2, max = 10) List<@NotBlank @Size(max = 32) String> chairCodes,
            @NotBlank @Size(max = 32) String targetChairCode,
            @NotBlank @Size(max = 500) String reason) { }

    public record SplitRequest(@NotBlank @Size(max = 32) String targetChairCode,
            @NotEmpty @Size(max = 100) List<@NotBlank @Size(max = 96) String> orderIds,
            @NotBlank @Size(max = 500) String reason) { }
}
