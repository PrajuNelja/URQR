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

/** Manager and assigned waiter operations on chair-level service sessions and bills. */
@RestController
@RequestMapping("/api/v1/chair-operations")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasAnyRole('MANAGER','WAITER')")
public class ChairOperationsController {

    private final ChairOperationsService operations;
    private final ChairMergeApprovalService mergeApprovals;
    private final CurrentHotel tenant;

    public ChairOperationsController(ChairOperationsService operations, ChairMergeApprovalService mergeApprovals,
            CurrentHotel tenant) {
        this.operations = operations;
        this.mergeApprovals = mergeApprovals;
        this.tenant = tenant;
    }

    @Operation(summary = "Transfer a live chair session")
    @PostMapping("/{chairCode}/transfer")
    public ChairOperationsService.OperationResult transfer(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody TransferRequest request) {
        return operations.transfer(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), chairCode,
                request.targetChairCode(), request.reason(), idempotencyKey, request.keepSharedBill());
    }

    @Operation(summary = "Merge chair sessions and bills into one chair")
    @PostMapping("/merge")
    public ChairOperationsService.OperationResult merge(@AuthenticationPrincipal Jwt jwt,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody MergeRequest request) {
        return operations.merge(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), request.chairCodes(),
                request.targetChairCode(), request.reason(), idempotencyKey);
    }

    @Operation(summary = "Request or execute a chair merge")
    @PostMapping("/merge-requests")
    public ChairMergeApprovalService.MergeRequestResult requestMerge(@AuthenticationPrincipal Jwt jwt,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody MergeRequest request) {
        return mergeApprovals.request(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), request.chairCodes(),
                request.targetChairCode(), request.reason(), idempotencyKey);
    }

    @Operation(summary = "List chair merge requests for the current Waiter or Manager")
    @GetMapping("/merge-requests")
    public List<ChairMergeApprovalService.MergeRequestView> mergeRequestInbox(@AuthenticationPrincipal Jwt jwt) {
        return mergeApprovals.inbox(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt));
    }

    @Operation(summary = "Accept or reject a chair merge request")
    @PostMapping("/merge-requests/{requestId}/respond")
    public ChairMergeApprovalService.MergeRequestView respondToMerge(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String requestId, @Valid @RequestBody MergeResponse request) {
        return mergeApprovals.respond(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), requestId,
                request.decision());
    }

    @Operation(summary = "Withdraw a pending chair merge request")
    @PostMapping("/merge-requests/{requestId}/cancel")
    public ChairMergeApprovalService.MergeRequestView cancelMerge(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String requestId) {
        return mergeApprovals.cancel(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), requestId);
    }

    @Operation(summary = "Escalate a rejected chair merge request to a Manager")
    @PostMapping("/merge-requests/{requestId}/escalate")
    public ChairMergeApprovalService.MergeRequestView escalateMerge(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String requestId) {
        return mergeApprovals.escalate(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), requestId);
    }

    @Operation(summary = "Approve or reject a chair merge request as Manager")
    @PostMapping("/merge-requests/{requestId}/manager-decision")
    public ChairMergeApprovalService.MergeRequestView managerMergeDecision(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String requestId, @Valid @RequestBody MergeResponse request) {
        return mergeApprovals.managerDecision(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), requestId,
                request.decision());
    }

    @Operation(summary = "Split selected unpaid orders to another chair")
    @PostMapping("/{chairCode}/split")
    public ChairOperationsService.OperationResult split(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody SplitRequest request) {
        return operations.split(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), chairCode,
                request.targetChairCode(), request.orderIds(), request.reason(), idempotencyKey);
    }

    @Operation(summary = "Split a shared chair bill into separate chair bills")
    @PostMapping("/{chairCode}/split-bill")
    public ChairOperationsService.OperationResult splitBillGroup(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String idempotencyKey,
            @Valid @RequestBody SplitBillRequest request) {
        return operations.splitBillGroup(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), chairCode,
                request.reason(), idempotencyKey);
    }

    @Operation(summary = "Get the active session and bill-group state for a chair")
    @GetMapping("/{chairCode}")
    public ChairOperationsService.SessionView session(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode) {
        return operations.session(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), chairCode);
    }

    public record TransferRequest(@NotBlank @Size(max = 32) String targetChairCode,
            @NotBlank @Size(max = 500) String reason, Boolean keepSharedBill) { }

    public record MergeRequest(@NotEmpty @Size(min = 2, max = 10) List<@NotBlank @Size(max = 32) String> chairCodes,
            @NotBlank @Size(max = 32) String targetChairCode,
            @NotBlank @Size(max = 500) String reason) { }

    public record MergeResponse(@NotBlank @Size(max = 16) String decision) { }

    public record SplitRequest(@NotBlank @Size(max = 32) String targetChairCode,
            @NotEmpty @Size(max = 100) List<@NotBlank @Size(max = 96) String> orderIds,
            @NotBlank @Size(max = 500) String reason) { }

    public record SplitBillRequest(@NotBlank @Size(max = 500) String reason) { }
}
