package com.nelja.urqr.billing.operations;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Cash drawer sessions and immutable close snapshots. */
@Service
public class CashierShiftService {
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final AuditService audit;
    private final ObjectMapper mapper;
    private final WaiterChairAssignmentGuard waiterAssignments;

    public CashierShiftService(JdbcTemplate jdbc, HotelRlsContext rls, AuditService audit, ObjectMapper mapper,
            WaiterChairAssignmentGuard waiterAssignments) {
        this.jdbc = jdbc;
        this.rls = rls;
        this.audit = audit;
        this.mapper = mapper;
        this.waiterAssignments = waiterAssignments;
    }

    @Transactional
    public ShiftView open(String hotelId, String actorId, String drawerCode, BigDecimal openingFloat) {
        rls.bindHotel(hotelId);
        String drawer = required(drawerCode, 48, "Drawer code");
        money(openingFloat, "Opening float");
        String id = UUID.randomUUID().toString();
        int inserted = jdbc.update("""
                INSERT INTO cashier_shift(id,hotel_id,operator_id,drawer_code,opening_float,business_date)
                VALUES (?,?,?,?,?,CURRENT_DATE)
                ON CONFLICT DO NOTHING
                """, id, hotelId, actorId, drawer, openingFloat);
        if (inserted != 1) throw conflict("This drawer already has an open shift");
        audit.record(hotelId, actorId, "CASHIER_SHIFT_OPENED", "CashierShift", id, null,
                "Opening float " + openingFloat.toPlainString());
        return findShift(hotelId, id, false);
    }

    @Transactional(readOnly = true)
    public ShiftView current(String hotelId, String actorId, String drawerCode) {
        rls.bindHotel(hotelId);
        String query = """
                SELECT id,operator_id,drawer_code,state,opening_float,closing_count,expected_cash,variance,
                       business_date,opened_at,closed_at
                  FROM cashier_shift WHERE hotel_id=? AND operator_id=? AND state='OPEN'
                """;
        List<ShiftView> shifts;
        if (drawerCode == null || drawerCode.isBlank()) {
            shifts = jdbc.query(query + " ORDER BY opened_at DESC LIMIT 1", (rs, row) -> map(rs), hotelId, actorId);
        } else {
            shifts = jdbc.query(query + " AND drawer_code=? ORDER BY opened_at DESC LIMIT 1",
                    (rs, row) -> map(rs), hotelId, actorId, drawerCode.trim());
        }
        return shifts.isEmpty() ? null : shifts.getFirst();
    }

    @Transactional(readOnly = true)
    public List<ShiftView> listForManager(String hotelId, String state) {
        rls.bindHotel(hotelId);
        String filter = state == null || state.isBlank() ? null : state.trim().toUpperCase(java.util.Locale.ROOT);
        if (filter != null && !List.of("OPEN", "CLOSED").contains(filter)) {
            throw bad("Shift state must be OPEN or CLOSED");
        }
        String query = """
                SELECT id,operator_id,drawer_code,state,opening_float,closing_count,expected_cash,variance,
                       business_date,opened_at,closed_at
                  FROM cashier_shift WHERE hotel_id=?
                """;
        if (filter == null) {
            return jdbc.query(query + " ORDER BY opened_at DESC LIMIT 100", (rs, row) -> map(rs), hotelId);
        }
        return jdbc.query(query + " AND state=? ORDER BY opened_at DESC LIMIT 100",
                (rs, row) -> map(rs), hotelId, filter);
    }

    @Transactional
    public String recordCashSale(String hotelId, String actorId, String paymentId, BigDecimal amount) {
        return recordPaymentForShift(hotelId, actorId, paymentId, amount, true);
    }

    @Transactional
    public String recordPaymentForShift(String hotelId, String actorId, String paymentId, BigDecimal amount,
            boolean cashSale) {
        rls.bindHotel(hotelId);
        List<String> shifts = jdbc.query("""
                SELECT id FROM cashier_shift WHERE hotel_id=? AND operator_id=? AND state='OPEN'
                 ORDER BY opened_at DESC LIMIT 1 FOR UPDATE
                """, (rs, row) -> rs.getString(1), hotelId, actorId);
        if (shifts.isEmpty()) {
            if (cashSale) {
                throw conflict("Open a cashier shift before recording cash payments");
            }
            return null;
        }
        String shiftId = shifts.getFirst();
        int attributed = jdbc.update("""
                UPDATE payment SET cashier_shift_id=?
                 WHERE hotel_id=? AND id=? AND (cashier_shift_id IS NULL OR cashier_shift_id=?)
                """, shiftId, hotelId, paymentId, shiftId);
        if (attributed != 1) throw conflict("Cash payment was not found or belongs to another shift");
        if (cashSale) {
            jdbc.update("""
                    INSERT INTO cash_movement(id,hotel_id,shift_id,payment_id,movement_type,amount,reason,actor_id,idempotency_key)
                    VALUES (?,?,?,?,'CASH_SALE',?,'Recorded cash payment',?,?)
                    ON CONFLICT (hotel_id,idempotency_key) DO NOTHING
                    """, UUID.randomUUID().toString(), hotelId, shiftId, paymentId, amount, actorId, "PAYMENT:" + paymentId);
        }
        return shiftId;
    }

    @Transactional
    public ShiftView addMovement(String hotelId, String actorId, String callerRole, String shiftId, String type,
            BigDecimal amount, String reason, String key) {
        rls.bindHotel(hotelId);
        String normalizedType = type == null ? "" : type.trim().toUpperCase(java.util.Locale.ROOT);
        if (!List.of("PAID_IN", "PAID_OUT", "ADJUSTMENT").contains(normalizedType)) {
            throw bad("Movement type must be PAID_IN, PAID_OUT, or ADJUSTMENT");
        }
        if (amount == null || amount.signum() == 0 || amount.scale() > 2 || amount.precision() > 12
                || (!"ADJUSTMENT".equals(normalizedType) && amount.signum() < 0)) {
            throw bad("Cash movement amount is invalid");
        }
        String normalizedReason = required(reason, 500, "Movement reason");
        String normalizedKey = required(key, 96, "Idempotency key");
        ShiftView locked = findShift(hotelId, shiftId, true);
        assertCanOperate(actorId, callerRole, locked);
        if (!"OPEN".equals(locked.state())) throw conflict("Cashier shift is not open");
        List<MovementReplay> replay = jdbc.query("""
                SELECT shift_id,movement_type,amount,reason FROM cash_movement
                 WHERE hotel_id=? AND idempotency_key=?
                """, (rs, row) -> new MovementReplay(rs.getString("shift_id"), rs.getString("movement_type"),
                rs.getBigDecimal("amount"), rs.getString("reason")), hotelId, normalizedKey);
        if (!replay.isEmpty()) {
            MovementReplay prior = replay.getFirst();
            if (!shiftId.equals(prior.shiftId()) || !normalizedType.equals(prior.type())
                    || amount.compareTo(prior.amount()) != 0 || !normalizedReason.equals(prior.reason())) {
                throw conflict("Idempotency-Key was already used for a different cash movement");
            }
            return locked;
        }
        BigDecimal cashDelta = "PAID_IN".equals(normalizedType) ? amount
                : ("ADJUSTMENT".equals(normalizedType) ? amount : amount.negate());
        if (expectedCash(hotelId, locked).add(cashDelta).signum() < 0) {
            throw conflict("Cash movement exceeds cash currently available in the drawer");
        }
        int inserted = jdbc.update("""
                INSERT INTO cash_movement(id,hotel_id,shift_id,movement_type,amount,reason,actor_id,idempotency_key)
                VALUES (?,?,?,?,?,?,?,?) ON CONFLICT (hotel_id,idempotency_key) DO NOTHING
                """, UUID.randomUUID().toString(), hotelId, shiftId, normalizedType, amount,
                normalizedReason, actorId, normalizedKey);
        if (inserted == 0) {
            List<MovementReplay> collision = jdbc.query("""
                    SELECT shift_id,movement_type,amount,reason FROM cash_movement
                     WHERE hotel_id=? AND idempotency_key=?
                    """, (rs, row) -> new MovementReplay(rs.getString("shift_id"), rs.getString("movement_type"),
                    rs.getBigDecimal("amount"), rs.getString("reason")), hotelId, normalizedKey);
            if (collision.isEmpty()) {
                throw conflict("Cash movement could not be confirmed; retry with the same idempotency key");
            }
            MovementReplay prior = collision.getFirst();
            if (!shiftId.equals(prior.shiftId()) || !normalizedType.equals(prior.type())
                    || amount.compareTo(prior.amount()) != 0 || !normalizedReason.equals(prior.reason())) {
                throw conflict("Idempotency-Key was already used for a different cash movement");
            }
            return findShift(hotelId, shiftId, false);
        }
        audit.record(hotelId, actorId, "CASH_DRAWER_MOVEMENT", "CashierShift", shiftId, null,
                normalizedType + " " + amount.toPlainString() + ": " + normalizedReason);
        return findShift(hotelId, shiftId, false);
    }

    @Transactional(readOnly = true)
    public List<CashRefundPaymentView> listCashRefundPayments(String hotelId, String actorId,
            String callerRole, String shiftId, String orderId) {
        rls.bindHotel(hotelId);
        ShiftView shift = findShift(hotelId, shiftId, false);
        assertCanOperate(actorId, callerRole, shift);
        if (!"OPEN".equals(shift.state())) throw conflict("Cashier shift is not open");
        if (isRole(callerRole, "WAITER")) {
            waiterAssignments.assertOrderAssigned(hotelId, actorId, orderId);
        }
        return jdbc.query("""
                SELECT id,amount,refunded_amount FROM payment
                 WHERE hotel_id=? AND order_id=? AND method='CASH' AND amount > refunded_amount
                 ORDER BY created_at,id
                """, (rs, row) -> new CashRefundPaymentView(rs.getString("id"),
                rs.getBigDecimal("amount"), rs.getBigDecimal("refunded_amount")), hotelId, orderId);
    }

    @Transactional
    public CashRefundView recordCashRefund(String hotelId, String actorId, String callerRole, String shiftId,
            String paymentId, BigDecimal amount, String reason, String key) {
        rls.bindHotel(hotelId);
        money(amount, "Cash refund amount");
        ShiftView shift = findShift(hotelId, shiftId, true);
        assertCanOperate(actorId, callerRole, shift);
        if (!"OPEN".equals(shift.state())) throw conflict("Cashier shift is not open");
        List<CashPayment> payments = jdbc.query("""
                SELECT id,order_id,method,amount,refunded_amount FROM payment
                 WHERE hotel_id=? AND id=? FOR UPDATE
                """, (rs, row) -> new CashPayment(rs.getString("id"), rs.getString("order_id"),
                rs.getString("method"), rs.getBigDecimal("amount"), rs.getBigDecimal("refunded_amount")),
                hotelId, paymentId);
        if (payments.isEmpty()) throw missing("Payment not found");
        CashPayment payment = payments.getFirst();
        if (isRole(callerRole, "WAITER")) {
            waiterAssignments.assertOrderAssignedForUpdate(hotelId, actorId, payment.orderId());
        }
        if (!"CASH".equals(payment.method())) throw bad("Only cash payments can be refunded through a cash drawer");
        String normalizedReason = required(reason, 500, "Refund reason");
        String normalizedKey = required(key, 96, "Idempotency-Key");
        CashRefundReplay previous = cashRefundReplay(hotelId, normalizedKey);
        if (previous != null) return validateCashRefundReplay(previous, shiftId, paymentId, amount, normalizedReason);
        BigDecimal pending = jdbc.queryForObject("""
                SELECT COALESCE(SUM(amount),0) FROM payment_refund
                 WHERE hotel_id=? AND payment_id=? AND state IN ('REQUESTED','PENDING')
                """, BigDecimal.class, hotelId, paymentId);
        if (amount.compareTo(payment.amount().subtract(payment.refundedAmount()).subtract(pending)) > 0) {
            throw conflict("Cash refund exceeds the remaining payment amount");
        }
        if (amount.compareTo(expectedCash(hotelId, shift)) > 0) {
            throw conflict("Cash refund exceeds cash currently available in the drawer");
        }
        String refundId = UUID.randomUUID().toString();
        int refundInserted = jdbc.update("""
                INSERT INTO payment_refund(id,hotel_id,payment_id,amount,state,reason,requested_by,idempotency_key,
                    completed_at)
                VALUES (?,?,?,?,'SUCCEEDED',?,?,?,clock_timestamp())
                ON CONFLICT (hotel_id,idempotency_key) DO NOTHING
                """, refundId, hotelId, paymentId, amount, normalizedReason, actorId, normalizedKey);
        if (refundInserted == 0) {
            CashRefundReplay replay = cashRefundReplay(hotelId, normalizedKey);
            if (replay == null) throw conflict("Cash refund could not be confirmed; retry with the same idempotency key");
            return validateCashRefundReplay(replay, shiftId, paymentId, amount, normalizedReason);
        }
        int movementInserted = jdbc.update("""
                INSERT INTO cash_movement(id,hotel_id,shift_id,payment_id,movement_type,amount,reason,actor_id,idempotency_key)
                VALUES (?,?,?,?,'CASH_REFUND',?,?,?,?)
                ON CONFLICT (hotel_id,idempotency_key) DO NOTHING
                """, UUID.randomUUID().toString(), hotelId, shiftId, paymentId, amount,
                normalizedReason, actorId, normalizedKey);
        if (movementInserted == 0) {
            throw conflict("Idempotency-Key was already used for another cash movement");
        }
        BigDecimal refunded = payment.refundedAmount().add(amount);
        jdbc.update("UPDATE payment SET refunded_amount=?,refund_status=?,refunded_at=? WHERE hotel_id=? AND id=?",
                refunded, refunded.compareTo(payment.amount()) == 0 ? "REFUNDED" : "NONE",
                refunded.compareTo(payment.amount()) == 0 ? Timestamp.from(Instant.now()) : null,
                hotelId, paymentId);
        jdbc.update("""
                UPDATE pos_order order_row SET refund_status='REFUNDED',refunded_amount=order_row.grand_total,
                       refund_confirmed_by=COALESCE(order_row.refund_confirmed_by,?),
                       refund_confirmed_at=COALESCE(order_row.refund_confirmed_at,clock_timestamp())
                 WHERE order_row.hotel_id=? AND order_row.id=?
                   AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.hotel_id=order_row.hotel_id
                       AND p.order_id=order_row.id AND p.refunded_amount < p.amount)
                """, actorId, hotelId, payment.orderId());
        audit.record(hotelId, actorId, "CASH_PAYMENT_REFUNDED", "Payment", paymentId,
                null, amount.toPlainString() + ": " + normalizedReason);
        return new CashRefundView(refundId, paymentId, amount, "SUCCEEDED");
    }

    @Transactional
    public Map<String, Object> close(String hotelId, String actorId, String callerRole, String shiftId,
            BigDecimal countedCash, String reason) {
        rls.bindHotel(hotelId);
        money(countedCash, "Closing cash count");
        ShiftView shift = findShift(hotelId, shiftId, true);
        assertCanOperate(actorId, callerRole, shift);
        if ("CLOSED".equals(shift.state())) return report(hotelId, actorId, callerRole, shiftId);
        String closeReason = reason == null ? "" : reason.trim();
        BigDecimal movementNet = jdbc.queryForObject("""
                SELECT COALESCE(SUM(CASE movement_type
                    WHEN 'CASH_SALE' THEN amount WHEN 'PAID_IN' THEN amount
                    WHEN 'CASH_REFUND' THEN -amount WHEN 'PAID_OUT' THEN -amount
                    WHEN 'ADJUSTMENT' THEN amount ELSE 0 END),0)
                  FROM cash_movement WHERE hotel_id=? AND shift_id=?
                """, BigDecimal.class, hotelId, shiftId);
        BigDecimal expected = shift.openingFloat().add(movementNet).setScale(2);
        BigDecimal variance = countedCash.subtract(expected).setScale(2);
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("shiftId", shiftId);
        snapshot.put("hotelId", hotelId);
        snapshot.put("operatorId", shift.operatorId());
        snapshot.put("drawerCode", shift.drawerCode());
        snapshot.put("businessDate", shift.businessDate());
        snapshot.put("openingFloat", shift.openingFloat());
        snapshot.put("expectedCash", expected);
        snapshot.put("countedCash", countedCash);
        snapshot.put("variance", variance);
        snapshot.put("closedBy", actorId);
        snapshot.put("closedAt", Instant.now().toString());
        snapshot.put("closeReason", closeReason);
        snapshot.put("paymentCounts", paymentCounts(hotelId, shiftId));
        snapshot.put("paymentSummary", paymentSummary(hotelId, shiftId));
        snapshot.put("taxSummary", taxSummary(hotelId, shiftId));
        snapshot.put("refundSummary", refundSummary(hotelId, shiftId));
        snapshot.put("itemizedPayments", itemizedPayments(hotelId, shiftId));
        snapshot.put("cashMovements", cashMovements(hotelId, shiftId));
        try {
            jdbc.update("""
                    UPDATE cashier_shift SET state='CLOSED',closing_count=?,expected_cash=?,variance=?,
                           closed_at=clock_timestamp(),close_reason=?,version=version+1
                     WHERE hotel_id=? AND id=? AND state='OPEN'
                    """, countedCash, expected, variance, closeReason, hotelId, shiftId);
            jdbc.update("INSERT INTO z_report_snapshot(id,hotel_id,shift_id,snapshot,closed_by) VALUES (?,?,?,?::jsonb,?)",
                    UUID.randomUUID().toString(), hotelId, shiftId, mapper.writeValueAsString(snapshot), actorId);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Could not persist Z report snapshot", exception);
        }
        audit.record(hotelId, actorId, "CASHIER_SHIFT_CLOSED", "CashierShift", shiftId,
                "OPEN", "CLOSED; variance " + variance.toPlainString());
        return snapshot;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> report(String hotelId, String actorId, String callerRole, String shiftId) {
        rls.bindHotel(hotelId);
        assertCanOperate(actorId, callerRole, findShift(hotelId, shiftId, false));
        List<String> snapshots = jdbc.query("SELECT snapshot::text FROM z_report_snapshot WHERE hotel_id=? AND shift_id=?",
                (rs, row) -> rs.getString(1), hotelId, shiftId);
        if (snapshots.isEmpty()) throw missing("Z report not found");
        try {
            return mapper.readValue(snapshots.getFirst(), new com.fasterxml.jackson.core.type.TypeReference<>() { });
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Stored Z report snapshot is invalid", exception);
        }
    }

    private CashRefundReplay cashRefundReplay(String hotelId, String key) {
        List<CashRefundReplay> rows = jdbc.query("""
                SELECT refund.id,refund.payment_id,refund.amount,refund.state,refund.reason,cash_refund.shift_id
                  FROM payment_refund refund
                  LEFT JOIN cash_movement cash_refund
                    ON cash_refund.hotel_id=refund.hotel_id
                   AND cash_refund.idempotency_key=refund.idempotency_key
                   AND cash_refund.movement_type='CASH_REFUND'
                 WHERE refund.hotel_id=? AND refund.idempotency_key=?
                """, (rs, row) -> new CashRefundReplay(rs.getString("id"), rs.getString("payment_id"),
                rs.getBigDecimal("amount"), rs.getString("state"), rs.getString("reason"),
                rs.getString("shift_id")), hotelId, key);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private static CashRefundView validateCashRefundReplay(CashRefundReplay replay, String shiftId,
            String paymentId, BigDecimal amount, String reason) {
        if (!shiftId.equals(replay.shiftId()) || !paymentId.equals(replay.paymentId())
                || amount.compareTo(replay.amount()) != 0 || !reason.equals(replay.reason())) {
            throw conflict("Idempotency-Key was already used for another cash refund");
        }
        return new CashRefundView(replay.id(), replay.paymentId(), replay.amount(), replay.state());
    }

    private List<Map<String, Object>> paymentSummary(String hotelId, String shiftId) {
        return jdbc.query("""
                SELECT method,COUNT(*) AS payment_count,COALESCE(SUM(amount),0) AS gross_amount,
                       COALESCE(SUM(refunded_amount),0) AS refunded_amount
                  FROM payment WHERE hotel_id=? AND cashier_shift_id=?
                 GROUP BY method ORDER BY method
                """, (rs, row) -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("method", rs.getString("method"));
            item.put("count", rs.getLong("payment_count"));
            item.put("grossAmount", rs.getBigDecimal("gross_amount"));
            item.put("refundedAmount", rs.getBigDecimal("refunded_amount"));
            return item;
        }, hotelId, shiftId);
    }

    private Map<String, BigDecimal> taxSummary(String hotelId, String shiftId) {
        return jdbc.queryForObject("""
                SELECT COALESCE(ROUND(SUM(item.tax_cgst * allocation.amount / NULLIF(item.line_total,0)),2),0) AS cgst,
                       COALESCE(ROUND(SUM(item.tax_sgst * allocation.amount / NULLIF(item.line_total,0)),2),0) AS sgst,
                       COALESCE(ROUND(SUM(item.tax_vat * allocation.amount / NULLIF(item.line_total,0)),2),0) AS vat
                  FROM payment payment_row
                  JOIN payment_item_allocation allocation
                    ON allocation.hotel_id=payment_row.hotel_id AND allocation.payment_id=payment_row.id
                  JOIN order_item item
                    ON item.hotel_id=allocation.hotel_id AND item.id=allocation.order_item_id
                 WHERE payment_row.hotel_id=? AND payment_row.cashier_shift_id=?
                """, (rs, row) -> {
            Map<String, BigDecimal> totals = new LinkedHashMap<>();
            totals.put("cgst", rs.getBigDecimal("cgst"));
            totals.put("sgst", rs.getBigDecimal("sgst"));
            totals.put("vat", rs.getBigDecimal("vat"));
            return totals;
        }, hotelId, shiftId);
    }

    private List<Map<String, Object>> refundSummary(String hotelId, String shiftId) {
        return jdbc.query("""
                SELECT refund.state,COUNT(DISTINCT refund.id) AS refund_count,
                       COALESCE(SUM(refund.amount),0) AS amount
                  FROM payment_refund refund
                  JOIN payment payment_row
                    ON payment_row.hotel_id=refund.hotel_id AND payment_row.id=refund.payment_id
                  LEFT JOIN cash_movement cash_refund
                    ON cash_refund.hotel_id=refund.hotel_id AND cash_refund.payment_id=refund.payment_id
                   AND cash_refund.movement_type='CASH_REFUND'
                   AND cash_refund.idempotency_key=refund.idempotency_key
                 WHERE refund.hotel_id=?
                   AND ((payment_row.method='CASH' AND cash_refund.shift_id=?)
                     OR (payment_row.method<>'CASH' AND payment_row.cashier_shift_id=?))
                 GROUP BY refund.state ORDER BY refund.state
                """, (rs, row) -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("state", rs.getString("state"));
            item.put("count", rs.getLong("refund_count"));
            item.put("amount", rs.getBigDecimal("amount"));
            return item;
        }, hotelId, shiftId, shiftId);
    }

    private List<Map<String, Object>> itemizedPayments(String hotelId, String shiftId) {
        return jdbc.query("""
                SELECT item.id AS item_id,item.name_snapshot,
                       COALESCE(SUM(allocation.amount),0) AS paid_amount,
                       COALESCE(ROUND(SUM(item.tax_cgst * allocation.amount / NULLIF(item.line_total,0)),2),0) AS cgst,
                       COALESCE(ROUND(SUM(item.tax_sgst * allocation.amount / NULLIF(item.line_total,0)),2),0) AS sgst,
                       COALESCE(ROUND(SUM(item.tax_vat * allocation.amount / NULLIF(item.line_total,0)),2),0) AS vat
                  FROM payment payment_row
                  JOIN payment_item_allocation allocation
                    ON allocation.hotel_id=payment_row.hotel_id AND allocation.payment_id=payment_row.id
                  JOIN order_item item
                    ON item.hotel_id=allocation.hotel_id AND item.id=allocation.order_item_id
                 WHERE payment_row.hotel_id=? AND payment_row.cashier_shift_id=?
                 GROUP BY item.id,item.name_snapshot ORDER BY item.name_snapshot,item.id
                """, (rs, row) -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("itemId", rs.getString("item_id"));
            item.put("name", rs.getString("name_snapshot"));
            item.put("paidAmount", rs.getBigDecimal("paid_amount"));
            item.put("cgst", rs.getBigDecimal("cgst"));
            item.put("sgst", rs.getBigDecimal("sgst"));
            item.put("vat", rs.getBigDecimal("vat"));
            return item;
        }, hotelId, shiftId);
    }

    private List<Map<String, Object>> cashMovements(String hotelId, String shiftId) {
        return jdbc.query("""
                SELECT movement_type,amount,reason,actor_id,created_at
                  FROM cash_movement WHERE hotel_id=? AND shift_id=?
                 ORDER BY created_at,id
                """, (rs, row) -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("type", rs.getString("movement_type"));
            item.put("amount", rs.getBigDecimal("amount"));
            item.put("reason", rs.getString("reason"));
            item.put("actorId", rs.getString("actor_id"));
            item.put("createdAt", rs.getTimestamp("created_at").toInstant());
            return item;
        }, hotelId, shiftId);
    }

    private Map<String, Long> paymentCounts(String hotelId, String shiftId) {
        Map<String, Long> counts = new LinkedHashMap<>();
        jdbc.query("SELECT method,COUNT(*) AS total FROM payment WHERE hotel_id=? AND cashier_shift_id=? GROUP BY method ORDER BY method",
                rs -> { while (rs.next()) counts.put(rs.getString("method"), rs.getLong("total")); }, hotelId, shiftId);
        return counts;
    }

    private BigDecimal expectedCash(String hotelId, ShiftView shift) {
        BigDecimal movementNet = jdbc.queryForObject("""
                SELECT COALESCE(SUM(CASE movement_type WHEN 'CASH_SALE' THEN amount WHEN 'PAID_IN' THEN amount
                    WHEN 'CASH_REFUND' THEN -amount WHEN 'PAID_OUT' THEN -amount
                    WHEN 'ADJUSTMENT' THEN amount ELSE 0 END),0)
                  FROM cash_movement WHERE hotel_id=? AND shift_id=?
                """, BigDecimal.class, hotelId, shift.id());
        return shift.openingFloat().add(movementNet).setScale(2);
    }

    private ShiftView findShift(String hotelId, String shiftId, boolean lock) {
        return jdbc.queryForObject("""
                SELECT id,operator_id,drawer_code,state,opening_float,closing_count,expected_cash,variance,
                       business_date,opened_at,closed_at FROM cashier_shift WHERE hotel_id=? AND id=?
                """ + (lock ? " FOR UPDATE" : ""), (rs, row) -> map(rs), hotelId, shiftId);
    }

    private static ShiftView map(ResultSet rs) throws SQLException {
        Timestamp opened = rs.getTimestamp("opened_at");
        Timestamp closed = rs.getTimestamp("closed_at");
        return new ShiftView(rs.getString("id"), rs.getString("operator_id"), rs.getString("drawer_code"),
                rs.getString("state"), rs.getBigDecimal("opening_float"), rs.getBigDecimal("closing_count"),
                rs.getBigDecimal("expected_cash"), rs.getBigDecimal("variance"),
                rs.getDate("business_date").toLocalDate(), opened == null ? null : opened.toInstant(),
                closed == null ? null : closed.toInstant());
    }

    private static void money(BigDecimal value, String field) {
        if (value == null || value.signum() < 0 || value.scale() > 2 || value.precision() > 12) {
            throw bad(field + " must be non-negative with at most two decimals");
        }
    }
    private static void assertCanOperate(String actorId, String callerRole, ShiftView shift) {
        if (shift == null) throw missing("Cashier shift not found");
        if (!isRole(callerRole, "MANAGER") && !actorId.equals(shift.operatorId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Staff may access only their own shifts");
        }
    }
    private static boolean isRole(String role, String expected) {
        if (role == null) return false;
        String normalized = role.trim().toUpperCase(java.util.Locale.ROOT);
        if (normalized.startsWith("ROLE_")) normalized = normalized.substring(5);
        return expected.equals(normalized);
    }

    private static String required(String value, int max, String field) {
        if (value == null || value.isBlank() || value.trim().length() > max) throw bad(field + " is required");
        return value.trim();
    }
    private static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
    private static ResponseStatusException missing(String message) { return new ResponseStatusException(HttpStatus.NOT_FOUND, message); }
    private static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT, message); }

    public record ShiftView(String id, String operatorId, String drawerCode, String state,
            BigDecimal openingFloat, BigDecimal closingCount, BigDecimal expectedCash, BigDecimal variance,
            java.time.LocalDate businessDate, Instant openedAt, Instant closedAt) { }
    public record CashRefundView(String id, String paymentId, BigDecimal amount, String status) { }
    public record CashRefundPaymentView(String id, BigDecimal amount, BigDecimal refundedAmount) { }
    private record CashPayment(String id, String orderId, String method, BigDecimal amount, BigDecimal refundedAmount) { }
    private record CashRefundReplay(String id, String paymentId, BigDecimal amount, String state, String reason,
            String shiftId) { }
    private record MovementReplay(String shiftId, String type, BigDecimal amount, String reason) { }
}
