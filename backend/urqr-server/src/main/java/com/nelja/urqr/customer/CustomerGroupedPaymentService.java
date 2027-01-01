package com.nelja.urqr.customer;

import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.common.payment.GuestPaymentSettlement;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Creates and settles one durable payment against several QR orders in one chair or legacy table scope. */
@Service
public class CustomerGroupedPaymentService {

    private static final int MAX_ORDER_COUNT = 20;
    private static final Duration MAX_PROVIDER_LINK_TTL = Duration.ofDays(7);
    private static final List<String> PENDING_STATUSES = List.of("PENDING", "PAYMENT_FAILED", "AWAITING_CASH");

    private final PublicTableTokenService tokens;
    private final HotelRlsContext rls;
    private final JdbcTemplate jdbc;
    private final HotelRepository hotels;
    private final PaymentGatewayClient paymentGateway;
    private final GuestPaymentSettlement settlement;
    private final WaiterChairAssignmentGuard waiterAssignments;
    private final Duration intentTtl;

    @org.springframework.beans.factory.annotation.Autowired
    public CustomerGroupedPaymentService(PublicTableTokenService tokens, HotelRlsContext rls,
            JdbcTemplate jdbc, HotelRepository hotels, PaymentGatewayClient paymentGateway,
            GuestPaymentSettlement settlement,
            WaiterChairAssignmentGuard waiterAssignments,
            @Value("${app.payment.intent-ttl-seconds:604800}") long intentTtlSeconds) {
        if (intentTtlSeconds < 60 || intentTtlSeconds > 2_592_000) {
            throw new IllegalArgumentException("Payment intent TTL must be from 60 to 2592000 seconds");
        }
        this.tokens = tokens;
        this.rls = rls;
        this.jdbc = jdbc;
        this.hotels = hotels;
        this.paymentGateway = paymentGateway;
        this.settlement = settlement;
        this.waiterAssignments = waiterAssignments;
        this.intentTtl = Duration.ofSeconds(intentTtlSeconds).compareTo(MAX_PROVIDER_LINK_TTL) > 0
                ? MAX_PROVIDER_LINK_TTL : Duration.ofSeconds(intentTtlSeconds);
    }

    /** Compatibility constructor for tests and non-staff grouped payment flows. */
    public CustomerGroupedPaymentService(PublicTableTokenService tokens, HotelRlsContext rls,
            JdbcTemplate jdbc, HotelRepository hotels, PaymentGatewayClient paymentGateway,
            GuestPaymentSettlement settlement, long intentTtlSeconds) {
        this(tokens, rls, jdbc, hotels, paymentGateway, settlement,
                new WaiterChairAssignmentGuard(jdbc), intentTtlSeconds);
    }

    @Transactional
    public GroupPaymentResponse createPaymentIntent(List<OrderTrackingToken> requestedOrders,
            String idempotencyKey, String requestedMethod) {
        validateIdempotencyKey(idempotencyKey);
        String method = normalizeMethod(requestedMethod);
        List<OrderTrackingToken> selection = validateSelection(requestedOrders);
        List<String> orderIds = selection.stream().map(OrderTrackingToken::orderId).sorted().toList();

        String hotelId = null;
        for (OrderTrackingToken selected : selection) {
            String verifiedHotelId = tokens.verifyOrderTrackingToken(selected.orderId(), selected.trackingToken());
            if (hotelId == null) hotelId = verifiedHotelId;
            else if (!hotelId.equals(verifiedHotelId)) {
                throw conflict("All selected customer orders must belong to the same hotel");
            }
        }
        rls.bindHotel(hotelId);
        String idempotencyDigest = sha256(hotelId + "\u0000" + idempotencyKey);
        String requestDigest = sha256(hotelId + "\u0000" + method + "\u0000" + String.join("\u0000", orderIds));

        GroupPayment previous = findByIdempotency(hotelId, idempotencyDigest, true);
        if (previous != null) return replay(previous, requestDigest);

        List<OrderForCreation> orders = lockOrdersForCreation(hotelId, orderIds);
        if (orders.size() != orderIds.size()) throw notFound();

        // A concurrent request using the same key may have committed while this request waited for its order locks.
        previous = findByIdempotency(hotelId, idempotencyDigest, true);
        if (previous != null) return replay(previous, requestDigest);

        String diningTableId = null;
        String chairId = null;
        Boolean chairScoped = null;
        String expectedBillGroupId = null;
        boolean firstScopeOrder = true;
        boolean consistentBillGroup = true;
        long amountPaise = 0;
        for (OrderForCreation order : orders) {
            assertOrderNotReserved(hotelId, order.orderId(), null);
            boolean customerAccessible = "QR_CUSTOMER".equals(order.orderSource())
                    || (order.chairId() != null && !order.chairId().isBlank());
            if (!customerAccessible || !"OPEN".equals(order.status())
                    || !"UNPAID".equals(order.paymentStatus())
                    || (order.tableId() == null && order.chairId() == null)) {
                throw conflict("Every selected order must be an unpaid, open customer order");
            }
            if (!"SERVED".equalsIgnoreCase(order.kitchenStatus())) {
                throw conflict("Order must be SERVED before payment");
            }
            boolean orderChairScoped = order.chairId() != null;
            String orderBillGroupId = orderChairScoped
                    ? activeBillGroupForChair(hotelId, order.chairId()) : null;
            if (chairScoped == null) {
                chairScoped = orderChairScoped;
                if (orderChairScoped) chairId = order.chairId();
                else diningTableId = order.tableId();
            } else if (chairScoped != orderChairScoped) {
                throw conflict("All selected customer orders must belong to the same chair or the same table");
            }
            if (firstScopeOrder) {
                expectedBillGroupId = orderBillGroupId;
                firstScopeOrder = false;
            } else if (!java.util.Objects.equals(expectedBillGroupId, orderBillGroupId)) {
                consistentBillGroup = false;
            }
            boolean sameChair = orderChairScoped && chairId.equals(order.chairId());
            boolean sameTable = !orderChairScoped && diningTableId.equals(order.tableId());
            boolean sameBillGroup = orderChairScoped && consistentBillGroup && expectedBillGroupId != null
                    && expectedBillGroupId.equals(orderBillGroupId);
            if (!sameChair && !sameTable && !sameBillGroup) {
                throw conflict("Orders on different chairs must belong to the same active merged chair bill");
            }
            amountPaise = addPaise(amountPaise, toPaise(order.grandTotal()));
        }
        String chairBillGroupId = chairScoped != null && chairScoped && consistentBillGroup
                ? expectedBillGroupId : null;
        assertCompleteMergedBill(hotelId, chairBillGroupId, orderIds);
        if (amountPaise <= 0) throw conflict("A zero-value order group does not need a payment");
        if (hasRecordedPayments(hotelId, orderIds)) {
            throw conflict("Orders with recorded payments cannot start a grouped customer payment");
        }
        Hotel hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE").orElseThrow(CustomerGroupedPaymentService::notFound);
        if (Boolean.FALSE.equals(hotel.getReceiptDetails().get("selfCheckoutEnabled"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Self-checkout is disabled for this hotel; please pay at the counter or via waiter.");
        }

        String groupId = "gpi_" + idempotencyDigest.substring(0, 36);
        Instant expiresAt = Instant.now().plus(intentTtl);
        String status = "CASH".equals(method) ? "AWAITING_CASH" : "PENDING";
        int inserted = jdbc.update("""
                INSERT INTO customer_payment_group
                    (id, hotel_id, dining_table_id, chair_id, chair_bill_group_id,
                     idempotency_digest, request_digest,
                     amount_paise, currency_code, payment_method, status, expires_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (hotel_id, idempotency_digest) DO NOTHING
                """, groupId, hotelId, diningTableId, chairId, chairBillGroupId,
                idempotencyDigest, requestDigest, amountPaise, hotel.getCurrencyCode(), method, status,
                Timestamp.from(expiresAt));
        if (inserted == 0) {
            GroupPayment raced = findByIdempotency(hotelId, idempotencyDigest, true);
            if (raced == null) throw conflict("Grouped payment could not be reserved");
            return replay(raced, requestDigest);
        }

        String providerTransactionId = null;
        String paymentUrl = null;
        if (!"CASH".equals(method)) {
            PaymentGatewayClient.PaymentLink link = paymentGateway.createPaymentLink(
                    new PaymentGatewayClient.PaymentRequest(groupId, hotelId, groupId, amountPaise,
                            hotel.getCurrencyCode(), method, orderIds));
            providerTransactionId = link.providerTransactionId();
            paymentUrl = link.paymentUrl();
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET provider_transaction_id = ?, payment_url = ?, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                    """, providerTransactionId, paymentUrl, hotelId, groupId);
        }

        for (OrderForCreation order : orders) {
            String paymentReference = paymentReference(groupId, order.orderId(), method);
            jdbc.update("""
                    INSERT INTO customer_payment_group_order
                        (id, hotel_id, payment_group_id, order_id, amount_paise, payment_reference_no)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """, UUID.randomUUID().toString(), hotelId, groupId, order.orderId(),
                    toPaise(order.grandTotal()), paymentReference);
            int reserved = jdbc.update("""
                    UPDATE pos_order
                       SET active_customer_payment_id = ?, active_customer_payment_expires_at = ?
                     WHERE hotel_id = ? AND id = ?
                       AND active_customer_payment_id IS NULL
                    """, groupId, Timestamp.from(expiresAt), hotelId, order.orderId());
            if (reserved != 1) throw conflict("A selected order was reserved by another payment");
        }
        return response(loadGroup(hotelId, groupId, false));
    }

    @Transactional
    public GroupPaymentResponse status(String orderId, String trackingToken, String groupId) {
        String hotelId = tokens.verifyOrderTrackingToken(orderId, trackingToken);
        rls.bindHotel(hotelId);
        GroupPayment group = loadGroup(hotelId, groupId, false);
        if (!isMember(hotelId, groupId, orderId)) throw notFound();
        group = expireIfNeeded(group);
        return response(group);
    }

    @Transactional
    public GroupPaymentResponse loadGroupForDevOutcome(String hotelId, String orderId, String groupId) {
        rls.bindHotel(hotelId);
        GroupPayment group = loadGroup(hotelId, groupId, true);
        if (!isMember(hotelId, groupId, orderId)) throw notFound();
        return response(group);
    }

    @Transactional
    public GroupPaymentResponse cancelGroupReservationForSwitch(String hotelId, String orderId, String groupId) {
        rls.bindHotel(hotelId);
        GroupPayment group = loadGroup(hotelId, groupId, true);
        if (!isMember(hotelId, groupId, orderId)) throw notFound();
        List<String> orderIds = memberOrderIds(hotelId, groupId);
        lockOrders(hotelId, orderIds);
        group = loadGroup(hotelId, groupId, true);
        if (PENDING_STATUSES.contains(group.status())) {
            expireGroup(group);
        } else {
            clearReservations(hotelId, groupId);
        }
        return response(loadGroup(hotelId, groupId, false));
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public GroupPaymentResponse confirmCash(String hotelId, String userId, String callerRole, String groupId) {
        rls.bindHotel(hotelId);
        loadGroup(hotelId, groupId, false);
        List<String> orderIds = memberOrderIds(hotelId, groupId);
        lockOrders(hotelId, orderIds);
        if (isWaiter(callerRole)) {
            for (String orderId : orderIds.stream().sorted().toList()) {
                waiterAssignments.assertOrderAssignedForUpdate(hotelId, userId, orderId);
            }
        }
        GroupPayment group = loadGroup(hotelId, groupId, true);
        if (!"CASH".equals(group.method())) throw conflict("Only a grouped cash payment can be confirmed here");
        if ("CASH_CONFIRMED".equals(group.status())) return response(group);
        if (!"AWAITING_CASH".equals(group.status())) {
            throw conflict("This grouped cash payment is no longer awaiting confirmation");
        }
        if (!group.expiresAt().isAfter(Instant.now())) {
            expireGroup(group);
            return response(loadGroup(hotelId, groupId, false));
        }
        List<GroupOrder> orders = lockAndLoadGroupOrders(hotelId, groupId);
        validateOrdersForSettlement(group, orders, true);
        if (hasRecordedPayments(hotelId, orderIds)) {
            throw conflict("A grouped payment order already has a recorded payment");
        }
        clearReservations(hotelId, groupId);
        for (GroupOrder order : orders) {
            settlement.settleWithStaff(hotelId, userId, callerRole, order.orderId(), "CASH",
                    BigDecimal.valueOf(order.amountPaise(), 2), order.paymentReference());
        }
        jdbc.update("""
                UPDATE customer_payment_group
                   SET status = 'CASH_CONFIRMED', cash_confirmed_by = ?, cash_confirmed_at = clock_timestamp(),
                       updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND status = 'AWAITING_CASH'
                """, userId, hotelId, groupId);
        closeChairBillGroupIfSettled(hotelId, group.chairBillGroupId());
        return response(loadGroup(hotelId, groupId, false));
    }

    @Transactional
    public CustomerPaymentService.WebhookResult captureIfGrouped(CustomerPaymentService.PaymentEvent event) {
        GroupPayment observed = findWebhookGroup(event);
        if (observed == null) return null;
        validateGroupEvent(event, observed, "CAPTURED");
        lockProviderPaymentId(event.providerPaymentId());
        rls.bindHotel(observed.hotelId());
        List<String> orderIds = memberOrderIds(observed.hotelId(), observed.id());
        lockOrders(observed.hotelId(), orderIds);
        GroupPayment group = loadGroup(observed.hotelId(), observed.id(), true);
        if ("CAPTURED".equals(group.status())) {
            if (!event.providerPaymentId().equals(group.providerPaymentId())) {
                throw conflict("A different provider payment already captured this grouped intent");
            }
            return new CustomerPaymentService.WebhookResult("CAPTURED", true);
        }
        if (!List.of("PENDING", "PAYMENT_FAILED").contains(group.status())) {
            throw conflict("Grouped payment is not available for capture");
        }
        if (!List.of("UPI", "CARD").contains(group.method())) {
            throw conflict("Only UPI and card grouped payments can be captured by webhook");
        }
        rejectReusedProviderPaymentId(event.providerPaymentId(), group);
        if (!group.expiresAt().isAfter(Instant.now())) {
            throw conflict("Grouped payment intent has expired");
        }
        List<GroupOrder> orders = lockAndLoadGroupOrders(group.hotelId(), group.id());
        validateOrdersForSettlement(group, orders, true);
        if (hasRecordedPayments(group.hotelId(), orderIds)) {
            throw conflict("A grouped payment order already has a recorded payment");
        }
        clearReservations(group.hotelId(), group.id());
        for (GroupOrder order : orders) {
            settlement.settle(group.hotelId(), order.orderId(), group.method(),
                    BigDecimal.valueOf(order.amountPaise(), 2), order.paymentReference());
        }
        jdbc.update("""
                UPDATE customer_payment_group
                   SET status = 'CAPTURED', provider_payment_id = ?, updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND status IN ('PENDING', 'PAYMENT_FAILED')
                """, event.providerPaymentId(), group.hotelId(), group.id());
        closeChairBillGroupIfSettled(group.hotelId(), group.chairBillGroupId());
        return new CustomerPaymentService.WebhookResult("CAPTURED", false);
    }

    @Transactional
    public CustomerPaymentService.WebhookResult paymentFailedIfGrouped(CustomerPaymentService.PaymentEvent event) {
        GroupPayment observed = findWebhookGroup(event);
        if (observed == null) return null;
        validateGroupEvent(event, observed, "PAYMENT_FAILED");
        rls.bindHotel(observed.hotelId());
        List<String> orderIds = memberOrderIds(observed.hotelId(), observed.id());
        lockOrders(observed.hotelId(), orderIds);
        GroupPayment group = loadGroup(observed.hotelId(), observed.id(), true);
        if ("CAPTURED".equals(group.status()) || "CASH_CONFIRMED".equals(group.status())) {
            return new CustomerPaymentService.WebhookResult("CAPTURED", true);
        }
        if ("PAYMENT_FAILED".equals(group.status())) {
            return new CustomerPaymentService.WebhookResult("PAYMENT_FAILED", true);
        }
        if (!"PENDING".equals(group.status())) throw conflict("Grouped payment is not pending");
        jdbc.update("""
                UPDATE customer_payment_group
                   SET status = 'PAYMENT_FAILED', updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND status = 'PENDING'
                """, group.hotelId(), group.id());
        return new CustomerPaymentService.WebhookResult("PAYMENT_FAILED", false);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public CustomerPaymentService.WebhookResult refundIfGrouped(CustomerPaymentService.PaymentEvent event) {
        GroupPayment observed = findWebhookGroup(event);
        if (observed == null) return null;
        validateGroupEvent(event, observed, "REFUNDED");
        lockProviderPaymentId(event.providerPaymentId());
        rls.bindHotel(observed.hotelId());
        List<String> orderIds = memberOrderIds(observed.hotelId(), observed.id());
        lockOrders(observed.hotelId(), orderIds);
        GroupPayment group = loadGroup(observed.hotelId(), observed.id(), true);
        if ("REFUNDED".equals(group.status())) {
            if (!event.providerPaymentId().equals(group.providerPaymentId())) {
                throw conflict("Refund does not match the grouped provider payment");
            }
            return new CustomerPaymentService.WebhookResult("REFUNDED", true);
        }
        if (!"CAPTURED".equals(group.status())
                || !event.providerPaymentId().equals(group.providerPaymentId())) {
            throw conflict("Refund does not match a captured grouped payment");
        }
        if (event.amountPaise() != group.amountPaise()) {
            throw conflict("Only a full refund matching the grouped payment can be recorded");
        }
        List<GroupPaymentRow> rows = jdbc.query("""
                SELECT member.order_id, member.payment_reference_no, payment.method, payment.amount,
                       payment.refund_status
                  FROM customer_payment_group_order member
                  JOIN payment ON payment.hotel_id = member.hotel_id
                              AND payment.order_id = member.order_id
                              AND payment.reference_no = member.payment_reference_no
                 WHERE member.hotel_id = ? AND member.payment_group_id = ?
                 ORDER BY member.order_id
                """, (rs, row) -> new GroupPaymentRow(rs.getString("order_id"),
                rs.getString("payment_reference_no"), rs.getString("method"), rs.getBigDecimal("amount"),
                rs.getString("refund_status")), group.hotelId(), group.id());
        List<GroupOrder> members = loadGroupOrders(group.hotelId(), group.id(), false);
        if (rows.size() != members.size() || rows.stream().anyMatch(row -> !"NONE".equals(row.refundStatus()))) {
            throw conflict("Grouped payment records are incomplete or already refunded");
        }
        BigDecimal total = rows.stream().map(GroupPaymentRow::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (toPaise(total) != group.amountPaise()) throw conflict("Grouped payment records do not match the capture");

        for (GroupPaymentRow row : rows) {
            jdbc.update("""
                    UPDATE payment
                       SET refund_status = 'REFUNDED', refunded_at = CURRENT_TIMESTAMP
                     WHERE hotel_id = ? AND order_id = ? AND reference_no = ? AND refund_status = 'NONE'
                    """, group.hotelId(), row.orderId(), row.paymentReference());
            jdbc.update("""
                    UPDATE pos_order o
                       SET refund_status = 'REFUNDED',
                           refunded_amount = COALESCE((SELECT SUM(p.amount) FROM payment p
                               WHERE p.hotel_id = o.hotel_id AND p.order_id = o.id
                                 AND p.refund_status = 'REFUNDED'), 0),
                           refund_confirmed_by = COALESCE(refund_confirmed_by, 'RAZORPAY'),
                           refund_confirmed_at = COALESCE(refund_confirmed_at, CURRENT_TIMESTAMP),
                           updated_at = CURRENT_TIMESTAMP
                     WHERE o.hotel_id = ? AND o.id = ?
                    """, group.hotelId(), row.orderId());
        }
        jdbc.update("""
                UPDATE customer_payment_group
                   SET status = 'REFUNDED', updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND status = 'CAPTURED'
                """, group.hotelId(), group.id());
        return new CustomerPaymentService.WebhookResult("REFUNDED", false);
    }

    /** Prevent the legacy single-order intent path from competing with a live grouped intent. */
    @Transactional
    public void assertOrderNotReserved(String hotelId, String orderId, String allowedPaymentId) {
        assertOrderNotReserved(hotelId, orderId, allowedPaymentId, false);
    }

    /** A fresh single-order intent may replace an older single intent; capture rechecks the active ID. */
    @Transactional
    public void assertOrderNotReserved(String hotelId, String orderId, String allowedPaymentId,
            boolean allowSingleIntentReplacement) {
        List<GroupPaymentReservation> reservations = jdbc.query("""
                SELECT o.active_customer_payment_id,
                       COALESCE(o.active_customer_payment_expires_at, payment_group.expires_at) AS expires_at,
                       payment_group.status
                  FROM pos_order o
                  LEFT JOIN customer_payment_group payment_group
                    ON payment_group.hotel_id = o.hotel_id
                   AND payment_group.id = o.active_customer_payment_id
                 WHERE o.hotel_id = ? AND o.id = ?
                 FOR UPDATE OF o
                """, (rs, row) -> {
            Timestamp expiry = rs.getTimestamp("expires_at");
            return new GroupPaymentReservation(rs.getString("active_customer_payment_id"),
                    rs.getString("status"), expiry == null ? null : expiry.toInstant());
        }, hotelId, orderId);
        if (reservations.isEmpty()) throw notFound();
        GroupPaymentReservation reservation = reservations.getFirst();
        if (reservation.groupId() == null) return;
        if (reservation.groupId().equals(allowedPaymentId)) return;
        if (allowSingleIntentReplacement && reservation.status() == null
                && reservation.groupId().startsWith("pi_")) return;
        boolean pending = reservation.status() == null || PENDING_STATUSES.contains(reservation.status());
        if (pending && (reservation.expiresAt() == null || reservation.expiresAt().isAfter(Instant.now()))) {
            throw conflict("Order is reserved by an active customer payment");
        }
        releaseReservation(hotelId, reservation.groupId(),
                reservation.status() != null && PENDING_STATUSES.contains(reservation.status()));
    }

    @Transactional
    public void reserveSingleIntent(String hotelId, String orderId, String intentId) {
        int updated = jdbc.update("""
                UPDATE pos_order
                   SET active_customer_payment_id = ?, active_customer_payment_expires_at = ?
                 WHERE hotel_id = ? AND id = ?
                   AND (active_customer_payment_id IS NULL
                        OR active_customer_payment_id = ?
                        OR active_customer_payment_id LIKE 'pi\\_%' ESCAPE '\\')
                """, intentId, Timestamp.from(Instant.now().plus(intentTtl)), hotelId, orderId, intentId);
        if (updated != 1) throw conflict("Order is reserved by another customer payment intent");
    }

    @Transactional
    public void releaseSingleIntentForCapture(String hotelId, String orderId, String intentId) {
        List<String> activeIds = jdbc.query("""
                SELECT active_customer_payment_id FROM pos_order
                 WHERE hotel_id = ? AND id = ? FOR UPDATE
                """, (rs, row) -> rs.getString("active_customer_payment_id"), hotelId, orderId);
        if (activeIds.isEmpty()) throw notFound();
        String activeId = activeIds.getFirst();
        if (activeId == null) return; // Existing intents created before reservation support.
        if (!activeId.equals(intentId)) {
            throw conflict("Order is reserved by another customer payment intent");
        }
        jdbc.update("""
                UPDATE pos_order
                   SET active_customer_payment_id = NULL, active_customer_payment_expires_at = NULL
                 WHERE hotel_id = ? AND id = ? AND active_customer_payment_id = ?
                """, hotelId, orderId, intentId);
    }

    private GroupPaymentResponse replay(GroupPayment group, String requestDigest) {
        if (!group.requestDigest().equals(requestDigest)) {
            throw conflict("Idempotency-Key was already used with a different grouped payment request");
        }
        group = expireIfNeeded(group);
        return response(group);
    }

    private GroupPayment expireIfNeeded(GroupPayment group) {
        if (!PENDING_STATUSES.contains(group.status()) || group.expiresAt().isAfter(Instant.now())) return group;
        List<String> ids = memberOrderIds(group.hotelId(), group.id());
        lockOrders(group.hotelId(), ids);
        GroupPayment current = loadGroup(group.hotelId(), group.id(), true);
        if (PENDING_STATUSES.contains(current.status()) && !current.expiresAt().isAfter(Instant.now())) {
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET status = 'EXPIRED', updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                    """, group.hotelId(), group.id());
            clearReservations(group.hotelId(), group.id());
            return loadGroup(group.hotelId(), group.id(), false);
        }
        return current;
    }

    private void releaseReservation(String hotelId, String groupId, boolean expired) {
        if (expired) {
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET status = 'EXPIRED', updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                    """, hotelId, groupId);
        }
        clearReservations(hotelId, groupId);
    }

    private void expireGroup(GroupPayment group) {
        jdbc.update("""
                UPDATE customer_payment_group
                   SET status = 'EXPIRED', updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ? AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                """, group.hotelId(), group.id());
        clearReservations(group.hotelId(), group.id());
    }

    private void clearReservations(String hotelId, String groupId) {
        jdbc.update("""
                UPDATE pos_order
                   SET active_customer_payment_id = NULL, active_customer_payment_expires_at = NULL
                 WHERE hotel_id = ? AND active_customer_payment_id = ?
                """, hotelId, groupId);
    }

    private List<OrderForCreation> lockOrdersForCreation(String hotelId, List<String> orderIds) {
        String placeholders = String.join(",", java.util.Collections.nCopies(orderIds.size(), "?"));
        Object[] arguments = new Object[orderIds.size() + 1];
        arguments[0] = hotelId;
        for (int index = 0; index < orderIds.size(); index++) arguments[index + 1] = orderIds.get(index);
        return jdbc.query("""
                SELECT id, table_id, chair_id, order_source, status, payment_status, kitchen_status, grand_total,
                       active_customer_payment_id, active_customer_payment_expires_at
                  FROM pos_order
                 WHERE hotel_id = ? AND id IN (%s)
                 ORDER BY id
                 FOR UPDATE
                """.formatted(placeholders), (rs, row) -> new OrderForCreation(rs.getString("id"),
                rs.getString("table_id"), rs.getString("chair_id"), rs.getString("order_source"), rs.getString("status"),
                rs.getString("payment_status"), rs.getString("kitchen_status"), rs.getBigDecimal("grand_total"),
                rs.getString("active_customer_payment_id"),
                rs.getTimestamp("active_customer_payment_expires_at") == null ? null
                        : rs.getTimestamp("active_customer_payment_expires_at").toInstant()), arguments);
    }

    private List<GroupOrder> lockAndLoadGroupOrders(String hotelId, String groupId) {
        return loadGroupOrders(hotelId, groupId, true);
    }

    private List<GroupOrder> loadGroupOrders(String hotelId, String groupId, boolean forUpdate) {
        return jdbc.query("""
                SELECT order_row.id AS order_id, order_row.table_id, order_row.chair_id, order_row.order_source,
                       order_row.status, order_row.payment_status, order_row.grand_total,
                       order_row.active_customer_payment_id, member.amount_paise,
                       member.payment_reference_no
                  FROM customer_payment_group_order member
                  JOIN pos_order order_row ON order_row.hotel_id = member.hotel_id AND order_row.id = member.order_id
                 WHERE member.hotel_id = ? AND member.payment_group_id = ?
                 ORDER BY order_row.id
                """ + (forUpdate ? " FOR UPDATE OF order_row" : ""), (rs, row) -> new GroupOrder(
                rs.getString("order_id"), rs.getString("table_id"), rs.getString("chair_id"), rs.getString("order_source"),
                rs.getString("status"), rs.getString("payment_status"), rs.getBigDecimal("grand_total"),
                rs.getString("active_customer_payment_id"), rs.getLong("amount_paise"),
                rs.getString("payment_reference_no")), hotelId, groupId);
    }

    private void validateOrdersForSettlement(GroupPayment group, List<GroupOrder> orders, boolean requireReservation) {
        if (orders.size() < 2) throw conflict("Grouped payment members are incomplete");
        long total = 0;
        for (GroupOrder order : orders) {
            boolean sameScope = group.chairBillGroupId() != null
                    ? order.chairId() != null
                        && group.chairBillGroupId().equals(activeBillGroupForChair(group.hotelId(), order.chairId()))
                    : group.chairId() != null
                        ? group.chairId().equals(order.chairId())
                        : group.diningTableId() != null && group.diningTableId().equals(order.tableId());
            boolean customerAccessible = "QR_CUSTOMER".equals(order.orderSource())
                    || (order.chairId() != null && !order.chairId().isBlank());
            if (!sameScope || !customerAccessible
                    || !"OPEN".equals(order.status()) || !"UNPAID".equals(order.paymentStatus())
                    || toPaise(order.grandTotal()) != order.amountPaise()
                    || (requireReservation && !group.id().equals(order.activePaymentId()))) {
                throw conflict("A grouped payment order changed or is no longer eligible for payment");
            }
            total = addPaise(total, order.amountPaise());
        }
        if (total != group.amountPaise()) throw conflict("Grouped payment member amounts do not match the intent");
    }

    private GroupPayment findWebhookGroup(CustomerPaymentService.PaymentEvent event) {
        rls.allowPlatformAdministration();
        List<GroupPayment> groups = jdbc.query("""
                SELECT id, hotel_id, dining_table_id, chair_id, chair_bill_group_id, idempotency_digest, request_digest,
                       amount_paise, currency_code, payment_method, status, provider_transaction_id,
                       provider_payment_id, payment_url, expires_at
                  FROM customer_payment_group
                 WHERE id = ? OR provider_transaction_id = ? OR provider_payment_id = ?
                 ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END
                 LIMIT 1
                """, this::mapGroup, event.intentId(), event.intentId(), event.providerPaymentId(), event.intentId());
        return groups.stream().findFirst().orElse(null);
    }

    private GroupPayment findByIdempotency(String hotelId, String digest, boolean forUpdate) {
        List<GroupPayment> groups = jdbc.query("""
                SELECT id, hotel_id, dining_table_id, chair_id, chair_bill_group_id, idempotency_digest, request_digest,
                       amount_paise, currency_code, payment_method, status, provider_transaction_id,
                       provider_payment_id, payment_url, expires_at
                  FROM customer_payment_group
                 WHERE hotel_id = ? AND idempotency_digest = ?
                """ + (forUpdate ? " FOR UPDATE" : ""), this::mapGroup, hotelId, digest);
        return groups.stream().findFirst().orElse(null);
    }

    // Called after locking the requested orders. A merge may have committed while
    // the guest was reviewing the previous amount on the payment screen.
    void assertSingleOrderIsCurrentBill(String hotelId, String chairId, String orderId) {
        if (chairId != null) {
            assertCompleteMergedBill(hotelId, activeBillGroupForChair(hotelId, chairId), List.of(orderId));
        }
    }

    private void assertCompleteMergedBill(String hotelId, String groupId, List<String> orderIds) {
        if (groupId == null) return;
        List<String> current = jdbc.query("""
                SELECT o.id
                  FROM chair_bill_group_order m
                  JOIN pos_order o ON o.hotel_id = m.hotel_id AND o.id = m.order_id
                 WHERE m.hotel_id = ? AND m.bill_group_id = ? AND m.active
                   AND o.status = 'OPEN' AND o.payment_status <> 'PAID' AND o.vacated_at IS NULL
                """, (rs, row) -> rs.getString(1), hotelId, groupId);
        if (current.size() != orderIds.size() || !current.containsAll(orderIds)) {
            throw conflict("The merged bill has changed. Refresh the bill before paying.");
        }
    }

    private String activeBillGroupForChair(String hotelId, String chairId) {
        List<String> ids = jdbc.query("""
                SELECT bill_group.id
                  FROM chair_bill_group_member member
                  JOIN chair_bill_group bill_group
                    ON bill_group.hotel_id = member.hotel_id AND bill_group.id = member.bill_group_id
                 WHERE member.hotel_id = ? AND member.chair_id = ?
                   AND member.active = TRUE AND bill_group.status = 'OPEN'
                 ORDER BY bill_group.created_at DESC
                 LIMIT 1
                """, (rs, row) -> rs.getString(1), hotelId, chairId);
        return ids.isEmpty() ? null : ids.getFirst();
    }

    private void closeChairBillGroupIfSettled(String hotelId, String billGroupId) {
        if (billGroupId == null) return;
        int closed = jdbc.update("""
                UPDATE chair_bill_group bill_group
                   SET status = 'SETTLED', closed_at = clock_timestamp(), version = version + 1
                 WHERE bill_group.hotel_id = ? AND bill_group.id = ? AND bill_group.status = 'OPEN'
                   AND NOT EXISTS (
                       SELECT 1
                         FROM chair_bill_group_member member
                         JOIN pos_order order_row
                           ON order_row.hotel_id = member.hotel_id AND order_row.chair_id = member.chair_id
                        WHERE member.hotel_id = bill_group.hotel_id
                          AND member.bill_group_id = bill_group.id AND member.active = TRUE
                          AND order_row.status <> 'CANCELLED' AND order_row.payment_status <> 'PAID'
                   )
                """, hotelId, billGroupId);
        if (closed == 1) {
            com.nelja.urqr.common.access.ChairBillMembership.releaseUnusedVisits(jdbc, hotelId, billGroupId);
            jdbc.update("""
                    UPDATE chair_bill_group_order
                       SET active = FALSE, removed_at = clock_timestamp()
                     WHERE hotel_id = ? AND bill_group_id = ? AND active = TRUE
                    """, hotelId, billGroupId);
            jdbc.update("""
                    UPDATE chair_bill_group_member
                       SET active = FALSE, removed_at = clock_timestamp()
                     WHERE hotel_id = ? AND bill_group_id = ? AND active = TRUE
                    """, hotelId, billGroupId);
        }
    }

    private GroupPayment loadGroup(String hotelId, String groupId, boolean forUpdate) {
        List<GroupPayment> groups = jdbc.query("""
                SELECT id, hotel_id, dining_table_id, chair_id, chair_bill_group_id, idempotency_digest, request_digest,
                       amount_paise, currency_code, payment_method, status, provider_transaction_id,
                       provider_payment_id, payment_url, expires_at
                  FROM customer_payment_group
                 WHERE hotel_id = ? AND id = ?
                """ + (forUpdate ? " FOR UPDATE" : ""), this::mapGroup, hotelId, groupId);
        return groups.stream().findFirst().orElseThrow(CustomerGroupedPaymentService::notFound);
    }

    private GroupPayment mapGroup(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
        return new GroupPayment(rs.getString("id"), rs.getString("hotel_id"), rs.getString("dining_table_id"),
                rs.getString("chair_id"), rs.getString("chair_bill_group_id"),
                rs.getString("idempotency_digest"), rs.getString("request_digest"), rs.getLong("amount_paise"),
                rs.getString("currency_code"), rs.getString("payment_method"), rs.getString("status"),
                rs.getString("provider_transaction_id"), rs.getString("provider_payment_id"),
                rs.getString("payment_url"), rs.getTimestamp("expires_at").toInstant());
    }

    private List<String> memberOrderIds(String hotelId, String groupId) {
        return jdbc.queryForList("""
                SELECT order_id FROM customer_payment_group_order
                 WHERE hotel_id = ? AND payment_group_id = ? ORDER BY order_id
                """, String.class, hotelId, groupId);
    }

    private boolean isMember(String hotelId, String groupId, String orderId) {
        Boolean exists = jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM customer_payment_group_order
                                WHERE hotel_id = ? AND payment_group_id = ? AND order_id = ?)
                """, Boolean.class, hotelId, groupId, orderId);
        return Boolean.TRUE.equals(exists);
    }

    private void lockOrders(String hotelId, List<String> orderIds) {
        if (orderIds.isEmpty()) throw notFound();
        String placeholders = String.join(",", java.util.Collections.nCopies(orderIds.size(), "?"));
        Object[] arguments = new Object[orderIds.size() + 1];
        arguments[0] = hotelId;
        for (int index = 0; index < orderIds.size(); index++) arguments[index + 1] = orderIds.get(index);
        List<String> locked = jdbc.query("""
                SELECT id FROM pos_order
                 WHERE hotel_id = ? AND id IN (%s)
                 ORDER BY id
                 FOR UPDATE
                """.formatted(placeholders), (rs, row) -> rs.getString("id"), arguments);
        if (locked.size() != orderIds.size()) throw notFound();
    }

    private boolean hasRecordedPayments(String hotelId, List<String> orderIds) {
        String placeholders = String.join(",", java.util.Collections.nCopies(orderIds.size(), "?"));
        Object[] arguments = new Object[orderIds.size() + 1];
        arguments[0] = hotelId;
        for (int index = 0; index < orderIds.size(); index++) arguments[index + 1] = orderIds.get(index);
        Integer count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM payment WHERE hotel_id = ? AND order_id IN (%s)
                """.formatted(placeholders), Integer.class, arguments);
        return count != null && count > 0;
    }

    private void rejectReusedProviderPaymentId(String providerPaymentId, GroupPayment group) {
        rls.allowPlatformAdministration();
        List<String> usedBy = jdbc.query("""
                SELECT hotel_id FROM payment WHERE reference_no = ?
                UNION ALL
                SELECT hotel_id FROM customer_payment_group
                 WHERE provider_payment_id = ? AND id <> ?
                LIMIT 1
                """, (rs, row) -> rs.getString(1), providerPaymentId, providerPaymentId, group.id());
        if (!usedBy.isEmpty()) throw conflict("Provider payment id was already used for another settlement");
        rls.bindHotel(group.hotelId());
    }

    private void lockProviderPaymentId(String providerPaymentId) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))",
                (org.springframework.jdbc.core.ResultSetExtractor<Void>) rs -> {
                    if (!rs.next()) throw new IllegalStateException("Provider payment lock was not acquired");
                    return null;
                }, providerPaymentId);
    }

    private void validateGroupEvent(CustomerPaymentService.PaymentEvent event, GroupPayment group,
            String expectedEvent) {
        if (event == null || !expectedEvent.equals(event.event()) || !validIdentifier(event.intentId(), 120)
                || !validIdentifier(event.providerPaymentId(), 120) || event.amountPaise() <= 0
                || (event.orderId() != null && !group.id().equals(event.orderId()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid grouped " + expectedEvent + " event");
        }
        if (event.amountPaise() != group.amountPaise()) {
            throw conflict("Payment event amount does not match the grouped intent");
        }
        if (event.method() != null && !event.method().isBlank()) {
            String eventMethod = switch (event.method().trim().toUpperCase(Locale.ROOT)) {
                case "UPI" -> "UPI";
                case "CARD" -> "CARD";
                default -> throw conflict("Payment event method is not supported for a grouped intent");
            };
            if (!eventMethod.equals(group.method())) throw conflict("Payment event method does not match the intent");
        }
    }

    private GroupPaymentResponse response(GroupPayment group) {
        return new GroupPaymentResponse(group.id(), memberOrderIds(group.hotelId(), group.id()),
                group.amountPaise(), group.currency(), group.method(), group.status(), group.paymentUrl(),
                null, group.providerTransactionId(), group.chairBillGroupId(),
                group.expiresAt());
    }

    private static List<OrderTrackingToken> validateSelection(List<OrderTrackingToken> requested) {
        if (requested == null || requested.size() < 2 || requested.size() > MAX_ORDER_COUNT
                || requested.stream().anyMatch(order -> order == null || !validIdentifier(order.orderId(), 96)
                        || !validIdentifier(order.trackingToken(), 2048))
                || requested.stream().map(OrderTrackingToken::orderId).distinct().count() != requested.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Select between 2 and 20 distinct customer orders with tracking tokens");
        }
        return requested.stream().sorted(java.util.Comparator.comparing(OrderTrackingToken::orderId)).toList();
    }

    private static String normalizeMethod(String method) {
        if (method == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment method is required");
        String normalized = method.trim().toUpperCase(Locale.ROOT);
        if (!List.of("CASH", "UPI", "CARD").contains(normalized)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment method must be CASH, UPI, or CARD");
        }
        return normalized;
    }

    private static String paymentReference(String groupId, String orderId, String method) {
        String prefix = "CASH".equals(method) ? "CASH_GRP_" : "pay_group_";
        return prefix + sha256(groupId + "\u0000" + orderId).substring(0, 40);
    }

    private static long addPaise(long left, long right) {
        try {
            return Math.addExact(left, right);
        } catch (ArithmeticException exception) {
            throw conflict("Grouped payment total is too large");
        }
    }

    private static long toPaise(BigDecimal amount) {
        try {
            return amount.movePointRight(2).longValueExact();
        } catch (ArithmeticException exception) {
            throw conflict("Order amount cannot be represented in paise");
        }
    }

    private static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is not available", exception);
        }
    }

    private static void validateIdempotencyKey(String key) {
        if (!validIdentifier(key, 255)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A valid Idempotency-Key header is required");
        }
    }

    private static boolean validIdentifier(String value, int maxLength) {
        return value != null && !value.isBlank() && value.length() <= maxLength
                && value.chars().noneMatch(Character::isISOControl);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    private static boolean isWaiter(String callerRole) {
        if (callerRole == null) return false;
        String role = callerRole.trim().toUpperCase(Locale.ROOT);
        return "WAITER".equals(role) || "ROLE_WAITER".equals(role);
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer QR payment group not found");
    }

    private record GroupPayment(String id, String hotelId, String diningTableId, String chairId,
            String chairBillGroupId,
            String idempotencyDigest,
            String requestDigest, long amountPaise, String currency, String method, String status,
            String providerTransactionId, String providerPaymentId, String paymentUrl, Instant expiresAt) { }
    private record OrderForCreation(String orderId, String tableId, String chairId, String orderSource, String status,
            String paymentStatus, String kitchenStatus, BigDecimal grandTotal, String activePaymentId,
            Instant activePaymentExpiresAt) { }
    private record GroupOrder(String orderId, String tableId, String chairId, String orderSource, String status,
            String paymentStatus, BigDecimal grandTotal, String activePaymentId, long amountPaise,
            String paymentReference) { }
    private record GroupPaymentReservation(String groupId, String status, Instant expiresAt) { }
    private record GroupPaymentRow(String orderId, String paymentReference, String method,
            BigDecimal amount, String refundStatus) { }

    public record OrderTrackingToken(String orderId, String trackingToken) { }
    public record GroupPaymentResponse(String intentId, List<String> orderIds, long amountPaise,
            String currency, String method, String status, String paymentUrl, String upiUrl,
            String providerTransactionId, String chairBillGroupId, Instant expiresAt) {
        public GroupPaymentResponse(String intentId, List<String> orderIds, long amountPaise,
                String currency, String method, String status, String paymentUrl, String upiUrl,
                String providerTransactionId, Instant expiresAt) {
            this(intentId, orderIds, amountPaise, currency, method, status, paymentUrl, upiUrl,
                    providerTransactionId, null, expiresAt);
        }
    }
}
