package com.nelja.urqr.billing.operations;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Transactional chair-session movement. Order, item, payment, and receipt identifiers are preserved. */
@Service
public class ChairOperationsService {

    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final AuditService audit;
    private final OutboxWriter outbox;
    private final ObjectMapper mapper;

    public ChairOperationsService(JdbcTemplate jdbc, HotelRlsContext rls, AuditService audit,
            OutboxWriter outbox, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.rls = rls;
        this.audit = audit;
        this.outbox = outbox;
        this.mapper = mapper;
    }

    @Transactional
    public OperationResult transfer(String hotelId, String actorId, String sourceCode, String targetCode,
            String reason, String idempotencyKey) {
        rls.bindHotel(hotelId);
        validateReason(reason);
        OperationResult cached = claim(hotelId, idempotencyKey, "TRANSFER");
        if (cached != null) return cached;
        List<Chair> chairs = lockChairs(hotelId, List.of(sourceCode, targetCode));
        Chair source = findChair(chairs, sourceCode);
        Chair target = findChair(chairs, targetCode);
        requireActive(source);
        requireActive(target);
        if (source.id().equals(target.id())) throw bad("Source and target chair must be different");
        Session session = activeSession(hotelId, source.id(), true);
        if (session == null) throw conflict("The source chair has no active service session");
        if (activeSession(hotelId, target.id(), true) != null) {
            throw conflict("The destination chair already has an active service session");
        }
        if (target.activeSessionTokenHash() != null) {
            throw conflict("The destination chair is locked by an active QR session");
        }
        List<String> orderIds = sessionOrders(hotelId, session.id());
        lockOrders(hotelId, orderIds);
        assertNoActivePayment(hotelId, session.id());
        moveSession(hotelId, actorId, source, target, session, "TRANSFER", reason);
        OperationResult result = new OperationResult("TRANSFER", List.of(source.chairCode()),
                target.chairCode(), List.of(session.id()), orderIds, null, Instant.now());
        saveResult(hotelId, idempotencyKey, result);
        return result;
    }

    /** Merge source chair sessions into one destination chair and one active bill group. */
    @Transactional
    public OperationResult merge(String hotelId, String actorId, List<String> sourceCodes, String targetCode,
            String reason, String idempotencyKey) {
        rls.bindHotel(hotelId);
        validateReason(reason);
        if (sourceCodes == null || sourceCodes.size() < 2 || sourceCodes.size() > 10) {
            throw bad("Merge requires 2 to 10 source chairs");
        }
        List<String> normalized = sourceCodes.stream().map(ChairOperationsService::normalizeCode).distinct().toList();
        if (normalized.size() != sourceCodes.size()) throw bad("Merge chair codes must be unique");
        String target = normalizeCode(targetCode);
        if (!normalized.contains(target)) throw bad("The target chair must be one of the chairs being merged");
        OperationResult cached = claim(hotelId, idempotencyKey, "MERGE");
        if (cached != null) return cached;

        List<Chair> chairs = lockChairs(hotelId, normalized);
        if (chairs.size() != normalized.size()) throw missing("One or more chairs were not found in this hotel");
        chairs.forEach(ChairOperationsService::requireActive);
        Chair targetChair = findChair(chairs, target);
        Map<String, Session> sessionsByChair = new LinkedHashMap<>();
        for (Chair chair : chairs) {
            Session session = activeSession(hotelId, chair.id(), true);
            if (session == null) throw conflict("Every chair in a merge must have an active service session");
            assertNoActivePayment(hotelId, session.id());
            if (activeBillGroup(hotelId, chair.id())) {
                throw conflict("A chair already belongs to an open bill group; settle or split it first");
            }
            sessionsByChair.put(chair.chairCode(), session);
        }
        Session targetSession = sessionsByChair.get(targetChair.chairCode());
        List<String> orderIds = new ArrayList<>();
        Map<String, String> orderChairCodes = new LinkedHashMap<>();
        for (Chair chair : chairs) {
            for (String orderId : sessionOrders(hotelId, sessionsByChair.get(chair.chairCode()).id())) {
                orderIds.add(orderId);
                orderChairCodes.put(orderId, chair.chairCode());
            }
        }
        if (orderIds.isEmpty()) throw conflict("Chair merge requires at least one open order");
        lockOrders(hotelId, orderIds);
        for (Session session : sessionsByChair.values()) assertNoActivePayment(hotelId, session.id());

        String groupId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO chair_bill_group(id, hotel_id, status, idempotency_key, created_by)
                VALUES (?, ?, 'OPEN', ?, ?)
                """, groupId, hotelId, idempotencyKey, actorId);
        for (Chair chair : chairs) {
            jdbc.update("""
                    INSERT INTO chair_bill_group_member(id, hotel_id, bill_group_id, chair_id)
                    VALUES (?, ?, ?, ?)
                    """, UUID.randomUUID().toString(), hotelId, groupId, chair.id());
            Session session = sessionsByChair.get(chair.chairCode());
        }
        for (String orderId : orderIds) {
            jdbc.update("""
                    INSERT INTO chair_bill_group_order(id, hotel_id, bill_group_id, order_id)
                    VALUES (?, ?, ?, ?)
                    """, UUID.randomUUID().toString(), hotelId, groupId, orderId);
            outbox.enqueue(hotelId, "CHAIR_BILL_GROUP_CHANGED", "Order", orderId,
                    Map.of("orderId", orderId, "billGroupId", groupId,
                            "chairCode", orderChairCodes.get(orderId), "billAnchorChairCode", targetChair.chairCode(),
                            "operation", "MERGE"));
        }
        audit.record(hotelId, actorId, "CHAIR_BILLS_MERGED", "ChairBillGroup", groupId,
                null, String.join(",", normalized) + " -> " + targetChair.chairCode());
        OperationResult result = new OperationResult("MERGE", normalized, targetChair.chairCode(),
                sessionsByChair.values().stream().map(Session::id).toList(), orderIds, groupId, Instant.now());
        saveResult(hotelId, idempotencyKey, result);
        return result;
    }

    /** Split selected unpaid orders from one chair session to another chair in the same hotel. */
    @Transactional
    public OperationResult split(String hotelId, String actorId, String sourceCode, String targetCode,
            List<String> orderIds, String reason, String idempotencyKey) {
        rls.bindHotel(hotelId);
        validateReason(reason);
        if (orderIds == null || orderIds.isEmpty() || orderIds.size() > 100
                || orderIds.stream().distinct().count() != orderIds.size()) {
            throw bad("Split requires 1 to 100 unique order IDs");
        }
        OperationResult cached = claim(hotelId, idempotencyKey, "SPLIT");
        if (cached != null) return cached;
        List<Chair> chairs = lockChairs(hotelId, List.of(sourceCode, targetCode));
        Chair source = findChair(chairs, sourceCode);
        Chair target = findChair(chairs, targetCode);
        requireActive(source);
        requireActive(target);
        if (source.id().equals(target.id())) throw bad("Source and target chair must be different");
        Session sourceSession = activeSession(hotelId, source.id(), true);
        if (sourceSession == null) throw conflict("The source chair has no active service session");
        Session targetSession = activeSession(hotelId, target.id(), true);
        if (targetSession == null) {
            if (target.activeSessionTokenHash() != null) {
                throw conflict("The destination chair is locked by an active QR session");
            }
            targetSession = createSession(hotelId, actorId, target);
        }
        assertNoActivePayment(hotelId, sourceSession.id());
        assertNoActivePayment(hotelId, targetSession.id());
        String sourceGroupId = activeBillGroupId(hotelId, source.id());
        String targetGroupId = activeBillGroupId(hotelId, target.id());
        if (targetGroupId != null && !targetGroupId.equals(sourceGroupId)) {
            throw conflict("The destination chair belongs to a different open bill group");
        }

        List<String> normalizedIds = orderIds.stream().map(String::trim).toList();
        String placeholders = String.join(",", java.util.Collections.nCopies(normalizedIds.size(), "?"));
        List<Object> args = new ArrayList<>(List.of(hotelId, sourceSession.id()));
        args.addAll(normalizedIds);
        List<SplitOrder> selected = jdbc.query("""
                SELECT id, order_number, payment_status, status, grand_total
                  FROM pos_order
                 WHERE hotel_id = ? AND service_session_id = ? AND id IN (%s)
                 ORDER BY id FOR UPDATE
                """.formatted(placeholders), (rs, row) -> new SplitOrder(rs.getString("id"),
                rs.getString("order_number"), rs.getString("payment_status"), rs.getString("status"),
                rs.getBigDecimal("grand_total")), args.toArray());
        if (selected.size() != normalizedIds.size()) {
            throw conflict("Every selected order must belong to the source chair session");
        }
        assertNoActivePayment(hotelId, sourceSession.id());
        assertNoActivePayment(hotelId, targetSession.id());
        for (SplitOrder order : selected) {
            if (!"UNPAID".equals(order.paymentStatus()) || !"OPEN".equals(order.status())) {
                throw conflict("Only open, fully unpaid orders can be split between chairs");
            }
            Boolean hasPayments = jdbc.queryForObject(
                    "SELECT EXISTS (SELECT 1 FROM payment WHERE hotel_id = ? AND order_id = ?)",
                    Boolean.class, hotelId, order.id());
            if (Boolean.TRUE.equals(hasPayments)) throw conflict("Orders with payment history cannot be split");
        }
        for (SplitOrder order : selected) {
            if (sourceGroupId != null) {
                jdbc.update("""
                        UPDATE chair_bill_group_order SET active=FALSE,removed_at=clock_timestamp()
                         WHERE hotel_id=? AND order_id=? AND bill_group_id=? AND active=TRUE
                        """, hotelId, order.id(), sourceGroupId);
            }
            jdbc.update("""
                    UPDATE pos_order SET chair_id = ?, table_id = NULL, service_session_id = ?,
                           updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                     """, target.id(), targetSession.id(), hotelId, order.id());
            recordHistory(hotelId, sourceSession.id(), "SPLIT", source.id(), target.id(), actorId, reason);
            outbox.enqueue(hotelId, "CHAIR_ORDER_SPLIT", "Order", order.id(),
                    Map.of("orderId", order.id(), "splitFromChairCode", source.chairCode(),
                            "chairCode", target.chairCode(), "billGroupId", sourceGroupId == null ? "" : sourceGroupId));
        }
        if (sourceGroupId != null) {
            jdbc.update("""
                    UPDATE chair_bill_group_member member SET active=FALSE,removed_at=clock_timestamp()
                     WHERE member.hotel_id=? AND member.bill_group_id=? AND member.chair_id=? AND member.active=TRUE
                       AND NOT EXISTS (SELECT 1 FROM chair_bill_group_order group_order
                           JOIN pos_order order_row ON order_row.hotel_id=group_order.hotel_id
                                AND order_row.id=group_order.order_id
                        WHERE group_order.hotel_id=member.hotel_id AND group_order.bill_group_id=member.bill_group_id
                          AND group_order.active=TRUE AND order_row.chair_id=member.chair_id)
                    """, hotelId, sourceGroupId, source.id());
        }
        audit.record(hotelId, actorId, "CHAIR_ORDERS_SPLIT", "ChairBillGroup",
                sourceGroupId == null ? sourceSession.id() : sourceGroupId,
                source.chairCode(), target.chairCode());
        OperationResult result = new OperationResult("SPLIT", List.of(source.chairCode()), target.chairCode(),
                List.of(sourceSession.id(), targetSession.id()), selected.stream().map(SplitOrder::id).toList(),
                sourceGroupId, Instant.now());
        saveResult(hotelId, idempotencyKey, result);
        return result;
    }

    @Transactional(readOnly = true)
    public SessionView session(String hotelId, String chairCode) {
        rls.bindHotel(hotelId);
        List<Chair> chairs = jdbc.query("""
                SELECT id, chair_code, active, assigned_waiter_id, physical_table_id,
                       active_session_token_hash
                  FROM dining_chair WHERE hotel_id = ? AND chair_code = ?
                """, ChairOperationsService::mapChair, hotelId, normalizeCode(chairCode));
        if (chairs.isEmpty()) throw missing("Chair not found");
        Chair chair = chairs.getFirst();
        Session active = activeSession(hotelId, chair.id(), false);
        if (active == null) return new SessionView(chair.chairCode(), null, false, 0, List.of(), null);
        List<String> orderIds = sessionOrders(hotelId, active.id());
        List<String> groupIds = jdbc.query("""
                SELECT g.id FROM chair_bill_group g
                JOIN chair_bill_group_member m ON m.hotel_id = g.hotel_id AND m.bill_group_id = g.id
                WHERE g.hotel_id = ? AND m.chair_id = ? AND m.active = TRUE AND g.status = 'OPEN'
                ORDER BY g.created_at DESC LIMIT 1
                """, (rs, row) -> rs.getString(1), hotelId, chair.id());
        return new SessionView(chair.chairCode(), active.id(), true, active.version(), orderIds,
                groupIds.isEmpty() ? null : groupIds.getFirst());
    }

    /** Called from order creation to attach new chair orders to the current physical visit. */
    @Transactional
    public String getOrCreateSession(String hotelId, String actorId, String chairId, String waiterId) {
        List<String> ids = jdbc.query("""
                SELECT id FROM service_session WHERE hotel_id = ? AND chair_id = ? AND state = 'ACTIVE'
                 FOR UPDATE
                """, (rs, row) -> rs.getString(1), hotelId, chairId);
        if (!ids.isEmpty()) return ids.getFirst();
        String sessionId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO service_session(id, hotel_id, chair_id, opened_by, assigned_waiter_id)
                VALUES (?, ?, ?, ?, ?)
                """, sessionId, hotelId, chairId, actorId, waiterId);
        return sessionId;
    }

    private void moveSession(String hotelId, String actorId, Chair source, Chair target, Session session,
            String action, String reason) {
        int lockMoved = jdbc.update("""
                UPDATE dining_chair target
                   SET active_session_token_hash = source.active_session_token_hash,
                       session_locked_at = source.session_locked_at,
                       updated_at = clock_timestamp()
                  FROM dining_chair source
                 WHERE target.hotel_id = ? AND target.id = ? AND source.hotel_id = ? AND source.id = ?
                   AND target.active_session_token_hash IS NULL
                """, hotelId, target.id(), hotelId, source.id());
        if (lockMoved != 1) {
            throw conflict("The destination chair became locked; retry the operation");
        }
        jdbc.update("""
                UPDATE dining_chair SET active_session_token_hash = NULL, session_locked_at = NULL,
                       updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ?
                """, hotelId, source.id());
        jdbc.update("""
                 UPDATE pos_order SET chair_id = ?, table_id = NULL, updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND service_session_id = ? AND vacated_at IS NULL
                 """, target.id(), hotelId, session.id());
        jdbc.update("""
                UPDATE service_session SET chair_id = ?, assigned_waiter_id = ?, version = version + 1,
                       updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND state = 'ACTIVE'
                """, target.id(), target.assignedWaiterId(), hotelId, session.id());
        recordHistory(hotelId, session.id(), action, source.id(), target.id(), actorId, reason);
        List<String> ids = sessionOrders(hotelId, session.id());
        for (String orderId : ids) {
            outbox.enqueue(hotelId, "CHAIR_SESSION_MOVED", "Order", orderId,
                    Map.of("orderId", orderId, "sourceChairCode", source.chairCode(),
                            "chairCode", target.chairCode(), "operation", action));
            outbox.enqueue(hotelId, "CUSTOMER_ORDER_STATUS_CHANGED", "Order", orderId,
                    Map.of("orderId", orderId, "chairCode", target.chairCode(), "itemsUpdated", true,
                            "updatedAt", Instant.now().toString()));
        }
        audit.record(hotelId, actorId, "CHAIR_SESSION_TRANSFERRED", "ServiceSession", session.id(),
                source.chairCode(), target.chairCode() + ": " + reason.trim());
    }

    private void assertNoActivePayment(String hotelId, String sessionId) {
        Boolean active = jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM pos_order
                     WHERE hotel_id = ? AND service_session_id = ?
                       AND active_customer_payment_id IS NOT NULL
                       AND active_customer_payment_expires_at > clock_timestamp()
                )
                """, Boolean.class, hotelId, sessionId);
        if (Boolean.TRUE.equals(active)) {
            throw conflict("A chair session with an active customer payment cannot be moved");
        }
    }

    private void lockOrders(String hotelId, List<String> orderIds) {
        if (orderIds.isEmpty()) return;
        String placeholders = String.join(",", java.util.Collections.nCopies(orderIds.size(), "?"));
        List<Object> args = new ArrayList<>();
        args.add(hotelId);
        args.addAll(orderIds.stream().sorted().toList());
        List<String> locked = jdbc.query("""
                SELECT id FROM pos_order WHERE hotel_id = ? AND id IN (%s)
                 ORDER BY id FOR UPDATE
                """.formatted(placeholders), (rs, row) -> rs.getString(1), args.toArray());
        if (locked.size() != orderIds.size()) throw conflict("One or more session orders changed; retry the operation");
    }

    private boolean activeBillGroup(String hotelId, String chairId) {
        Boolean active = jdbc.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM chair_bill_group_member m
                    JOIN chair_bill_group g ON g.hotel_id = m.hotel_id AND g.id = m.bill_group_id
                    WHERE m.hotel_id = ? AND m.chair_id = ? AND m.active = TRUE AND g.status = 'OPEN'
                )
                """, Boolean.class, hotelId, chairId);
        return Boolean.TRUE.equals(active);
    }

    private String activeBillGroupId(String hotelId, String chairId) {
        List<String> groups = jdbc.query("""
                SELECT group_row.id FROM chair_bill_group_member member
                JOIN chair_bill_group group_row ON group_row.hotel_id=member.hotel_id
                     AND group_row.id=member.bill_group_id
                 WHERE member.hotel_id=? AND member.chair_id=? AND member.active=TRUE AND group_row.status='OPEN'
                 ORDER BY group_row.created_at DESC LIMIT 1
                """, (rs, row) -> rs.getString(1), hotelId, chairId);
        return groups.isEmpty() ? null : groups.getFirst();
    }

    private Session activeSession(String hotelId, String chairId, boolean forUpdate) {
        String suffix = forUpdate ? " FOR UPDATE" : "";
        List<Session> found = jdbc.query("""
                SELECT id, chair_id, assigned_waiter_id, version
                  FROM service_session
                 WHERE hotel_id = ? AND chair_id = ? AND state = 'ACTIVE'
                """ + suffix, (rs, row) -> new Session(rs.getString("id"), rs.getString("chair_id"),
                rs.getString("assigned_waiter_id"), rs.getLong("version")), hotelId, chairId);
        return found.isEmpty() ? null : found.getFirst();
    }

    private List<String> sessionOrders(String hotelId, String sessionId) {
        return jdbc.query("""
                SELECT id FROM pos_order WHERE hotel_id = ? AND service_session_id = ? AND vacated_at IS NULL
                 ORDER BY id
                """, (rs, row) -> rs.getString(1), hotelId, sessionId);
    }

    private Session createSession(String hotelId, String actorId, Chair chair) {
        String id = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO service_session(id,hotel_id,chair_id,opened_by,assigned_waiter_id) VALUES (?,?,?,?,?)",
                id, hotelId, chair.id(), actorId, chair.assignedWaiterId());
        return new Session(id, chair.id(), chair.assignedWaiterId(), 0);
    }

    private List<Chair> lockChairs(String hotelId, List<String> codes) {
        List<String> normalized = codes.stream().map(ChairOperationsService::normalizeCode).distinct().toList();
        if (normalized.size() != codes.size()) throw bad("Chair codes must be unique");
        String placeholders = String.join(",", java.util.Collections.nCopies(normalized.size(), "?"));
        List<Object> args = new ArrayList<>();
        args.add(hotelId);
        args.addAll(normalized);
        return jdbc.query("""
                SELECT id, chair_code, active, assigned_waiter_id, physical_table_id,
                       active_session_token_hash
                  FROM dining_chair WHERE hotel_id = ? AND chair_code IN (%s)
                 ORDER BY id FOR UPDATE
                """.formatted(placeholders), ChairOperationsService::mapChair, args.toArray());
    }

    private static Chair mapChair(ResultSet rs, int row) throws SQLException {
        return new Chair(rs.getString("id"), rs.getString("chair_code"), rs.getBoolean("active"),
                rs.getString("assigned_waiter_id"), rs.getString("physical_table_id"),
                rs.getString("active_session_token_hash"));
    }

    private static Chair findChair(List<Chair> chairs, String code) {
        String normalized = normalizeCode(code);
        return chairs.stream().filter(chair -> normalized.equals(chair.chairCode())).findFirst()
                .orElseThrow(() -> missing("Chair not found in this hotel: " + normalized));
    }

    private static void requireActive(Chair chair) {
        if (!chair.active()) throw conflict("Inactive chairs cannot participate in an operation");
    }

    private static String normalizeCode(String code) {
        if (code == null || !code.trim().toUpperCase(java.util.Locale.ROOT).matches("[A-Z]{4}[1-9][0-9]{0,4}")) {
            throw bad("Chair code is invalid");
        }
        return code.trim().toUpperCase(java.util.Locale.ROOT);
    }

    private static void validateReason(String reason) {
        if (reason == null || reason.isBlank() || reason.trim().length() > 500) {
            throw bad("A reason of 1 to 500 characters is required");
        }
    }

    private OperationResult claim(String hotelId, String key, String operation) {
        if (key == null || key.isBlank() || key.trim().length() > 96) throw bad("Idempotency-Key is required");
        jdbc.update("""
                INSERT INTO chair_operation_idempotency(hotel_id,idempotency_key,operation)
                VALUES (?,?,?) ON CONFLICT (hotel_id,idempotency_key) DO NOTHING
                """, hotelId, key.trim(), operation);
        List<IdempotentRow> rows = jdbc.query("""
                SELECT operation, response::text AS response FROM chair_operation_idempotency
                 WHERE hotel_id = ? AND idempotency_key = ? FOR UPDATE
                """, (rs, row) -> new IdempotentRow(rs.getString("operation"), rs.getString("response")),
                hotelId, key.trim());
        if (rows.isEmpty()) throw conflict("Could not reserve the operation idempotency key");
        IdempotentRow row = rows.getFirst();
        if (!operation.equals(row.operation())) throw conflict("Idempotency-Key was used for another operation");
        if (row.response() == null) return null;
        try {
            return mapper.readValue(row.response(), OperationResult.class);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Stored chair operation response is invalid", exception);
        }
    }

    private void saveResult(String hotelId, String key, OperationResult result) {
        try {
            jdbc.update("""
                    UPDATE chair_operation_idempotency SET response = ?::jsonb
                     WHERE hotel_id = ? AND idempotency_key = ?
                    """, mapper.writeValueAsString(result), hotelId, key.trim());
        } catch (JsonProcessingException exception) {
            throw new IllegalArgumentException("Chair operation response could not be serialized", exception);
        }
    }

    private void recordHistory(String hotelId, String sessionId, String action, String sourceChairId,
            String targetChairId, String actorId, String reason) {
        jdbc.update("""
                INSERT INTO session_location_history(id,hotel_id,service_session_id,action,
                    source_chair_id,target_chair_id,actor_id,reason)
                VALUES (?,?,?,?,?,?,?,?)
                """, UUID.randomUUID().toString(), hotelId, sessionId, action,
                sourceChairId, targetChairId, actorId, reason.trim());
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException missing(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    public record OperationResult(String operation, List<String> sourceChairCodes, String targetChairCode,
            List<String> sessionIds, List<String> orderIds, String billGroupId, Instant completedAt) { }
    public record SessionView(String chairCode, String sessionId, boolean active, long version,
            List<String> orderIds, String billGroupId) { }
    private record Chair(String id, String chairCode, boolean active, String assignedWaiterId,
            String physicalTableId, String activeSessionTokenHash) { }
    private record Session(String id, String chairId, String assignedWaiterId, long version) { }
    private record SplitOrder(String id, String orderNumber, String paymentStatus, String status,
            java.math.BigDecimal total) { }
    private record IdempotentRow(String operation, String response) { }
}
