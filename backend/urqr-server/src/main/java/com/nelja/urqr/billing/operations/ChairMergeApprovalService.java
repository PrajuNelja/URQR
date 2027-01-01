package com.nelja.urqr.billing.operations;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Durable cross-waiter chair-merge requests with rechecked approvals and manager escalation. */
@Service
public class ChairMergeApprovalService {

    private static final int REQUEST_TTL_MINUTES = 15;

    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final ChairOperationsService operations;
    private final AuditService audit;
    private final OutboxWriter outbox;
    private final ObjectMapper mapper;

    public ChairMergeApprovalService(JdbcTemplate jdbc, HotelRlsContext rls, ChairOperationsService operations,
            AuditService audit, OutboxWriter outbox, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.rls = rls;
        this.operations = operations;
        this.audit = audit;
        this.outbox = outbox;
        this.mapper = mapper;
    }

    @Transactional
    public MergeRequestResult request(String hotelId, String actorId, String callerRole, List<String> rawChairCodes,
            String rawTargetChairCode, String rawReason, String idempotencyKey) {
        rls.bindHotel(hotelId);
        String key = cleanRequired(idempotencyKey, 96, "Idempotency key is required");
        String targetChairCode = normalizeCode(rawTargetChairCode);
        String reason = cleanRequired(rawReason, 500, "A reason is required");
        List<String> chairCodes = normalizeCodes(rawChairCodes);
        if (chairCodes.size() < 2 || chairCodes.size() > 10) {
            throw bad("Merge requires 2 to 10 unique chairs");
        }
        if (!chairCodes.contains(targetChairCode)) {
            throw bad("The target chair must be one of the chairs being merged");
        }

        if (isManager(callerRole)) {
            ChairOperationsService.OperationResult operation = operations.merge(
                    hotelId, actorId, callerRole, chairCodes, targetChairCode, reason, key);
            return new MergeRequestResult(null, "EXECUTED", operation);
        }
        if (!isWaiter(callerRole)) throw forbidden("Only a Manager or Waiter can request a chair merge");

        List<ChairRow> chairs = lockChairs(hotelId, chairCodes);
        if (chairs.size() != chairCodes.size()) throw missing("One or more chairs were not found in this hotel");
        if (chairs.stream().anyMatch(chair -> !chair.active())) throw conflict("Inactive chairs cannot be merged");
        if (chairs.stream().noneMatch(chair -> actorId.equals(chair.assignedWaiterId()))) {
            throw forbidden("A Waiter must be assigned to at least one selected chair to request a merge");
        }
        String requestDigest = digest(String.join("\u0000", chairCodes) + "\u0000" + targetChairCode
                + "\u0000" + reason);
        RequestRecord previous = findByIdempotencyKey(hotelId, key);
        if (previous != null) {
            if (!actorId.equals(previous.requestedBy()) || !previous.requestDigest().equals(requestDigest)) {
                throw conflict("Idempotency-Key was already used for a different merge request");
            }
            return new MergeRequestResult(previous.id(), previous.state(), null);
        }

        if (hasActivePayment(hotelId, chairCodes)) {
            throw conflict("A chair with a pending payment cannot be merged");
        }

        List<String> assignedWaiters = chairs.stream().map(ChairRow::assignedWaiterId)
                .filter(id -> id != null && !id.equals(actorId)).distinct().toList();
        List<String> activeAssignedWaiters = activeWaiterIds(hotelId, assignedWaiters);
        if (activeAssignedWaiters.size() != assignedWaiters.size()) {
            throw conflict("A Manager must review this merge because an assigned Waiter is inactive");
        }
        if (activeAssignedWaiters.isEmpty()) {
            ChairOperationsService.OperationResult operation = operations.merge(
                    hotelId, actorId, callerRole, chairCodes, targetChairCode, reason, key);
            return new MergeRequestResult(null, "EXECUTED", operation);
        }

        String requestId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO chair_merge_request
                    (id, hotel_id, requested_by, chair_codes, target_chair_code, reason,
                     idempotency_key, request_digest, expires_at)
                VALUES (?, ?, ?, ?::jsonb, ?, ?, ?, ?, clock_timestamp() + (? * INTERVAL '1 minute'))
                """, requestId, hotelId, actorId, writeCodes(chairCodes), targetChairCode,
                reason, key, requestDigest, REQUEST_TTL_MINUTES);
        for (String waiterId : activeAssignedWaiters) {
            jdbc.update("""
                    INSERT INTO chair_merge_approval (id, hotel_id, merge_request_id, waiter_id)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT (hotel_id, merge_request_id, waiter_id) DO NOTHING
                    """, UUID.randomUUID().toString(), hotelId, requestId, waiterId);
        }
        audit.record(hotelId, actorId, "CHAIR_MERGE_REQUESTED", "ChairMergeRequest", requestId,
                null, String.join(",", chairCodes) + " -> " + targetChairCode + ": " + reason);
        outbox.enqueue(hotelId, "CHAIR_MERGE_REQUEST_CREATED", "ChairMergeRequest", requestId,
                Map.of("requestId", requestId, "chairCodes", chairCodes,
                        "targetChairCode", targetChairCode, "requiredWaiterIds", activeAssignedWaiters,
                        "state", "PENDING"));
        return new MergeRequestResult(requestId, "PENDING", null);
    }

    @Transactional
    public List<MergeRequestView> inbox(String hotelId, String actorId, String callerRole) {
        rls.bindHotel(hotelId);
        expirePendingRequests(hotelId);
        refreshPendingApprovals(hotelId);
        List<RequestRecord> rows;
        if (isManager(callerRole)) {
            rows = jdbc.query("""
                    SELECT request_row.id, request_row.requested_by, request_row.chair_codes::text,
                           request_row.target_chair_code, request_row.reason, request_row.state,
                           request_row.request_digest, request_row.decided_by, request_row.bill_group_id,
                           request_row.expires_at, request_row.created_at, requester.username
                      FROM chair_merge_request request_row
                      JOIN staff_user requester ON requester.hotel_id = request_row.hotel_id
                           AND requester.id = request_row.requested_by
                     WHERE request_row.hotel_id = ? AND request_row.state IN ('PENDING', 'ESCALATED')
                     ORDER BY request_row.created_at DESC LIMIT 50
                    """, this::mapRequest, hotelId);
        } else if (isWaiter(callerRole)) {
            rows = jdbc.query("""
                    SELECT request_row.id, request_row.requested_by, request_row.chair_codes::text,
                           request_row.target_chair_code, request_row.reason, request_row.state,
                           request_row.request_digest, request_row.decided_by, request_row.bill_group_id,
                           request_row.expires_at, request_row.created_at, requester.username
                      FROM chair_merge_request request_row
                      JOIN staff_user requester ON requester.hotel_id = request_row.hotel_id
                           AND requester.id = request_row.requested_by
                     WHERE request_row.hotel_id = ?
                       AND (request_row.requested_by = ? OR EXISTS (
                            SELECT 1 FROM chair_merge_approval approval
                             WHERE approval.hotel_id = request_row.hotel_id
                               AND approval.merge_request_id = request_row.id
                               AND approval.waiter_id = ?))
                     ORDER BY request_row.created_at DESC LIMIT 50
                    """, this::mapRequest, hotelId, actorId, actorId);
        } else {
            throw forbidden("Only a Manager or Waiter can view chair merge requests");
        }
        return rows.stream().map(row -> toView(hotelId, actorId, callerRole, row)).toList();
    }

    @Transactional
    public MergeRequestView respond(String hotelId, String actorId, String callerRole, String requestId,
            String decision) {
        rls.bindHotel(hotelId);
        if (!isWaiter(callerRole)) throw forbidden("Only a Waiter can accept or reject this request");
        RequestRecord request = lockRequest(hotelId, requestId);
        if (findApproval(hotelId, requestId, actorId) == null) {
            throw forbidden("Only an affected Waiter can respond to this request");
        }
        if (isExpired(request)) return expireAndView(hotelId, actorId, callerRole, request);
        if (!"PENDING".equals(request.state())) return toView(hotelId, actorId, callerRole, request);
        if (!"ACCEPT".equalsIgnoreCase(decision) && !"REJECT".equalsIgnoreCase(decision)) {
            throw bad("Decision must be ACCEPT or REJECT");
        }

        List<ChairRow> chairs = lockChairs(hotelId, request.chairCodes());
        if (chairs.size() != request.chairCodes().size() || chairs.stream().anyMatch(chair -> !chair.active())) {
            throw conflict("The selected chairs changed; a Manager must review this request");
        }
        if (chairs.stream().noneMatch(c -> request.requestedBy().equals(c.assignedWaiterId()))
                || activeWaiterIds(hotelId, List.of(request.requestedBy())).isEmpty()) {
            return cancelPending(hotelId, actorId, callerRole, request, "Requesting waiter no longer assigned");
        }
        List<String> assigned = chairs.stream().map(ChairRow::assignedWaiterId)
                .filter(java.util.Objects::nonNull).distinct().toList();
        if (activeWaiterIds(hotelId, assigned).size() != assigned.size()) {
            throw conflict("An assigned waiter is inactive. Ask a Manager to review this merge.");
        }
        refreshApprovals(hotelId, request, chairs);
        ApprovalRecord approval = findApproval(hotelId, request.id(), actorId);
        if (approval == null || !"PENDING".equals(approval.state())) {
            // The assignment may have changed while this request was pending. Returning the
            // refreshed view commits the new approval rows and removes stale responders.
            return toView(hotelId, actorId, callerRole, lockRequest(hotelId, request.id()));
        }

        if ("REJECT".equalsIgnoreCase(decision)) {
            jdbc.update("""
                    UPDATE chair_merge_approval SET state = 'REJECTED', responded_at = clock_timestamp()
                     WHERE hotel_id = ? AND merge_request_id = ? AND waiter_id = ? AND state = 'PENDING'
                    """, hotelId, request.id(), actorId);
            jdbc.update("""
                    UPDATE chair_merge_request SET state = 'REJECTED', updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND state = 'PENDING'
                    """, hotelId, request.id());
            audit.record(hotelId, actorId, "CHAIR_MERGE_REJECTED", "ChairMergeRequest", request.id(),
                    "PENDING", "Waiter rejected the merge request");
            publishUpdate(hotelId, request.id(), "REJECTED");
            return toView(hotelId, actorId, callerRole, lockRequest(hotelId, request.id()));
        }

        jdbc.update("""
                UPDATE chair_merge_approval SET state = 'ACCEPTED', responded_at = clock_timestamp()
                 WHERE hotel_id = ? AND merge_request_id = ? AND waiter_id = ? AND state = 'PENDING'
                """, hotelId, request.id(), actorId);
        audit.record(hotelId, actorId, "CHAIR_MERGE_ACCEPTED", "ChairMergeRequest", request.id(),
                "PENDING", "Waiter accepted the merge request");

        boolean allAccepted = Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT NOT EXISTS (
                    SELECT 1 FROM chair_merge_approval
                     WHERE hotel_id = ? AND merge_request_id = ? AND state = 'PENDING'
                )
                """, Boolean.class, hotelId, request.id()));
        if (allAccepted) {
            if (hasActivePayment(hotelId, request.chairCodes())) {
                throw conflict("A chair with a pending payment cannot be merged");
            }
            String operationKey = "chair-merge-approval-" + request.id();
            ChairOperationsService.OperationResult result = operations.mergeAfterWaiterApproval(
                    hotelId, request.requestedBy(), request.chairCodes(), request.targetChairCode(),
                    request.reason(), operationKey);
            jdbc.update("""
                    UPDATE chair_merge_request
                       SET state = 'APPROVED', decided_by = ?, bill_group_id = ?, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND state = 'PENDING'
                    """, actorId, result.billGroupId(), hotelId, request.id());
            jdbc.update("""
                    UPDATE chair_merge_request SET state = 'EXECUTED', updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND state = 'APPROVED'
                    """, hotelId, request.id());
            audit.record(hotelId, actorId, "CHAIR_MERGE_EXECUTED_AFTER_APPROVAL", "ChairMergeRequest",
                    request.id(), "PENDING", "All affected Waiters accepted");
            publishUpdate(hotelId, request.id(), "EXECUTED");
        } else {
            publishUpdate(hotelId, request.id(), "PENDING");
        }
        return toView(hotelId, actorId, callerRole, lockRequest(hotelId, request.id()));
    }

    @Transactional
    public MergeRequestView cancel(String hotelId, String actorId, String role, String requestId) {
        rls.bindHotel(hotelId);
        RequestRecord request = lockRequest(hotelId, requestId);
        if (!isWaiter(role) || !actorId.equals(request.requestedBy())) {
            throw forbidden("Only the requesting waiter can cancel this request");
        }
        if (isExpired(request)) return expireAndView(hotelId, actorId, role, request);
        return cancelPending(hotelId, actorId, role, request, "Request withdrawn");
    }

    private MergeRequestView cancelPending(String hotelId, String actorId, String role,
            RequestRecord request, String reason) {
        int changed = jdbc.update("""
                UPDATE chair_merge_request SET state = 'CANCELLED', updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND state IN ('PENDING', 'ESCALATED')
                """, hotelId, request.id());
        if (changed == 1) {
            audit.record(hotelId, actorId, "CHAIR_MERGE_CANCELLED", "ChairMergeRequest", request.id(),
                    request.state(), reason);
            publishUpdate(hotelId, request.id(), "CANCELLED");
        }
        return toView(hotelId, actorId, role, lockRequest(hotelId, request.id()));
    }

    @Transactional
    public MergeRequestView escalate(String hotelId, String actorId, String callerRole, String requestId) {
        rls.bindHotel(hotelId);
        if (!isWaiter(callerRole)) throw forbidden("Only the requesting Waiter can escalate this request");
        RequestRecord request = lockRequest(hotelId, requestId);
        if (!request.requestedBy().equals(actorId)) throw forbidden("Only the requesting Waiter can escalate this request");
        if ("REJECTED".equals(request.state()) && request.decidedBy() == null && !isExpired(request)) {
            jdbc.update("""
                    UPDATE chair_merge_request SET state = 'ESCALATED', updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND state = 'REJECTED' AND decided_by IS NULL
                    """, hotelId, request.id());
            audit.record(hotelId, actorId, "CHAIR_MERGE_ESCALATED", "ChairMergeRequest", request.id(),
                    "REJECTED", "Request escalated to a Manager");
            publishUpdate(hotelId, request.id(), "ESCALATED");
        }
        return toView(hotelId, actorId, callerRole, lockRequest(hotelId, request.id()));
    }

    @Transactional
    public MergeRequestView managerDecision(String hotelId, String actorId, String callerRole, String requestId,
            String decision) {
        rls.bindHotel(hotelId);
        if (!isManager(callerRole)) throw forbidden("Only a Manager can decide an escalated merge");
        RequestRecord request = lockRequest(hotelId, requestId);
        if (isExpired(request)) return expireAndView(hotelId, actorId, callerRole, request);
        if (!("PENDING".equals(request.state()) || "ESCALATED".equals(request.state())
                || ("REJECTED".equals(request.state()) && request.decidedBy() == null))) {
            return toView(hotelId, actorId, callerRole, request);
        }
        if (!"APPROVE".equalsIgnoreCase(decision) && !"REJECT".equalsIgnoreCase(decision)) {
            throw bad("Decision must be APPROVE or REJECT");
        }
        List<ChairRow> chairs = lockChairs(hotelId, request.chairCodes());
        if (chairs.size() != request.chairCodes().size() || chairs.stream().anyMatch(chair -> !chair.active())) {
            throw conflict("The selected chairs are no longer active");
        }
        if ("REJECT".equalsIgnoreCase(decision)) {
            jdbc.update("""
                    UPDATE chair_merge_request
                       SET state = 'REJECTED', decided_by = ?, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                    """, actorId, hotelId, request.id());
            audit.record(hotelId, actorId, "CHAIR_MERGE_MANAGER_REJECTED", "ChairMergeRequest", request.id(),
                    request.state(), "Manager rejected the merge request");
            publishUpdate(hotelId, request.id(), "REJECTED");
            return toView(hotelId, actorId, callerRole, lockRequest(hotelId, request.id()));
        }
        if (hasActivePayment(hotelId, request.chairCodes())) {
            throw conflict("A chair with a pending payment cannot be merged");
        }
        ChairOperationsService.OperationResult result = operations.merge(
                hotelId, actorId, callerRole, request.chairCodes(), request.targetChairCode(), request.reason(),
                "chair-merge-manager-" + request.id());
        jdbc.update("""
                UPDATE chair_merge_request
                   SET state = 'APPROVED', decided_by = ?, bill_group_id = ?, updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ?
                """, actorId, result.billGroupId(), hotelId, request.id());
        jdbc.update("""
                UPDATE chair_merge_request SET state = 'EXECUTED', updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND state = 'APPROVED'
                """, hotelId, request.id());
        audit.record(hotelId, actorId, "CHAIR_MERGE_MANAGER_APPROVED", "ChairMergeRequest", request.id(),
                request.state(), "Manager approved and executed the merge");
        publishUpdate(hotelId, request.id(), "EXECUTED");
        return toView(hotelId, actorId, callerRole, lockRequest(hotelId, request.id()));
    }

    private void refreshPendingApprovals(String hotelId) {
        List<String> requestIds = jdbc.query("""
                SELECT id FROM chair_merge_request
                 WHERE hotel_id = ? AND state IN ('PENDING', 'ESCALATED')
                 ORDER BY created_at, id
                """, (rs, row) -> rs.getString("id"), hotelId);
        for (String requestId : requestIds) {
            RequestRecord request = lockRequest(hotelId, requestId);
            if (!"PENDING".equals(request.state()) && !"ESCALATED".equals(request.state())) continue;
            List<ChairRow> chairs = lockChairs(hotelId, request.chairCodes());
            if (chairs.size() == request.chairCodes().size() && chairs.stream().allMatch(ChairRow::active)) {
                refreshApprovals(hotelId, request, chairs);
            }
        }
    }

    private void refreshApprovals(String hotelId, RequestRecord request, List<ChairRow> chairs) {
        Set<String> currentWaiters = new LinkedHashSet<>();
        for (ChairRow chair : chairs) {
            if (chair.assignedWaiterId() != null && !chair.assignedWaiterId().equals(request.requestedBy())) {
                currentWaiters.add(chair.assignedWaiterId());
            }
        }
        currentWaiters.retainAll(activeWaiterIds(hotelId, new ArrayList<>(currentWaiters)));
        List<ApprovalRecord> existing = jdbc.query("""
                SELECT waiter_id, state FROM chair_merge_approval
                 WHERE hotel_id = ? AND merge_request_id = ?
                """, (rs, row) -> new ApprovalRecord(rs.getString("waiter_id"), rs.getString("state")),
                hotelId, request.id());
        Set<String> existingIds = new HashSet<>();
        for (ApprovalRecord row : existing) {
            existingIds.add(row.waiterId());
            if (!currentWaiters.contains(row.waiterId())
                    && ("PENDING".equals(row.state()) || "ACCEPTED".equals(row.state()))) {
                jdbc.update("""
                        UPDATE chair_merge_approval SET state = 'SUPERSEDED', responded_at = NULL
                         WHERE hotel_id = ? AND merge_request_id = ? AND waiter_id = ?
                        """, hotelId, request.id(), row.waiterId());
            }
        }
        for (String waiterId : currentWaiters) {
            if (!existingIds.contains(waiterId)) {
                jdbc.update("""
                        INSERT INTO chair_merge_approval (id, hotel_id, merge_request_id, waiter_id)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT (hotel_id, merge_request_id, waiter_id) DO NOTHING
                        """, UUID.randomUUID().toString(), hotelId, request.id(), waiterId);
            } else {
                jdbc.update("""
                        UPDATE chair_merge_approval SET state = 'PENDING', responded_at = NULL
                         WHERE hotel_id = ? AND merge_request_id = ? AND waiter_id = ? AND state = 'SUPERSEDED'
                        """, hotelId, request.id(), waiterId);
            }
        }
    }

    private void expirePendingRequests(String hotelId) {
        List<String> ids = jdbc.query("""
                SELECT id FROM chair_merge_request
                 WHERE hotel_id = ? AND (state IN ('PENDING', 'ESCALATED') OR (state = 'REJECTED' AND decided_by IS NULL)) AND expires_at <= clock_timestamp()
                 ORDER BY id FOR UPDATE
                """, (rs, row) -> rs.getString("id"), hotelId);
        for (String requestId : ids) expireRequest(hotelId, requestId);
    }

    private MergeRequestView expireAndView(String hotelId, String actorId, String role, RequestRecord request) {
        if (isExpired(request)) expireRequest(hotelId, request.id());
        return toView(hotelId, actorId, role, lockRequest(hotelId, request.id()));
    }

    private void expireRequest(String hotelId, String requestId) {
        int changed = jdbc.update("""
                UPDATE chair_merge_request SET state = 'EXPIRED', updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND (state IN ('PENDING', 'ESCALATED')
                       OR (state = 'REJECTED' AND decided_by IS NULL))
                   AND expires_at <= clock_timestamp()
                """, hotelId, requestId);
        if (changed == 1) publishUpdate(hotelId, requestId, "EXPIRED");
    }

    private void publishUpdate(String hotelId, String requestId, String state) {
        outbox.enqueue(hotelId, "CHAIR_MERGE_REQUEST_UPDATED", "ChairMergeRequest", requestId,
                Map.of("requestId", requestId, "state", state));
    }

    private MergeRequestView toView(String hotelId, String actorId, String role, RequestRecord request) {
        List<ApprovalView> approvals = jdbc.query("""
                SELECT waiter.username, approval.waiter_id, approval.state
                  FROM chair_merge_approval approval
                  JOIN staff_user waiter ON waiter.hotel_id = approval.hotel_id AND waiter.id = approval.waiter_id
                 WHERE approval.hotel_id = ? AND approval.merge_request_id = ?
                 ORDER BY waiter.username
                """, (rs, row) -> new ApprovalView(rs.getString("username"), rs.getString("state")),
                hotelId, request.id());
        ApprovalRecord ownApproval = isWaiter(role) ? findApproval(hotelId, request.id(), actorId) : null;
        boolean canRespond = "PENDING".equals(request.state()) && ownApproval != null
                && "PENDING".equals(ownApproval.state());
        boolean canEscalate = isWaiter(role) && request.requestedBy().equals(actorId)
                && "REJECTED".equals(request.state()) && request.decidedBy() == null;
        boolean canApprove = isManager(role) && ("PENDING".equals(request.state())
                || "ESCALATED".equals(request.state())
                || ("REJECTED".equals(request.state()) && request.decidedBy() == null));
        return new MergeRequestView(request.id(), request.requestedByName(), request.chairCodes(),
                request.targetChairCode(), request.reason(), request.state(), request.createdAt(),
                request.expiresAt(), approvals, canRespond, canEscalate, canApprove,
                isWaiter(role) && request.requestedBy().equals(actorId)
                        && ("PENDING".equals(request.state()) || "ESCALATED".equals(request.state())));
    }

    private RequestRecord findByIdempotencyKey(String hotelId, String key) {
        List<RequestRecord> rows = jdbc.query("""
                SELECT request_row.id, request_row.requested_by, request_row.chair_codes::text,
                       request_row.target_chair_code, request_row.reason, request_row.state,
                       request_row.request_digest, request_row.decided_by, request_row.bill_group_id,
                       request_row.expires_at, request_row.created_at, requester.username
                  FROM chair_merge_request request_row
                  JOIN staff_user requester ON requester.hotel_id = request_row.hotel_id
                       AND requester.id = request_row.requested_by
                 WHERE request_row.hotel_id = ? AND request_row.idempotency_key = ?
                """, this::mapRequest, hotelId, key);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private RequestRecord lockRequest(String hotelId, String requestId) {
        List<RequestRecord> rows = jdbc.query("""
                SELECT request_row.id, request_row.requested_by, request_row.chair_codes::text,
                       request_row.target_chair_code, request_row.reason, request_row.state,
                       request_row.request_digest, request_row.decided_by, request_row.bill_group_id,
                       request_row.expires_at, request_row.created_at, requester.username
                  FROM chair_merge_request request_row
                  JOIN staff_user requester ON requester.hotel_id = request_row.hotel_id
                       AND requester.id = request_row.requested_by
                 WHERE request_row.hotel_id = ? AND request_row.id = ? FOR UPDATE OF request_row
                """, this::mapRequest, hotelId, requestId);
        if (rows.isEmpty()) throw missing("Chair merge request not found");
        return rows.getFirst();
    }

    private ApprovalRecord findApproval(String hotelId, String requestId, String waiterId) {
        List<ApprovalRecord> rows = jdbc.query("""
                SELECT waiter_id, state FROM chair_merge_approval
                 WHERE hotel_id = ? AND merge_request_id = ? AND waiter_id = ?
                """, (rs, row) -> new ApprovalRecord(rs.getString("waiter_id"), rs.getString("state")),
                hotelId, requestId, waiterId);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private List<ChairRow> lockChairs(String hotelId, List<String> chairCodes) {
        String placeholders = String.join(",", java.util.Collections.nCopies(chairCodes.size(), "?"));
        List<Object> args = new ArrayList<>();
        args.add(hotelId);
        args.addAll(chairCodes);
        return jdbc.query("""
                SELECT id, chair_code, active, assigned_waiter_id
                  FROM dining_chair
                 WHERE hotel_id = ? AND upper(chair_code) IN (%s)
                 ORDER BY id FOR UPDATE
                """.formatted(placeholders), (rs, row) -> new ChairRow(rs.getString("id"),
                rs.getString("chair_code"), rs.getBoolean("active"), rs.getString("assigned_waiter_id")),
                args.toArray());
    }

    private List<String> activeWaiterIds(String hotelId, List<String> ids) {
        if (ids.isEmpty()) return List.of();
        String placeholders = String.join(",", java.util.Collections.nCopies(ids.size(), "?"));
        List<Object> args = new ArrayList<>();
        args.add(hotelId);
        args.addAll(ids);
        return jdbc.query("""
                SELECT DISTINCT staff.id
                  FROM staff_user staff
                  JOIN hotel_role role ON role.hotel_id = staff.hotel_id AND role.id = staff.role_id
                 WHERE staff.hotel_id = ? AND staff.id IN (%s)
                   AND staff.status = 'ACTIVE' AND role.name = 'WAITER'
                 ORDER BY staff.id
                """.formatted(placeholders), (rs, row) -> rs.getString("id"), args.toArray());
    }

    private boolean hasActivePayment(String hotelId, List<String> chairCodes) {
        String placeholders = String.join(",", java.util.Collections.nCopies(chairCodes.size(), "?"));
        List<Object> args = new ArrayList<>();
        args.add(hotelId);
        args.add(hotelId);
        args.addAll(chairCodes);
        Boolean active = jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM pos_order order_row
                    JOIN dining_chair chair ON chair.hotel_id = order_row.hotel_id AND chair.id = order_row.chair_id
                     WHERE order_row.hotel_id = ? AND chair.hotel_id = ?
                       AND upper(chair.chair_code) IN (%s)
                       AND order_row.active_customer_payment_id IS NOT NULL
                       AND (order_row.active_customer_payment_expires_at IS NULL
                            OR order_row.active_customer_payment_expires_at > clock_timestamp())
                )
                """.formatted(placeholders), Boolean.class, args.toArray());
        return Boolean.TRUE.equals(active);
    }

    private RequestRecord mapRequest(java.sql.ResultSet rs, int row) throws java.sql.SQLException {
        java.sql.Timestamp created = rs.getTimestamp("created_at");
        java.sql.Timestamp expires = rs.getTimestamp("expires_at");
        return new RequestRecord(rs.getString("id"), rs.getString("requested_by"),
                readCodes(rs.getString("chair_codes")), rs.getString("target_chair_code"),
                rs.getString("reason"), rs.getString("state"), rs.getString("request_digest"),
                rs.getString("decided_by"), rs.getString("bill_group_id"),
                expires == null ? Instant.EPOCH : expires.toInstant(),
                created == null ? Instant.EPOCH : created.toInstant(), rs.getString("username"));
    }

    private List<String> readCodes(String json) {
        try {
            return mapper.readValue(json, new TypeReference<List<String>>() { });
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Stored chair merge request codes are invalid", ex);
        }
    }

    private String writeCodes(List<String> codes) {
        try {
            return mapper.writeValueAsString(codes);
        } catch (JsonProcessingException ex) {
            throw new IllegalArgumentException("Chair merge request could not be serialized", ex);
        }
    }

    private static List<String> normalizeCodes(List<String> raw) {
        if (raw == null) throw bad("Merge requires 2 to 10 unique chairs");
        List<String> result = new ArrayList<>();
        for (String value : raw) {
            String code = normalizeCode(value);
            if (result.contains(code)) throw bad("Merge chair codes must be unique");
            result.add(code);
        }
        return List.copyOf(result);
    }

    private static String normalizeCode(String value) {
        if (value == null || value.isBlank() || value.trim().length() > 32) {
            throw bad("Valid chair codes are required");
        }
        return value.trim().toUpperCase(java.util.Locale.ROOT);
    }

    private static String cleanRequired(String value, int max, String message) {
        if (value == null || value.isBlank() || value.trim().length() > max) throw bad(message);
        return value.trim();
    }

    private static String digest(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private static boolean isExpired(RequestRecord request) {
        return ("PENDING".equals(request.state()) || "ESCALATED".equals(request.state())
                || ("REJECTED".equals(request.state()) && request.decidedBy() == null))
                && !request.expiresAt().isAfter(Instant.now());
    }

    private static boolean isWaiter(String role) {
        return role != null && ("WAITER".equalsIgnoreCase(role) || "ROLE_WAITER".equalsIgnoreCase(role));
    }

    private static boolean isManager(String role) {
        return role != null && ("MANAGER".equalsIgnoreCase(role) || "ROLE_MANAGER".equalsIgnoreCase(role));
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException forbidden(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }

    private static ResponseStatusException missing(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    public record MergeRequestResult(String requestId, String state,
            ChairOperationsService.OperationResult operation) { }

    public record MergeRequestView(String requestId, String requestedBy, List<String> chairCodes,
            String targetChairCode, String reason, String state, Instant createdAt, Instant expiresAt,
            List<ApprovalView> approvals, boolean canRespond, boolean canEscalate, boolean canApprove, boolean canCancel) { }

    public record ApprovalView(String waiterName, String state) { }

    private record ChairRow(String id, String chairCode, boolean active, String assignedWaiterId) { }
    private record ApprovalRecord(String waiterId, String state) { }
    private record RequestRecord(String id, String requestedBy, List<String> chairCodes,
            String targetChairCode, String reason, String state, String requestDigest,
            String decidedBy, String billGroupId, Instant expiresAt, Instant createdAt,
            String requestedByName) { }
}
