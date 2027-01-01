package com.nelja.urqr.customer;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Idempotent Manager refund orchestration; provider I/O runs outside database transactions. */
@Service
public class PaymentRefundService {
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final AuditService audit;
    private final PaymentGatewayClient gateway;
    private final TransactionTemplate transactions;

    public PaymentRefundService(JdbcTemplate jdbc, HotelRlsContext rls, AuditService audit,
            PaymentGatewayClient gateway, PlatformTransactionManager transactionManager) {
        this.jdbc = jdbc;
        this.rls = rls;
        this.audit = audit;
        this.gateway = gateway;
        this.transactions = new TransactionTemplate(transactionManager);
    }

    @Transactional
    public RefundView createRequest(String hotelId, String actorId, String paymentId,
            BigDecimal amount, String reason, String idempotencyKey) {
        rls.bindHotel(hotelId);
        validateMoney(amount);
        String normalizedReason = required(reason, 500, "Refund reason");
        String key = required(idempotencyKey, 96, "Idempotency-Key");
        PaymentRow payment = lockPayment(hotelId, paymentId);
        if (!"CASH".equals(payment.method()) && (payment.providerPaymentId() == null
                || !payment.providerPaymentId().matches("pay_[A-Za-z0-9]{8,64}"))) {
            throw conflict("Only captured Razorpay payment IDs can be refunded online");
        }
        if ("CASH".equals(payment.method())) {
            throw bad("Cash refunds must be recorded in the cashier shift cash-out workflow");
        }
        List<RefundView> existing = jdbc.query("""
                SELECT id,hotel_id,payment_id,amount,state,reason,provider_refund_id,created_at,updated_at
                  FROM payment_refund WHERE hotel_id=? AND idempotency_key=?
                """, (rs, row) -> map(rs), hotelId, key);
        if (!existing.isEmpty()) {
            RefundView prior = existing.getFirst();
            if (!prior.paymentId().equals(paymentId) || prior.amount().compareTo(amount) != 0
                    || !prior.reason().equals(normalizedReason)) {
                throw conflict("Idempotency-Key was already used for a different refund request");
            }
            return prior;
        }
        BigDecimal pending = jdbc.queryForObject("""
                SELECT COALESCE(SUM(amount),0) FROM payment_refund
                 WHERE hotel_id=? AND payment_id=? AND state IN ('REQUESTED','PENDING')
                """, BigDecimal.class, hotelId, paymentId);
        BigDecimal refundable = payment.amount().subtract(payment.refundedAmount()).subtract(pending);
        if (amount.compareTo(refundable) > 0) throw conflict("Refund exceeds the remaining captured payment amount");
        String refundId = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO payment_refund(id,hotel_id,payment_id,amount,state,reason,requested_by,idempotency_key)
                VALUES (?,?,?,?,'REQUESTED',?,?,?)
                """, refundId, hotelId, paymentId, amount, normalizedReason, actorId, key);
        audit.record(hotelId, actorId, "PAYMENT_REFUND_REQUESTED", "PaymentRefund", refundId, null,
                paymentId + " " + amount.toPlainString() + ": " + normalizedReason);
        return refund(hotelId, refundId);
    }

    /** Calls Razorpay after the request row has committed; receipts make provider retries idempotent. */
    public RefundView dispatch(String hotelId, String refundId) {
        RefundCall call = transactions.execute(status -> {
            rls.bindHotel(hotelId);
            List<RefundCall> rows = jdbc.query("""
                    SELECT refund.id,refund.payment_id,refund.amount,refund.reason,refund.state,
                           refund.provider_refund_id,%s
                      FROM payment_refund refund JOIN payment
                        ON payment.hotel_id=refund.hotel_id AND payment.id=refund.payment_id
                     WHERE refund.hotel_id=? AND refund.id=? FOR UPDATE OF refund
                    """.formatted(PROVIDER_REFERENCE), (rs, row) -> new RefundCall(rs.getString("id"), rs.getString("payment_id"),
                    rs.getBigDecimal("amount"), rs.getString("reason"), rs.getString("state"),
                    rs.getString("provider_refund_id"), rs.getString("reference_no")), hotelId, refundId);
            if (rows.isEmpty()) throw missing("Refund request not found");
            RefundCall found = rows.getFirst();
            if (!"REQUESTED".equals(found.state()) && !"PENDING".equals(found.state())) return null;
            jdbc.update("UPDATE payment_refund SET state='PENDING',updated_at=clock_timestamp() "
                    + "WHERE hotel_id=? AND id=? AND state='REQUESTED'", hotelId, refundId);
            return found;
        });
        if (call == null) return refund(hotelId, refundId);
        java.util.Optional<PaymentGatewayClient.RefundResponse> providerRefund =
                gateway.findRefundByReceipt(call.providerPaymentId(), call.id());
        if (providerRefund.isPresent()) {
            PaymentGatewayClient.RefundResponse found = providerRefund.get();
            applyProviderResult(hotelId, refundId, found.providerRefundId(), found.status());
            return refund(hotelId, refundId);
        }
        if (call.providerRefundId() != null) return refund(hotelId, refundId);
        PaymentGatewayClient.RefundResponse response;
        try {
            response = gateway.refundCapturedPayment(new PaymentGatewayClient.RefundRequest(
                    call.providerPaymentId(), toPaise(call.amount()), call.id(), call.reason()));
        } catch (RuntimeException exception) {
            try {
                java.util.Optional<PaymentGatewayClient.RefundResponse> accepted =
                        gateway.findRefundByReceipt(call.providerPaymentId(), call.id());
                if (accepted.isPresent()) {
                    PaymentGatewayClient.RefundResponse found = accepted.get();
                    applyProviderResult(hotelId, refundId, found.providerRefundId(), found.status());
                    return refund(hotelId, refundId);
                }
            } catch (RuntimeException reconciliationFailure) {
                exception.addSuppressed(reconciliationFailure);
            }
            // Keep the row pending: a timeout can occur after Razorpay accepted the receipt.
            updateProviderError(hotelId, refundId, exception.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Refund request outcome is pending provider reconciliation", exception);
        }
        applyProviderResult(hotelId, refundId, response.providerRefundId(), response.status());
        return refund(hotelId, refundId);
    }

    /** Reconciles a timeout by receipt first, then safely retries with the same provider idempotency key. */
    public RefundView reconcile(String hotelId, String refundId) {
        return dispatch(hotelId, refundId);
    }

    @Transactional(readOnly = true)
    public RefundView get(String hotelId, String refundId) {
        rls.bindHotel(hotelId);
        return refund(hotelId, refundId);
    }

    /** Called only by the HMAC-verified webhook controller. The local refund UUID is Razorpay receipt. */
    public boolean handleProviderWebhook(String receipt, String providerRefundId, String providerPaymentId,
            long amountPaise, boolean succeeded) {
        if (receipt == null || providerRefundId == null || amountPaise <= 0) return false;
        return Boolean.TRUE.equals(transactions.execute(status -> {
            rls.allowPlatformAdministration();
            List<RefundWebhookRow> rows = jdbc.query("""
                    SELECT id,hotel_id,amount,state FROM payment_refund WHERE id=? FOR UPDATE
                    """, (rs, row) -> new RefundWebhookRow(rs.getString("id"), rs.getString("hotel_id"),
                    rs.getBigDecimal("amount"), rs.getString("state")), receipt);
            if (rows.isEmpty()) return false;
            RefundWebhookRow row = rows.getFirst();
            if (toPaise(row.amount()) != amountPaise) throw conflict("Refund webhook amount does not match request");
            rls.bindHotel(row.hotelId());
            applyProviderResult(row.hotelId(), row.id(), providerRefundId, succeeded ? "processed" : "failed",
                    required(providerPaymentId, 120, "Provider payment ID"));
            return true;
        }));
    }

    private void applyProviderResult(String hotelId, String refundId, String providerRefundId, String providerStatus) {
        applyProviderResult(hotelId, refundId, providerRefundId, providerStatus, null);
    }

    private void applyProviderResult(String hotelId, String refundId, String providerRefundId, String providerStatus,
            String webhookPaymentId) {
        transactions.executeWithoutResult(status -> {
            rls.bindHotel(hotelId);
            List<RefundCall> rows = jdbc.query("""
                    SELECT refund.id,refund.payment_id,refund.amount,refund.reason,refund.state,
                           refund.provider_refund_id,%s
                      FROM payment_refund refund JOIN payment
                        ON payment.hotel_id=refund.hotel_id AND payment.id=refund.payment_id
                     WHERE refund.hotel_id=? AND refund.id=? FOR UPDATE OF refund
                    """.formatted(PROVIDER_REFERENCE), (rs, row) -> new RefundCall(rs.getString("id"), rs.getString("payment_id"),
                    rs.getBigDecimal("amount"), rs.getString("reason"), rs.getString("state"),
                    rs.getString("provider_refund_id"), rs.getString("reference_no")), hotelId, refundId);
            if (rows.isEmpty()) throw missing("Refund request not found");
            RefundCall call = rows.getFirst();
            if (webhookPaymentId != null && !webhookPaymentId.equals(call.providerPaymentId())) {
                throw conflict("Refund webhook payment does not match request");
            }
            if (call.providerRefundId() != null && !call.providerRefundId().equals(providerRefundId)) {
                throw conflict("Provider refund ID does not match request");
            }
            String state = providerStatus == null ? "pending" : providerStatus.toLowerCase(java.util.Locale.ROOT);
            if ("processed".equals(state) || "succeeded".equals(state)) {
                if (!"SUCCEEDED".equals(call.state())) {
                    PaymentRow payment = lockPayment(hotelId, call.paymentId());
                    BigDecimal newRefunded = payment.refundedAmount().add(call.amount());
                    if (newRefunded.compareTo(payment.amount()) > 0) throw conflict("Provider refund exceeds captured payment");
                    jdbc.update("""
                            UPDATE payment SET refunded_amount=?,refund_status=?,refunded_at=?
                             WHERE hotel_id=? AND id=?
                            """, newRefunded, newRefunded.compareTo(payment.amount()) == 0 ? "REFUNDED" : "NONE",
                            newRefunded.compareTo(payment.amount()) == 0 ? Timestamp.from(Instant.now()) : null,
                            hotelId, call.paymentId());
                    jdbc.update("""
                            UPDATE payment_refund SET state='SUCCEEDED',provider_refund_id=?,completed_at=clock_timestamp(),
                                   updated_at=clock_timestamp(),provider_error=NULL WHERE hotel_id=? AND id=?
                            """, providerRefundId, hotelId, refundId);
                    updateOrderRefundState(hotelId, call.paymentId(), refundId);
                    audit.record(hotelId, "SYSTEM", "PAYMENT_REFUND_SUCCEEDED", "PaymentRefund", refundId,
                            call.state(), providerRefundId);
                }
            } else if ("failed".equals(state)) {
                jdbc.update("""
                        UPDATE payment_refund SET state='FAILED',provider_refund_id=?,completed_at=clock_timestamp(),
                               updated_at=clock_timestamp() WHERE hotel_id=? AND id=? AND state <> 'SUCCEEDED'
                        """, providerRefundId, hotelId, refundId);
            } else {
                jdbc.update("UPDATE payment_refund SET state='PENDING',provider_refund_id=?,updated_at=clock_timestamp() WHERE hotel_id=? AND id=? AND state <> 'SUCCEEDED'",
                        providerRefundId, hotelId, refundId);
            }
        });
    }

    private void updateOrderRefundState(String hotelId, String paymentId, String refundId) {
        jdbc.update("""
                UPDATE pos_order order_row SET refund_status='REFUNDED',refunded_amount=order_row.grand_total,
                       refund_confirmed_by=COALESCE(order_row.refund_confirmed_by,
                           (SELECT requested_by FROM payment_refund WHERE hotel_id=? AND id=?)),
                       refund_confirmed_at=COALESCE(order_row.refund_confirmed_at,clock_timestamp())
                 WHERE order_row.hotel_id=? AND order_row.id=(SELECT order_id FROM payment WHERE hotel_id=? AND id=?)
                   AND NOT EXISTS (SELECT 1 FROM payment p WHERE p.hotel_id=order_row.hotel_id
                       AND p.order_id=order_row.id AND p.refunded_amount < p.amount)
                """, hotelId, refundId, hotelId, hotelId, paymentId);
    }

    private void updateProviderError(String hotelId, String refundId, String error) {
        transactions.executeWithoutResult(status -> {
            rls.bindHotel(hotelId);
            jdbc.update("UPDATE payment_refund SET provider_error=?,updated_at=clock_timestamp() WHERE hotel_id=? AND id=?",
                    error == null ? "Provider response unavailable" : error.substring(0, Math.min(500, error.length())),
                    hotelId, refundId);
        });
    }

    // Group orders have immutable local references. Only the captured group carries the gateway ID.
    private static final String PROVIDER_REFERENCE = """
            CASE WHEN left(payment.reference_no, 10) = 'pay_group_' THEN (
                SELECT captured.provider_payment_id
                  FROM customer_payment_group_order allocation
                  JOIN customer_payment_group captured
                    ON captured.hotel_id=allocation.hotel_id AND captured.id=allocation.payment_group_id
                 WHERE allocation.hotel_id=payment.hotel_id AND allocation.order_id=payment.order_id
                   AND captured.status='CAPTURED'
            ) ELSE payment.reference_no END AS reference_no
            """;

    private PaymentRow lockPayment(String hotelId, String paymentId) {
        List<PaymentRow> rows = jdbc.query("""
                SELECT id,method,amount,refunded_amount,%s FROM payment
                 WHERE hotel_id=? AND id=? FOR UPDATE
                """.formatted(PROVIDER_REFERENCE), (rs, row) -> new PaymentRow(rs.getString("id"), rs.getString("method"),
                rs.getString("reference_no"), rs.getBigDecimal("amount"), rs.getBigDecimal("refunded_amount")),
                hotelId, paymentId);
        if (rows.isEmpty()) throw missing("Payment not found");
        return rows.getFirst();
    }

    private RefundView refund(String hotelId, String refundId) {
        return transactions.execute(status -> {
            rls.bindHotel(hotelId);
            List<RefundView> rows = jdbc.query("""
                    SELECT id,hotel_id,payment_id,amount,state,reason,provider_refund_id,created_at,updated_at
                      FROM payment_refund WHERE hotel_id=? AND id=?
                    """, (rs, row) -> map(rs), hotelId, refundId);
            if (rows.isEmpty()) throw missing("Refund request not found");
            return rows.getFirst();
        });
    }

    private static RefundView map(ResultSet rs) throws SQLException {
        Timestamp created = rs.getTimestamp("created_at"); Timestamp updated = rs.getTimestamp("updated_at");
        return new RefundView(rs.getString("id"), rs.getString("payment_id"), rs.getBigDecimal("amount"),
                rs.getString("state"), rs.getString("reason"), rs.getString("provider_refund_id"),
                created == null ? null : created.toInstant(), updated == null ? null : updated.toInstant());
    }
    private static long toPaise(BigDecimal amount) {
        try { return amount.movePointRight(2).setScale(0, RoundingMode.UNNECESSARY).longValueExact(); }
        catch (ArithmeticException exception) { throw bad("Refund amount must have at most two decimal places"); }
    }
    private static void validateMoney(BigDecimal amount) {
        if (amount == null || amount.signum() <= 0 || amount.scale() > 2 || amount.precision() > 12) {
            throw bad("Refund amount must be positive with at most two decimal places");
        }
    }
    private static String required(String value, int max, String field) {
        if (value == null || value.isBlank() || value.trim().length() > max) throw bad(field + " is required");
        return value.trim();
    }
    private static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
    private static ResponseStatusException missing(String message) { return new ResponseStatusException(HttpStatus.NOT_FOUND, message); }
    private static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT, message); }

    private record PaymentRow(String id, String method, String providerPaymentId, BigDecimal amount, BigDecimal refundedAmount) { }
    private record RefundCall(String id, String paymentId, BigDecimal amount, String reason, String state,
            String providerRefundId, String providerPaymentId) { }
    private record RefundWebhookRow(String id, String hotelId, BigDecimal amount, String state) { }
    public record RefundView(String id, String paymentId, BigDecimal amount, String status, String reason,
            String providerRefundId, Instant createdAt, Instant updatedAt) { }
}
