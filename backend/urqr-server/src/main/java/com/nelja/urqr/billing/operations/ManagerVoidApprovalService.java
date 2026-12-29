package com.nelja.urqr.billing.operations;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.HotelRlsContext;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Short-lived, item-bound single-use approvals for Manager post-kitchen voids. */
@Service
public class ManagerVoidApprovalService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;
    private final PasswordEncoder encoder;
    private final AuditService audit;

    public ManagerVoidApprovalService(JdbcTemplate jdbc, HotelRlsContext rls,
            PasswordEncoder encoder, AuditService audit) {
        this.jdbc = jdbc;
        this.rls = rls;
        this.encoder = encoder;
        this.audit = audit;
    }

    @Transactional
    public PinSetupResult setPin(String hotelId, String managerId, String pin, String currentPin) {
        rls.bindHotel(hotelId);
        validatePin(pin);
        List<String> hashes = jdbc.query("SELECT credential_hash FROM manager_void_credential WHERE hotel_id=? AND manager_id=? FOR UPDATE",
                (rs, row) -> rs.getString(1), hotelId, managerId);
        if (!hashes.isEmpty()) {
            PinVerification verified = verifyPin(hotelId, managerId, currentPin);
            if (!verified.valid()) return new PinSetupResult(false, "Current Manager PIN is invalid or locked");
        }
        jdbc.update("""
                INSERT INTO manager_void_credential(hotel_id,manager_id,credential_hash,failed_attempts,locked_until)
                VALUES (?,?,?,0,NULL)
                ON CONFLICT (hotel_id,manager_id) DO UPDATE SET credential_hash=EXCLUDED.credential_hash,
                    failed_attempts=0,locked_until=NULL,updated_at=clock_timestamp()
                """, hotelId, managerId, encoder.encode(pin));
        audit.record(hotelId, managerId, "MANAGER_VOID_PIN_SET", "ManagerVoidCredential", managerId, null, "PIN updated");
        return new PinSetupResult(true, "Manager void PIN saved");
    }

    @Transactional
    public ApprovalResult issue(String hotelId, String managerId, String orderId, String itemId,
            String pin, String reason) {
        rls.bindHotel(hotelId);
        if (reason == null || reason.isBlank() || reason.trim().length() > 500) {
            throw bad("A void reason of 1 to 500 characters is required");
        }
        List<ItemState> states = jdbc.query("""
                SELECT order_row.payment_status,order_row.status,item.kitchen_status
                  FROM pos_order order_row JOIN order_item item
                    ON item.hotel_id=order_row.hotel_id AND item.order_id=order_row.id
                 WHERE order_row.hotel_id=? AND order_row.id=? AND item.id=? FOR UPDATE OF order_row,item
                """, (rs, row) -> new ItemState(rs.getString("payment_status"), rs.getString("status"),
                rs.getString("kitchen_status")), hotelId, orderId, itemId);
        if (states.isEmpty()) throw missing("Order item not found");
        ItemState state = states.getFirst();
        if (!"UNPAID".equals(state.paymentStatus()) || "CANCELLED".equals(state.orderStatus())
                || !List.of("PREPARING", "READY").contains(state.kitchenStatus())) {
            throw conflict("PIN approval is only available for an unpaid item in PREPARING or READY");
        }
        PinVerification verification = verifyPin(hotelId, managerId, pin);
        if (!verification.valid()) return new ApprovalResult(false, null, verification.message());
        byte[] token = new byte[32];
        RANDOM.nextBytes(token);
        String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(token);
        String tokenHash = sha256(rawToken);
        jdbc.update("""
                INSERT INTO manager_void_approval(id,hotel_id,manager_id,order_id,order_item_id,
                    token_hash,reason,kitchen_status_snapshot,expires_at)
                VALUES (?,?,?,?,?,?,?,?,clock_timestamp()+INTERVAL '2 minutes')
                """, UUID.randomUUID().toString(), hotelId, managerId, orderId, itemId,
                tokenHash, reason.trim(), state.kitchenStatus());
        audit.record(hotelId, managerId, "MANAGER_VOID_APPROVED", "OrderItem", itemId,
                state.kitchenStatus(), reason.trim());
        return new ApprovalResult(true, rawToken, "Approval expires in two minutes and can be used once");
    }

    @Transactional
    public void consume(String hotelId, String managerId, String orderId, String itemId,
            String token, String reason, String currentStatus) {
        rls.bindHotel(hotelId);
        if (token == null || token.isBlank()) throw conflict("Manager void PIN approval is required");
        String tokenHash = sha256(token);
        int used = jdbc.update("""
                UPDATE manager_void_approval SET used_at=clock_timestamp()
                 WHERE hotel_id=? AND manager_id=? AND order_id=? AND order_item_id=?
                   AND token_hash=? AND reason=? AND kitchen_status_snapshot=?
                   AND used_at IS NULL AND expires_at>clock_timestamp()
                """, hotelId, managerId, orderId, itemId, tokenHash, reason.trim(), currentStatus);
        if (used != 1) throw conflict("Manager void approval is expired, mismatched, or already used");
    }

    private PinVerification verifyPin(String hotelId, String managerId, String pin) {
        List<Credential> credentials = jdbc.query("""
                SELECT credential_hash,failed_attempts,locked_until FROM manager_void_credential
                 WHERE hotel_id=? AND manager_id=? FOR UPDATE
                """, (rs, row) -> new Credential(rs.getString("credential_hash"), rs.getInt("failed_attempts"),
                rs.getTimestamp("locked_until") == null ? null : rs.getTimestamp("locked_until").toInstant()),
                hotelId, managerId);
        if (credentials.isEmpty()) return new PinVerification(false, "Set a Manager void PIN first");
        Credential credential = credentials.getFirst();
        if (credential.lockedUntil() != null && credential.lockedUntil().isAfter(Instant.now())) {
            return new PinVerification(false, "Manager void PIN is temporarily locked");
        }
        if (pin != null && encoder.matches(pin, credential.hash())) {
            jdbc.update("UPDATE manager_void_credential SET failed_attempts=0,locked_until=NULL WHERE hotel_id=? AND manager_id=?",
                    hotelId, managerId);
            return new PinVerification(true, "Verified");
        }
        int attempts = Math.min(20, credential.failedAttempts() + 1);
        jdbc.update("""
                UPDATE manager_void_credential SET failed_attempts=?,
                    locked_until=CASE WHEN ?>=5 THEN clock_timestamp()+INTERVAL '15 minutes' ELSE NULL END,
                    updated_at=clock_timestamp() WHERE hotel_id=? AND manager_id=?
                """, attempts, attempts, hotelId, managerId);
        return new PinVerification(false, attempts >= 5 ? "Too many invalid PIN attempts; try again in 15 minutes"
                : "Manager void PIN is invalid");
    }

    private static void validatePin(String pin) {
        if (pin == null || !pin.matches("[0-9]{6}")) throw bad("Manager void PIN must contain exactly six digits");
    }
    private static String sha256(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException exception) { throw new IllegalStateException(exception); }
    }
    private static ResponseStatusException bad(String message) { return new ResponseStatusException(HttpStatus.BAD_REQUEST, message); }
    private static ResponseStatusException missing(String message) { return new ResponseStatusException(HttpStatus.NOT_FOUND, message); }
    private static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT, message); }

    private record Credential(String hash, int failedAttempts, Instant lockedUntil) { }
    private record ItemState(String paymentStatus, String orderStatus, String kitchenStatus) { }
    private record PinVerification(boolean valid, String message) { }
    public record PinSetupResult(boolean success, String message) { }
    public record ApprovalResult(boolean success, String approvalToken, String message) { }
}
