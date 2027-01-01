package com.nelja.urqr.billing.table;

import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.access.user.StaffUser;
import com.nelja.urqr.auth.access.user.StaffUserRepository;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
import com.nelja.urqr.common.realtime.WaiterChairSubscriptionProvider;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

@Service
public class ChairService implements WaiterChairSubscriptionProvider {
    private static final int MAX_BULK_SIZE = 500;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final DiningChairRepository chairs;
    private final HotelRepository hotels;
    private final StaffUserRepository users;
    private final RoleRepository roles;
    private final HotelRlsContext rls;
    private final JdbcTemplate jdbc;
    private final WaiterChairAssignmentGuard waiterAssignments;
    private final AuditService audit;
    private final OutboxWriter outbox;

    @org.springframework.beans.factory.annotation.Autowired
    public ChairService(DiningChairRepository chairs, HotelRepository hotels,
            StaffUserRepository users, RoleRepository roles, HotelRlsContext rls, JdbcTemplate jdbc,
            WaiterChairAssignmentGuard waiterAssignments,
            AuditService audit, OutboxWriter outbox) {
        this.chairs = chairs;
        this.hotels = hotels;
        this.users = users;
        this.roles = roles;
        this.rls = rls;
        this.jdbc = jdbc;
        this.waiterAssignments = waiterAssignments;
        this.audit = audit;
        this.outbox = outbox;
    }

    /** Compatibility constructor for existing focused service tests. */
    public ChairService(DiningChairRepository chairs, HotelRepository hotels,
            StaffUserRepository users, RoleRepository roles, HotelRlsContext rls, JdbcTemplate jdbc) {
        this(chairs, hotels, users, roles, rls, jdbc, new WaiterChairAssignmentGuard(jdbc), null, null);
    }

    @Transactional
    public List<ChairResponse> createBulk(String hotelId, BulkCreateRequest request) {
        rls.bindHotel(hotelId);
        if (request == null || request.section() == null || !request.section().trim().matches("[A-Za-z]")) {
            throw bad("Section must be one letter A-Z");
        }
        String section = request.section().trim().toUpperCase(Locale.ROOT);
        if (request.firstNumber() < 1 || request.lastNumber() < request.firstNumber()
                || request.lastNumber() > 99_999
                || (long) request.lastNumber() - request.firstNumber() + 1 > MAX_BULK_SIZE) {
            throw bad("Chair range must be ascending, within 1..99999, and at most 500 chairs");
        }
        Hotel hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE")
                .orElseThrow(() -> missing("Hotel not found"));
        if (hotel.getChairCode() == null) {
            throw conflict("Set the hotel's three-letter chair code before creating chairs");
        }
        List<DiningChair> created = new ArrayList<>();
        java.util.Map<String, String> qrSecrets = new java.util.HashMap<>();
        for (int number = request.firstNumber(); number <= request.lastNumber(); number++) {
            String chairCode = hotel.getChairCode() + section + number;
            if (chairs.existsByHotelIdAndChairCode(hotelId, chairCode)) {
                throw conflict("Chair code already exists: " + chairCode);
            }
            String secret = newSecret();
            DiningChair createdChair = new DiningChair(UUID.randomUUID().toString(), hotelId, chairCode,
                    section, number, hashSecret(secret));
            String url = qrUrl(createdChair, secret);
            createdChair.setQrUrl(url);
            qrSecrets.put(chairCode, url);
            created.add(createdChair);
        }
        try {
            return chairs.saveAllAndFlush(created).stream()
                    .map(chair -> response(chair, qrSecrets.get(chair.getChairCode()))).toList();
        } catch (DataIntegrityViolationException exception) {
            throw conflict("One or more chair codes already exist");
        }
    }

    @Transactional(readOnly = true)
    public List<ChairResponse> list(String hotelId) {
        rls.bindHotel(hotelId);
        return chairs.findAllByHotelIdOrderByChairCodeAsc(hotelId).stream()
                .map(chair -> response(chair, chair.getQrUrl())).toList();
    }

    @Transactional(readOnly = true)
    public List<ChairResponse> assignedTo(String hotelId, String waiterId) {
        rls.bindHotel(hotelId);
        return chairs.findAllByHotelIdAndAssignedWaiterIdAndActiveTrueOrderByChairCodeAsc(hotelId, waiterId).stream()
                .map(chair -> response(chair, chair.getQrUrl())).toList();
    }

    @Transactional
    public ChairResponse getQr(String hotelId, String chairCode) {
        rls.bindHotel(hotelId);
        DiningChair chair = chair(hotelId, chairCode);
        if (chair.getQrUrl() != null && !chair.getQrUrl().isBlank()) {
            return response(chair, chair.getQrUrl());
        }
        return rotateQr(hotelId, chairCode);
    }

    @Transactional(readOnly = true)
    public List<LiveChairStatusDto> live(String hotelId) {
        return live(hotelId, null);
    }

    @Transactional(readOnly = true)
    public List<LiveChairStatusDto> liveForWaiter(String hotelId, String waiterId) {
        if (waiterId == null || waiterId.isBlank()) {
            throw bad("Waiter identity is required to read assigned chairs");
        }
        return live(hotelId, waiterId);
    }

    private List<LiveChairStatusDto> live(String hotelId, String waiterId) {
        rls.bindHotel(hotelId);
        boolean filterByWaiter = waiterId != null && !waiterId.isBlank();
        String sql = """
                SELECT c.id AS chair_id, c.chair_code, c.active,
                       CASE
                         WHEN bill_group.id IS NOT NULL THEN bill_group.floor_state
                         WHEN active_order.id IS NULL THEN 'FREE'
                         WHEN active_order.kitchen_status = 'READY' THEN 'READY'
                         WHEN active_order.kitchen_status IN ('QUEUED', 'PREPARING') THEN 'COOKING'
                         WHEN active_order.balance_due > 0 THEN 'BILL_DUE'
                         ELSE 'VACATE_PENDING'
                       END AS floor_state,
                       active_order.id AS active_order_id, active_order.order_number,
                       active_order.order_source, active_order.kitchen_status,
                       active_order.payment_status,
                       COALESCE(active_order.item_count, 0) AS item_count,
                       active_order.grand_total, active_order.balance_due,
                       bill_group.id AS bill_group_id,
                       COALESCE(bill_group.chair_codes, ARRAY[]::TEXT[]) AS bill_group_chair_codes,
                       COALESCE(bill_group.floor_state, 'FREE') AS bill_group_floor_state,
                       bill_group.grand_total AS bill_group_grand_total,
                       bill_group.balance_due AS bill_group_balance_due,
                       COALESCE(bill_group.item_count, 0) AS bill_group_item_count,
                       COALESCE(bill_group.waiter_names, ARRAY[]::TEXT[]) AS bill_group_waiter_names,
                       COALESCE(active_order.updated_at, c.updated_at) AS updated_at
                  FROM dining_chair c
                  LEFT JOIN LATERAL (
                       SELECT (ARRAY_AGG(ord.id ORDER BY ord.created_at DESC, ord.id DESC))[1] AS id,
                              (ARRAY_AGG(ord.order_number ORDER BY ord.created_at DESC, ord.id DESC))[1] AS order_number,
                              (ARRAY_AGG(ord.order_source ORDER BY ord.created_at DESC, ord.id DESC))[1] AS order_source,
                              CASE
                                WHEN BOOL_OR(ord.kitchen_status = 'READY') THEN 'READY'
                                WHEN BOOL_OR(ord.kitchen_status = 'PREPARING') THEN 'PREPARING'
                                WHEN BOOL_OR(ord.kitchen_status = 'QUEUED') THEN 'QUEUED'
                                ELSE MAX(ord.kitchen_status)
                              END AS kitchen_status,
                              CASE
                                WHEN BOOL_AND(ord.payment_status = 'PAID') THEN 'PAID'
                                WHEN BOOL_OR(ord.payment_status IN ('PARTIAL', 'PAID')) THEN 'PARTIAL'
                                ELSE 'UNPAID'
                              END AS payment_status,
                              SUM(ord.grand_total) AS grand_total,
                              SUM(GREATEST(ord.grand_total - ord.paid_amount, 0)) AS balance_due,
                              SUM(ord.active_item_count)::INTEGER AS item_count,
                              MAX(ord.updated_at) AS updated_at
                         FROM (
                              SELECT o.id, o.order_number, o.order_source, o.kitchen_status, o.payment_status,
                                     o.grand_total, o.created_at, o.updated_at,
                                     COALESCE((
                                         SELECT SUM(p.amount) FROM payment p
                                          WHERE p.hotel_id = o.hotel_id AND p.order_id = o.id
                                            AND p.refund_status = 'NONE'
                                     ), 0) AS paid_amount,
                                     COALESCE((
                                         SELECT SUM(i.quantity) FROM order_item i
                                          WHERE i.hotel_id = o.hotel_id AND i.order_id = o.id
                                            AND i.kitchen_status <> 'CANCELLED'
                                     ), 0) AS active_item_count
                                FROM pos_order o
                               WHERE o.hotel_id = c.hotel_id AND o.chair_id = c.id
                                 AND o.status <> 'CANCELLED'
                                 AND o.vacated_at IS NULL
                         ) ord
                       HAVING COUNT(*) > 0
                  ) active_order ON TRUE
                 LEFT JOIN LATERAL (
                       SELECT bg.id,
                              ARRAY_AGG(DISTINCT member_chair.chair_code ORDER BY member_chair.chair_code) AS chair_codes,
                              CASE
                                WHEN COALESCE(metrics.has_ready, FALSE) THEN 'READY'
                                WHEN COALESCE(metrics.has_cooking, FALSE) THEN 'COOKING'
                                WHEN COALESCE(metrics.balance_due, 0) > 0 THEN 'BILL_DUE'
                                ELSE 'FREE'
                              END AS floor_state,
                              COALESCE(metrics.grand_total, 0) AS grand_total,
                              COALESCE(metrics.balance_due, 0) AS balance_due,
                              COALESCE(metrics.item_count, 0) AS item_count,
                              ARRAY_REMOVE(ARRAY_AGG(DISTINCT assigned_waiter.username
                                  ORDER BY assigned_waiter.username), NULL) AS waiter_names
                         FROM chair_bill_group_member anchor_member
                         JOIN chair_bill_group bg ON bg.hotel_id = anchor_member.hotel_id
                              AND bg.id = anchor_member.bill_group_id AND bg.status = 'OPEN'
                         JOIN chair_bill_group_member member ON member.hotel_id = bg.hotel_id
                              AND member.bill_group_id = bg.id AND member.active = TRUE
                         JOIN dining_chair member_chair ON member_chair.hotel_id = member.hotel_id
                              AND member_chair.id = member.chair_id
                         LEFT JOIN staff_user assigned_waiter ON assigned_waiter.hotel_id = member_chair.hotel_id
                              AND assigned_waiter.id = member_chair.assigned_waiter_id
                         LEFT JOIN LATERAL (
                              SELECT COALESCE(SUM(order_row.grand_total), 0) AS grand_total,
                                     COALESCE(SUM(GREATEST(order_row.grand_total - payment_total.amount, 0)), 0)
                                         AS balance_due,
                                     COALESCE(SUM(item_total.quantity), 0)::INTEGER AS item_count,
                                     BOOL_OR(order_row.kitchen_status = 'READY') AS has_ready,
                                     BOOL_OR(order_row.kitchen_status IN ('QUEUED', 'PREPARING')) AS has_cooking
                                FROM chair_bill_group_order group_order
                                JOIN pos_order order_row ON order_row.hotel_id = group_order.hotel_id
                                     AND order_row.id = group_order.order_id
                                LEFT JOIN LATERAL (
                                     SELECT COALESCE(SUM(payment.amount), 0) AS amount
                                       FROM payment
                                      WHERE payment.hotel_id = order_row.hotel_id
                                        AND payment.order_id = order_row.id AND payment.refund_status = 'NONE'
                                ) payment_total ON TRUE
                                LEFT JOIN LATERAL (
                                     SELECT COALESCE(SUM(item.quantity), 0)::INTEGER AS quantity
                                       FROM order_item item
                                      WHERE item.hotel_id = order_row.hotel_id AND item.order_id = order_row.id
                                        AND item.kitchen_status <> 'CANCELLED'
                                ) item_total ON TRUE
                               WHERE group_order.hotel_id = bg.hotel_id AND group_order.bill_group_id = bg.id
                                 AND group_order.active = TRUE AND order_row.status <> 'CANCELLED'
                                 AND order_row.vacated_at IS NULL
                         ) metrics ON TRUE
                        WHERE anchor_member.hotel_id = c.hotel_id AND anchor_member.chair_id = c.id
                          AND anchor_member.active = TRUE
                        GROUP BY bg.id, metrics.has_ready, metrics.has_cooking, metrics.grand_total,
                                 metrics.balance_due, metrics.item_count
                 ) bill_group ON TRUE
                 WHERE c.hotel_id = ? AND c.active = TRUE
                """
                + (filterByWaiter ? "   AND c.assigned_waiter_id = ?\n" : "")
                + " ORDER BY c.chair_code\n";
        return filterByWaiter
                ? jdbc.query(sql, LIVE_CHAIR_STATUS_MAPPER, hotelId, waiterId)
                : jdbc.query(sql, LIVE_CHAIR_STATUS_MAPPER, hotelId);
    }

    private static final RowMapper<LiveChairStatusDto> LIVE_CHAIR_STATUS_MAPPER = (rs, rowNum) -> {
        var updatedTs = rs.getTimestamp("updated_at");
        return new LiveChairStatusDto(rs.getString("chair_id"), rs.getString("chair_code"),
                rs.getBoolean("active"), rs.getString("floor_state"), rs.getString("active_order_id"),
                rs.getString("order_number"), rs.getString("order_source"), rs.getString("kitchen_status"),
                rs.getString("payment_status"), rs.getInt("item_count"), rs.getBigDecimal("grand_total"),
                rs.getBigDecimal("balance_due"), rs.getString("bill_group_id"),
                stringArray(rs, "bill_group_chair_codes"), rs.getString("bill_group_floor_state"),
                rs.getBigDecimal("bill_group_grand_total"), rs.getBigDecimal("bill_group_balance_due"),
                rs.getInt("bill_group_item_count"), stringArray(rs, "bill_group_waiter_names"),
                updatedTs != null ? updatedTs.toInstant() : Instant.now());
    };

    private static List<String> stringArray(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
        java.sql.Array value = rs.getArray(column);
        if (value == null) return List.of();
        Object raw = value.getArray();
        if (!(raw instanceof Object[] values)) return List.of();
        List<String> result = new ArrayList<>(values.length);
        for (Object entry : values) if (entry != null) result.add(entry.toString());
        return List.copyOf(result);
    }

    @Override
    @Transactional(readOnly = true)
    public List<String> activeAssignedChairCodes(String hotelId, String waiterId) {
        rls.bindHotel(hotelId);
        return chairs.findAllByHotelIdAndAssignedWaiterIdAndActiveTrueOrderByChairCodeAsc(hotelId, waiterId).stream()
                .map(DiningChair::getChairCode).toList();
    }

    @Transactional
    public ChairResponse rotateQr(String hotelId, String chairCode) {
        rls.bindHotel(hotelId);
        DiningChair chair = chair(hotelId, chairCode);
        String secret = newSecret();
        chair.rotateQrTokenHash(hashSecret(secret));
        chair.setQrUrl(qrUrl(chair, secret));
        try {
            chairs.saveAndFlush(chair);
        } catch (DataIntegrityViolationException exception) {
            throw conflict("Could not regenerate chair QR token");
        }
        jdbc.update("""
                UPDATE dining_chair
                   SET active_session_token_hash = NULL,
                       session_locked_at = NULL,
                       updated_at = NOW()
                 WHERE hotel_id = ? AND id = ?
                """, hotelId, chair.getId());
        return response(chair, qrUrl(chair, secret));
    }

    @Transactional
    public ChairResponse assign(String hotelId, String chairCode, String waiterId) {
        rls.bindHotel(hotelId);
        DiningChair chair = chair(hotelId, chairCode);
        if (!chair.isActive()) throw conflict("An inactive chair cannot be assigned");
        if (waiterId != null) validateWaiter(hotelId, waiterId);
        chair.assignTo(waiterId);
        return response(chairs.save(chair), null);
    }

    @Transactional
    public List<ChairResponse> assignRange(String hotelId, RangeAssignmentRequest request) {
        rls.bindHotel(hotelId);
        List<String> codes = expandRange(request.fromChairCode(), request.toChairCode());
        List<DiningChair> rows = chairs.findAllByHotelIdAndChairCodeInOrderByChairCodeAsc(hotelId, codes);
        if (rows.size() != codes.size() || rows.stream().anyMatch(chair -> !chair.isActive())) {
            throw missing("The chair range contains a missing or inactive chair");
        }
        if (request.waiterId() != null) validateWaiter(hotelId, request.waiterId());
        rows.forEach(chair -> chair.assignTo(request.waiterId()));
        return chairs.saveAllAndFlush(rows).stream()
                .map(chair -> response(chair, null)).toList();
    }

    @Transactional
    public ChairResponse setActive(String hotelId, String chairCode, boolean active) {
        rls.bindHotel(hotelId);
        DiningChair chair = chair(hotelId, chairCode);
        if (!active) {
            Integer openOrders = jdbc.queryForObject("""
                    SELECT COUNT(*)
                      FROM pos_order o
                     WHERE o.hotel_id = ? AND o.chair_id = ?
                       AND o.status <> 'CANCELLED' AND o.vacated_at IS NULL
                    """, Integer.class, hotelId, chair.getId());
            Integer lockedSessions = jdbc.queryForObject("""
                    SELECT COUNT(*)
                      FROM dining_chair c
                     WHERE c.hotel_id = ? AND c.id = ?
                       AND c.active_session_token_hash IS NOT NULL
                    """, Integer.class, hotelId, chair.getId());
            boolean hasOpenOrder = openOrders != null && openOrders > 0;
            boolean hasLockedSession = lockedSessions != null && lockedSessions > 0;
            if (hasOpenOrder || hasLockedSession) {
                throw conflict("Chair " + chair.getChairCode()
                        + " is currently occupied and cannot be made inactive until vacated");
            }
        }
        chair.setActive(active);
        if (!active) chair.assignTo(null);
        return response(chairs.save(chair), null);
    }

    private void validateWaiter(String hotelId, String waiterId) {
        StaffUser waiter = users.findByIdAndHotelId(waiterId, hotelId)
                .filter(StaffUser::isActive)
                .orElseThrow(() -> missing("Active waiter not found"));
        Role role = roles.findByIdAndHotelId(waiter.getRoleId(), hotelId)
                .orElseThrow(() -> conflict("Waiter role is not configured"));
        if (!"WAITER".equals(role.getName())) throw bad("Chairs can only be assigned to WAITER users");
    }

    private DiningChair chair(String hotelId, String chairCode) {
        if (chairCode == null || !chairCode.trim().toUpperCase(Locale.ROOT).matches("[A-Z]{4}[1-9][0-9]{0,4}")) {
            throw missing("Chair not found");
        }
        return chairs.findByHotelIdAndChairCode(hotelId, chairCode.trim().toUpperCase(Locale.ROOT))
                .orElseThrow(() -> missing("Chair not found"));
    }

    private static List<String> expandRange(String from, String to) {
        ParsedCode start = parseCode(from);
        ParsedCode end = parseCode(to);
        if (!start.prefix().equals(end.prefix()) || end.number() < start.number()
                || (long) end.number() - start.number() + 1 > MAX_BULK_SIZE) {
            throw bad("Assignment range must use one hotel section and contain at most 500 chairs");
        }
        List<String> codes = new ArrayList<>();
        for (int number = start.number(); number <= end.number(); number++) {
            codes.add(start.prefix() + number);
        }
        return codes;
    }

    private static ParsedCode parseCode(String value) {
        if (value == null) throw bad("Both range chair codes are required");
        String code = value.trim().toUpperCase(Locale.ROOT);
        if (!code.matches("[A-Z]{4}[1-9][0-9]{0,4}")) throw bad("Chair code has an invalid format");
        int numberStart = 4;
        return new ParsedCode(code.substring(0, numberStart), Integer.parseInt(code.substring(numberStart)));
    }

    private static ChairResponse response(DiningChair chair, String qrUrl) {
        return new ChairResponse(chair.getId(), chair.getChairCode(), chair.isActive(), chair.getAssignedWaiterId(), qrUrl,
                chair.getCreatedAt(), chair.getUpdatedAt());
    }

    private static String qrUrl(DiningChair chair, String secret) {
        return UriComponentsBuilder.fromPath("/order").pathSegment(chair.getChairCode())
                .queryParam("t", secret).build().encode(StandardCharsets.UTF_8).toUriString();
    }

    private static String newSecret() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String hashSecret(String secret) {
        try {
            return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(secret.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }

    @Transactional
    public LiveChairStatusDto vacate(String hotelId, String userId, String role, String chairCode) {
        rls.bindHotel(hotelId);
        DiningChair chair = chair(hotelId, chairCode);
        if (isWaiter(role)) waiterAssignments.assertChairAssignedForUpdate(hotelId, userId, chairCode);
        // A new order cannot take this chair between the balance check and checkout.
        jdbc.query("SELECT id FROM dining_chair WHERE hotel_id = ? AND id = ? FOR UPDATE",
                (rs, row) -> rs.getString(1), hotelId, chair.getId());
        Boolean grouped = jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM chair_bill_group_member
                 WHERE hotel_id = ? AND chair_id = ? AND active)
                """, Boolean.class, hotelId, chair.getId());
        if (Boolean.TRUE.equals(grouped)) throw conflict("Settle or split the shared bill before checkout");
        Integer unservedCount = jdbc.queryForObject("""
                SELECT COUNT(*) FROM pos_order
                 WHERE hotel_id = ? AND chair_id = ?
                   AND status <> 'CANCELLED' AND vacated_at IS NULL
                   AND kitchen_status NOT IN ('SERVED', 'CANCELLED')
                """, Integer.class, hotelId, chair.getId());
        if (unservedCount != null && unservedCount > 0) {
            throw conflict("Cannot vacate chair while items are still in the kitchen or unserved");
        }
        Integer unpaidCount = jdbc.queryForObject("""
                SELECT COUNT(*) FROM pos_order
                 WHERE hotel_id = ? AND chair_id = ?
                   AND status <> 'CANCELLED' AND vacated_at IS NULL
                   AND payment_status <> 'PAID'
                """, Integer.class, hotelId, chair.getId());
        if (unpaidCount != null && unpaidCount > 0) {
            throw conflict("Cannot vacate chair until all orders are paid");
        }
        jdbc.update("""
                UPDATE pos_order
                   SET vacated_at = NOW(), updated_at = NOW()
                 WHERE hotel_id = ? AND chair_id = ?
                   AND vacated_at IS NULL
                """, hotelId, chair.getId());
        jdbc.update("""
                UPDATE customer_service_request
                   SET vacated_at = NOW(),
                       status = CASE WHEN status = 'OPEN' THEN 'ATTENDED' ELSE status END,
                       attended_at = CASE WHEN status = 'OPEN' THEN COALESCE(attended_at, NOW()) ELSE attended_at END,
                       attended_by = CASE WHEN status = 'OPEN' THEN COALESCE(attended_by, ?) ELSE attended_by END
                 WHERE hotel_id = ? AND chair_id = ? AND vacated_at IS NULL
                """, userId, hotelId, chair.getId());
        jdbc.update("""
                UPDATE dining_chair
                   SET active_session_token_hash = NULL,
                       session_locked_at = NULL,
                       updated_at = NOW()
                 WHERE hotel_id = ? AND id = ?
                """, hotelId, chair.getId());
        List<String> closed = jdbc.query("""
                UPDATE service_session SET state = 'CLOSED', closed_at = clock_timestamp(),
                       updated_at = clock_timestamp(), version = version + 1
                 WHERE hotel_id = ? AND chair_id = ? AND state = 'ACTIVE'
                 RETURNING id
                """, (rs, row) -> rs.getString(1), hotelId, chair.getId());
        for (String sessionId : closed) {
            audit.record(hotelId, userId, "CHAIR_CHECKED_OUT", "ServiceSession", sessionId,
                    chair.getChairCode() + " ACTIVE", "CLOSED");
            outbox.enqueue(hotelId, "CHAIR_CHECKED_OUT", "ServiceSession", sessionId,
                    java.util.Map.of("chairCode", chair.getChairCode(), "sessionId", sessionId));
        }
        return new LiveChairStatusDto(chair.getId(), chair.getChairCode(), chair.isActive(),
                "FREE", null, null, null, null, null, 0, null, null, null, List.of(), "FREE", null, null,
                0, List.of(), Instant.now());
    }

    @Transactional
    public ChairResponse resetDeviceLock(String hotelId, String userId, String role, String chairCode) {
        rls.bindHotel(hotelId);
        DiningChair chair = chair(hotelId, chairCode);
        if (isWaiter(role)) waiterAssignments.assertChairAssignedForUpdate(hotelId, userId, chairCode);
        jdbc.update("""
                UPDATE dining_chair
                   SET active_session_token_hash = NULL,
                       session_locked_at = NULL,
                       updated_at = NOW()
                 WHERE hotel_id = ? AND id = ?
                """, hotelId, chair.getId());
        return response(chair, null);
    }

    private static boolean isWaiter(String role) {
        if (role == null) return false;
        String normalized = role.trim().toUpperCase(Locale.ROOT);
        return "WAITER".equals(normalized) || "ROLE_WAITER".equals(normalized);
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    private static ResponseStatusException missing(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }

    private record ParsedCode(String prefix, int number) { }
    public record LiveChairStatusDto(String chairId, String chairCode, boolean active, String floorState,
            String activeOrderId, String orderNumber, String orderSource, String kitchenStatus,
            String paymentStatus, int itemCount, BigDecimal grandTotal, BigDecimal balanceDue,
            String billGroupId, List<String> billGroupChairCodes, String billGroupFloorState,
            BigDecimal billGroupGrandTotal, BigDecimal billGroupBalanceDue, int billGroupItemCount,
            List<String> billGroupWaiterNames, Instant updatedAt) { }
    public record BulkCreateRequest(String section, int firstNumber, int lastNumber) { }
    public record RangeAssignmentRequest(String fromChairCode, String toChairCode, String waiterId) { }
    public record ChairResponse(String id, String chairCode, boolean active, String assignedWaiterId,
            String qrUrl, Instant createdAt, Instant updatedAt) { }
}
