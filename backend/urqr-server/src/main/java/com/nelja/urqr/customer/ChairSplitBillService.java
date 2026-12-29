package com.nelja.urqr.customer;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicChairTokenService;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.common.access.HotelEntitlementService;
import com.nelja.urqr.common.access.HotelModule;
import com.nelja.urqr.common.payment.GuestPaymentSettlement;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Chair-only Split Bill service (Equal, Item-Unit, Custom & Pay-Remaining)
 * covering concurrent dish locks, 5-min pending expiry, late overpay auto-refunds,
 * multi-round chair combining, integer-paisa remainder distribution, and pay-only passes.
 */
@Service
public class ChairSplitBillService {

    static final Duration SPLIT_PENDING_TTL = Duration.ofMinutes(5);
    static final Duration SPLIT_CASH_TTL = Duration.ofMinutes(30);
    private static final long MIN_ONLINE_GATEWAY_PAISE = 100L;
    private static final int MAX_SPLIT_SHARES = 20;

    private final JdbcTemplate jdbc;
    private final HotelRepository hotels;
    private final HotelRlsContext rls;
    private final PublicTableTokenService tokens;
    private final PublicChairTokenService chairTokens;
    private final PaymentGatewayClient paymentGateway;
    private final GuestPaymentSettlement settlement;
    private final ObjectMapper objectMapper;
    private final HotelEntitlementService entitlements;

    @Autowired
    public ChairSplitBillService(
            JdbcTemplate jdbc,
            HotelRepository hotels,
            HotelRlsContext rls,
            PublicTableTokenService tokens,
            PublicChairTokenService chairTokens,
            PaymentGatewayClient paymentGateway,
            GuestPaymentSettlement settlement,
            ObjectMapper objectMapper,
            HotelEntitlementService entitlements) {
        this.jdbc = jdbc;
        this.hotels = hotels;
        this.rls = rls;
        this.tokens = tokens;
        this.chairTokens = chairTokens;
        this.paymentGateway = paymentGateway;
        this.settlement = settlement;
        this.objectMapper = objectMapper;
        this.entitlements = entitlements;
    }

    /** Used by ChairOccupiedDialog & DevPayment when resolving hotel for a chair code. */
    @Transactional(readOnly = true)
    public String resolveHotelIdForChair(String chairCode, String qrSecret) {
        if (qrSecret == null || qrSecret.isBlank()) {
            return chairTokens.resolveActiveChairByCode(chairCode).hotelId();
        }
        return chairTokens.resolveChair(chairCode, qrSecret).hotelId();
    }

    /** Resolves one member order ID for a split share group (supports multi-order waterfall splits). */
    @Transactional(readOnly = true)
    public String resolveOrderIdForShare(String hotelId, String groupId, String fallbackOrderId) {
        rls.bindHotel(hotelId);
        List<String> orderIds = jdbc.queryForList("""
                SELECT order_id
                  FROM customer_payment_group_order
                 WHERE hotel_id = ? AND payment_group_id = ?
                 ORDER BY amount_paise DESC, order_id ASC
                 LIMIT 1
                """, String.class, hotelId, groupId);
        return orderIds.isEmpty() ? fallbackOrderId : orderIds.getFirst();
    }

    /** Used by ChairOccupiedDialog when a second guest scans the same chair QR. */
    @Transactional
    public SplitAccessResponse getSplitAccessForOccupiedChair(String chairCode, String qrSecret) {
        PublicChairTokenService.ResolvedChair chair = chairTokens.resolveChair(chairCode, qrSecret);
        requireCustomerModule(chair.hotelId());
        Hotel hotel = activeHotel(chair.hotelId());
        rls.bindHotel(hotel.getId());

        ChairLockRow lock = lockChair(hotel.getId(), chair.chairId());
        List<ActiveOrderRow> activeOrders = loadActiveChairOrders(hotel.getId(), chair.chairId(), false);
        if (activeOrders.isEmpty()) {
            return new SplitAccessResponse(chair.chairCode(), false, null, 0L, 0L);
        }
        long grandTotalPaise = sumGrandTotalPaise(activeOrders);
        long remainingDuePaise = sumRemainingDuePaise(activeOrders);
        if (remainingDuePaise <= 0) {
            return new SplitAccessResponse(chair.chairCode(), false, null, 0L, grandTotalPaise);
        }
        boolean flagEnabled = isSplitBillEnabled(hotel);
        SplitSessionRow existingSession = loadActiveSplitSession(hotel.getId(), chair.chairId(), false);
        boolean allowed = flagEnabled || (existingSession != null && "PARTIALLY_PAID".equals(existingSession.status()));
        if (!allowed) {
            return new SplitAccessResponse(chair.chairCode(), false, null, remainingDuePaise, grandTotalPaise);
        }
        Instant lockTime = ensureChairSessionLockTimestamp(hotel.getId(), chair.chairId(), lock.sessionLockedAt());
        String splitJoinToken = tokens.issueChairSplitJoinToken(hotel.getId(), chair.chairId(), chair.chairCode(), lockTime);
        return new SplitAccessResponse(chair.chairCode(), true, splitJoinToken, remainingDuePaise, grandTotalPaise);
    }

    @Transactional
    public SplitBillStateResponse getChairSplitState(String chairCode, String qrSecret,
            String chairSessionToken, String splitJoinToken) {
        ChairAccessContext ctx = resolveChairAccess(chairCode, qrSecret, chairSessionToken, splitJoinToken, true);
        return buildSplitStateResponse(ctx);
    }

    @Transactional
    public SplitBillStateResponse getOrderSplitState(String orderId, String trackingToken, String splitJoinToken) {
        ChairAccessContext ctx = resolveChairAccessFromOrder(orderId, trackingToken, splitJoinToken);
        return buildSplitStateResponse(ctx);
    }

    @Transactional
    public SplitBillStateResponse getStaffChairSplitState(String hotelId, String chairCode) {
        return getStaffChairSplitState(hotelId, chairCode, null);
    }

    @Transactional
    public SplitBillStateResponse getStaffChairSplitState(String hotelId, String chairCode, String orderId) {
        rls.bindHotel(hotelId);
        String normalizedCode = chairCode == null ? "" : chairCode.trim().toUpperCase(Locale.ROOT);
        if (normalizedCode.isEmpty()) {
            throw bad("chairCode is required");
        }
        List<String> chairIds = jdbc.queryForList("""
                SELECT id FROM dining_chair
                 WHERE hotel_id = ? AND UPPER(chair_code) = UPPER(?)
                """, String.class, hotelId, normalizedCode);
        if (chairIds.isEmpty()) {
            throw notFound("Chair not found: " + normalizedCode);
        }
        String chairId = chairIds.getFirst();
        Hotel hotel = activeHotel(hotelId);
        ChairLockRow lock = lockChair(hotelId, chairId);
        String cleanOrderId = orderId == null ? "" : orderId.trim();
        if (!cleanOrderId.isEmpty()) {
            List<Map<String, Object>> targetRows = jdbc.queryForList("""
                    SELECT vacated_at, created_at
                      FROM pos_order
                     WHERE hotel_id = ? AND id = ? AND chair_id = ?
                     LIMIT 1
                    """, hotelId, cleanOrderId, chairId);
            if (!targetRows.isEmpty() && targetRows.getFirst().get("vacated_at") != null) {
                Timestamp vacatedTs = (Timestamp) targetRows.getFirst().get("vacated_at");
                Timestamp createdTs = (Timestamp) targetRows.getFirst().get("created_at");
                return buildHistoricalOrderSplitStateResponse(
                        hotel, chairId, lock.chairCode(), cleanOrderId,
                        vacatedTs.toInstant(), createdTs == null ? Instant.EPOCH : createdTs.toInstant());
            }
        }
        return buildSplitStateResponse(new ChairAccessContext(hotel, chairId, lock.chairCode(), lock.sessionLockedAt(), false));
    }

    private ChairAccessContext resolveChairAccessFromOrder(String orderId, String trackingToken, String splitJoinToken) {
        String hotelId = tokens.verifyOrderTrackingToken(orderId, trackingToken);
        rls.bindHotel(hotelId);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT o.chair_id, c.chair_code
                  FROM pos_order o
                  JOIN dining_chair c ON c.hotel_id = o.hotel_id AND c.id = o.chair_id
                 WHERE o.hotel_id = ? AND o.id = ?
                """, hotelId, orderId);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Split bill requires a chair-assigned order");
        }
        String chairId = (String) rows.getFirst().get("chair_id");
        String chairCode = (String) rows.getFirst().get("chair_code");
        Hotel hotel = activeHotel(hotelId);
        requireCustomerModule(hotelId);
        ChairLockRow lock = lockChair(hotelId, chairId);
        boolean payOnly = splitJoinToken != null && !splitJoinToken.isBlank()
                && lock.sessionLockedAt() != null
                && tokens.isValidChairSplitJoinToken(splitJoinToken, hotelId, chairId, lock.sessionLockedAt());
        return new ChairAccessContext(hotel, chairId, chairCode, lock.sessionLockedAt(), payOnly);
    }

    @Transactional
    public SplitBillStateResponse updateSplitConfig(String chairCode, String qrSecret,
            String chairSessionToken, String splitJoinToken, SplitConfigRequest request) {
        ChairAccessContext ctx = resolveChairAccess(chairCode, qrSecret, chairSessionToken, splitJoinToken, true);
        return updateSplitConfigInternal(ctx, request);
    }

    @Transactional
    public SplitBillStateResponse updateOrderSplitConfig(String orderId, String trackingToken,
            String splitJoinToken, SplitConfigRequest request) {
        ChairAccessContext ctx = resolveChairAccessFromOrder(orderId, trackingToken, splitJoinToken);
        return updateSplitConfigInternal(ctx, request);
    }

    private SplitBillStateResponse updateSplitConfigInternal(ChairAccessContext ctx, SplitConfigRequest request) {
        if (request == null || request.splitMode() == null) {
            throw bad("splitMode is required");
        }
        String mode = normalizeSplitMode(request.splitMode());
        int totalShares = request.totalShares() == null ? 2 : request.totalShares();
        if (totalShares < 1 || totalShares > MAX_SPLIT_SHARES) {
            throw bad("totalShares must be between 1 and " + MAX_SPLIT_SHARES);
        }
        List<ActiveOrderRow> orders = loadActiveChairOrders(ctx.hotel().getId(), ctx.chairId(), true);
        if (orders.isEmpty()) {
            throw conflict("No active orders found on this chair");
        }
        expirePendingSharesForChair(ctx.hotel().getId(), ctx.chairId());
        SplitSessionRow session = loadActiveSplitSession(ctx.hotel().getId(), ctx.chairId(), true);
        boolean hasPartialSession = session != null && "PARTIALLY_PAID".equals(session.status());
        if (!isSplitBillEnabled(ctx.hotel()) && !hasPartialSession) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Split bill is disabled for this hotel");
        }

        Instant lockedAt = ensureChairSessionLockTimestamp(ctx.hotel().getId(), ctx.chairId(), ctx.sessionLockedAt());
        String splitToken = tokens.issueChairSplitJoinToken(ctx.hotel().getId(), ctx.chairId(), ctx.chairCode(), lockedAt);
        String splitTokenHash = sha256(splitToken);

        if (session == null) {
            String newSessionId = "css_" + UUID.randomUUID().toString().replace("-", "");
            jdbc.update("""
                    INSERT INTO chair_split_session
                        (id, hotel_id, chair_id, chair_session_locked_at, split_mode, mode_locked,
                         total_shares, split_join_token_hash, status)
                    VALUES (?, ?, ?, ?, ?, FALSE, ?, ?, 'OPEN')
                    """, newSessionId, ctx.hotel().getId(), ctx.chairId(), Timestamp.from(lockedAt),
                    mode, totalShares, splitTokenHash);
        } else {
            if (session.modeLocked() && !session.splitMode().equals(mode)) {
                throw conflict("Split mode cannot change once a split payment has been confirmed");
            }
            if (session.modeLocked() && totalShares < countPaidShares(ctx.hotel().getId(), session.id())) {
                throw conflict("Total shares cannot be less than already-paid shares");
            }
            jdbc.update("""
                    UPDATE chair_split_session
                       SET split_mode = ?, total_shares = ?, split_join_token_hash = ?,
                           chair_session_locked_at = COALESCE(chair_session_locked_at, ?),
                           updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                    """, mode, totalShares, splitTokenHash, Timestamp.from(lockedAt), ctx.hotel().getId(), session.id());
        }

        publishSplitUpdated(ctx.hotel().getId(), ctx.chairCode(), orders.getFirst().id(), "CONFIG_UPDATED");
        return buildSplitStateResponse(new ChairAccessContext(ctx.hotel(), ctx.chairId(), ctx.chairCode(), lockedAt, ctx.payOnly()));
    }

    @Transactional
    public SplitSharePaymentResponse createSplitSharePayment(
            String chairCode,
            String qrSecret,
            String chairSessionToken,
            String splitJoinToken,
            String trackingOrderId,
            String trackingToken,
            String idempotencyKey,
            CreateSplitShareRequest request) {
        validateIdempotencyKey(idempotencyKey);
        if (request == null) throw bad("Split payment request is required");
        String method = normalizeRequestedMethod(request.method());
        String requestedMode = request.splitMode() == null ? "EQUAL" : normalizeSplitMode(request.splitMode());

        ChairAccessContext ctx;
        if (trackingOrderId != null && !trackingOrderId.isBlank() && trackingToken != null && !trackingToken.isBlank()) {
            String hotelId = tokens.verifyOrderTrackingToken(trackingOrderId, trackingToken);
            rls.bindHotel(hotelId);
            Hotel hotel = activeHotel(hotelId);
            requireCustomerModule(hotelId);
            List<String> chairIds = jdbc.queryForList("""
                    SELECT chair_id FROM pos_order WHERE hotel_id = ? AND id = ? AND chair_id IS NOT NULL
                    """, String.class, hotelId, trackingOrderId);
            if (chairIds.isEmpty()) throw conflict("Order is not attached to a chair");
            String resolvedChairId = chairIds.getFirst();
            ChairLockRow lock = lockChair(hotelId, resolvedChairId);
            ctx = new ChairAccessContext(hotel, resolvedChairId, lock.chairCode(), lock.sessionLockedAt(), false);
        } else {
            ctx = resolveChairAccess(chairCode, qrSecret, chairSessionToken, splitJoinToken, true);
        }

        String hotelId = ctx.hotel().getId();
        String idempotencyDigest = sha256(hotelId + "\u0000split\u0000" + idempotencyKey.trim());

        List<ActiveOrderRow> orders = loadActiveChairOrders(hotelId, ctx.chairId(), true);
        if (orders.isEmpty()) throw conflict("No open orders found on this chair");

        // Idempotent replay before creating new share (Scenario 1.13).
        GroupShareRow existingShare = findShareByIdempotency(hotelId, idempotencyDigest, true);
        if (existingShare != null) {
            return toShareResponse(hotelId, existingShare);
        }

        expirePendingSharesForChair(hotelId, ctx.chairId());
        orders = loadActiveChairOrders(hotelId, ctx.chairId(), true);

        int heldItems = countHeldItems(hotelId, orders);
        if (heldItems > 0 && !Boolean.TRUE.equals(request.acknowledgeHeldItems())) {
            throw conflict("There are " + heldItems + " held future course item(s) on this chair. Please confirm or cancel them first.");
        }
        int unservedNonHeld = countUnservedNonHeldItems(hotelId, orders);
        if (unservedNonHeld > 0 || (heldItems == 0 && orders.stream().anyMatch(o -> !"SERVED".equalsIgnoreCase(o.kitchenStatus())))) {
            throw conflict("All items on this chair must be SERVED before customer split checkout");
        }

        if (!"CASH".equals(method) && Boolean.FALSE.equals(ctx.hotel().getReceiptDetails().get("selfCheckoutEnabled"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Self-checkout is disabled for this hotel; please pay via waiter.");
        }
        if ("CASH".equals(method) && Boolean.FALSE.equals(ctx.hotel().getReceiptDetails().get("payAtCounterEnabled"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Waiter/Counter cash settlement is disabled for this hotel.");
        }

        long remainingDuePaise = sumRemainingDuePaise(orders);
        if (remainingDuePaise <= 0) {
            throw conflict("This chair's balance is already fully paid");
        }

        SplitSessionRow session = ensureSplitSessionForShare(ctx, requestedMode, request.totalShares(), orders);
        boolean payAllRemaining = Boolean.TRUE.equals(request.payAllRemaining());
        if (session.modeLocked() && !payAllRemaining && !session.splitMode().equals(requestedMode)) {
            throw conflict("Split mode is locked to " + session.splitMode() + " once the first share is paid");
        }

        long reservedByPendingPaise = sumPendingSharesPaise(hotelId, session.id());
        long availableToReservePaise = Math.max(0L, remainingDuePaise - reservedByPendingPaise);
        if (availableToReservePaise <= 0) {
            throw conflict("Remaining balance is already covered by pending guest payments");
        }

        List<UnitClaimCandidate> unitCandidates = List.of();
        long shareGrossPaise;
        int shareIndex;
        int totalShares = session.totalShares();

        if (payAllRemaining) {
            shareGrossPaise = availableToReservePaise;
            shareIndex = countNonExpiredShares(hotelId, session.id()) + 1;
        } else if ("ITEM_UNIT".equals(requestedMode)) {
            if (request.units() == null || request.units().isEmpty()) {
                throw bad("Select at least one dish unit to pay for");
            }
            unitCandidates = resolveAndVerifyUnitCandidates(hotelId, orders, request.units());
            long rawUnitsSum = unitCandidates.stream().mapToLong(UnitClaimCandidate::unitTotalPaise).sum();
            shareGrossPaise = Math.min(rawUnitsSum, availableToReservePaise);
            shareIndex = countNonExpiredShares(hotelId, session.id()) + 1;
        } else if ("CUSTOM".equals(requestedMode)) {
            long requestedCustom = request.customAmountPaise() == null ? 0L : request.customAmountPaise();
            if (requestedCustom <= 0) {
                throw bad("Custom split amount must be greater than zero");
            }
            if (requestedCustom > availableToReservePaise) {
                throw conflict("Custom amount exceeds available unpaid chair balance of " + availableToReservePaise + " paise");
            }
            shareGrossPaise = requestedCustom;
            shareIndex = countNonExpiredShares(hotelId, session.id()) + 1;
        } else {
            // EQUAL split with integer floor + remainder absorbed on last unpaid share (Scenario 1.10)
            int paidCount = countPaidShares(hotelId, session.id());
            int pendingCount = countPendingShares(hotelId, session.id());
            int remainingShareSlots = Math.max(1, totalShares - paidCount - pendingCount);
            if (remainingShareSlots <= 1) {
                shareGrossPaise = availableToReservePaise;
            } else {
                shareGrossPaise = Math.max(1L, availableToReservePaise / remainingShareSlots);
            }
            shareIndex = paidCount + pendingCount + 1;
        }

        long loyaltyAppliedPaise = request.loyaltyAppliedPaise() == null ? 0L : request.loyaltyAppliedPaise();
        if (loyaltyAppliedPaise < 0 || loyaltyAppliedPaise > shareGrossPaise) {
            throw bad("Loyalty deduction must be between 0 and the share amount");
        }
        long netPayablePaise = shareGrossPaise - loyaltyAppliedPaise;

        if (netPayablePaise > 0 && netPayablePaise < MIN_ONLINE_GATEWAY_PAISE && ("UPI".equals(method) || "CARD".equals(method))) {
            throw bad("Online UPI/Card split share must be at least ₹1.00; pay via Cash or use Pay Remaining Balance.");
        }

        String groupId = "gpi_" + idempotencyDigest.substring(0, 36);
        String effectiveMethod = netPayablePaise == 0 ? "ZERO" : method;
        String effectiveMode = payAllRemaining ? "CUSTOM" : requestedMode;
        Instant expiresAt = Instant.now().plus("CASH".equals(effectiveMethod) ? SPLIT_CASH_TTL : SPLIT_PENDING_TTL);
        String initialStatus = netPayablePaise == 0 ? "CAPTURED"
                : ("CASH".equals(effectiveMethod) ? "AWAITING_CASH" : "PENDING");
        String requestDigest = sha256(hotelId + "\u0000" + effectiveMode + "\u0000" + effectiveMethod
                + "\u0000" + shareGrossPaise + "\u0000" + loyaltyAppliedPaise);

        int inserted = jdbc.update("""
                INSERT INTO customer_payment_group
                    (id, hotel_id, dining_table_id, chair_id, split_session_id, split_mode,
                     share_index, total_shares, idempotency_digest, request_digest,
                     amount_paise, loyalty_applied_paise, currency_code, payment_method,
                     status, expires_at)
                VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (hotel_id, idempotency_digest) DO NOTHING
                """,
                groupId, hotelId, ctx.chairId(), session.id(), effectiveMode,
                shareIndex, totalShares, idempotencyDigest, requestDigest,
                netPayablePaise, loyaltyAppliedPaise, ctx.hotel().getCurrencyCode(),
                effectiveMethod, initialStatus, Timestamp.from(expiresAt));
        if (inserted == 0) {
            GroupShareRow raced = findShareByIdempotency(hotelId, idempotencyDigest, true);
            if (raced != null) return toShareResponse(hotelId, raced);
            throw conflict("Split share could not be reserved");
        }

        // Claim unit rows atomically via partial unique index (Scenarios 1.1 & 1.9).
        String claimStatus = netPayablePaise == 0 ? "PAID" : "CLAIMED";
        for (UnitClaimCandidate unit : unitCandidates) {
            try {
                jdbc.update("""
                        INSERT INTO chair_split_unit_claim
                            (id, hotel_id, split_session_id, payment_group_id, order_id, order_item_id,
                             unit_index, unit_total_paise, unit_pre_tax_paise, unit_discount_paise,
                             unit_cgst_paise, unit_sgst_paise, unit_vat_paise, status)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        "csuc_" + UUID.randomUUID().toString().replace("-", ""),
                        hotelId, session.id(), groupId, unit.orderId(), unit.orderItemId(),
                        unit.unitIndex(), unit.unitTotalPaise(), unit.unitPreTaxPaise(),
                        unit.unitDiscountPaise(), unit.unitCgstPaise(), unit.unitSgstPaise(),
                        unit.unitVatPaise(), claimStatus);
            } catch (DataIntegrityViolationException duplicateUnit) {
                throw conflict("One or more selected dish units were already claimed or paid by another guest");
            }
        }

        // Allocate netPayablePaise waterfall across unpaid orders on this chair (Scenario 1.19).
        List<OrderAllocation> allocations = allocateAcrossOrders(orders, netPayablePaise);
        for (OrderAllocation alloc : allocations) {
            String refNo = splitPaymentReference(groupId, alloc.orderId(), effectiveMethod);
            jdbc.update("""
                    INSERT INTO customer_payment_group_order
                        (id, hotel_id, payment_group_id, order_id, amount_paise, payment_reference_no)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """, UUID.randomUUID().toString(), hotelId, groupId, alloc.orderId(),
                    alloc.amountPaise(), refNo);
        }

        if (netPayablePaise == 0) {
            // ₹0 share covered by discount/loyalty: mark session mode locked / settled cleanly (Scenario 1.21).
            reconcileSessionStatusAfterSettlement(hotelId, session.id(), ctx.chairId());
            publishSplitUpdated(hotelId, ctx.chairCode(), orders.getFirst().id(), "ZERO_SHARE_SETTLED");
            return toShareResponse(hotelId, findShareById(hotelId, groupId));
        }

        if ("UPI".equals(effectiveMethod) || "CARD".equals(effectiveMethod)) {
            List<String> memberIds = allocations.stream().map(OrderAllocation::orderId).toList();
            PaymentGatewayClient.PaymentLink link = paymentGateway.createPaymentLink(
                    new PaymentGatewayClient.PaymentRequest(
                            groupId, hotelId, groupId, netPayablePaise,
                            ctx.hotel().getCurrencyCode(), effectiveMethod, memberIds));
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET provider_transaction_id = ?, payment_url = ?, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                    """, link.providerTransactionId(), link.paymentUrl(), hotelId, groupId);
        }

        if ("CASH".equals(effectiveMethod) && netPayablePaise > 0) {
            createSplitCashServiceRequest(hotelId, ctx.chairId(), groupId, shareIndex, totalShares, netPayablePaise, orders);
        }

        publishSplitUpdated(hotelId, ctx.chairCode(), orders.getFirst().id(),
                "CASH".equals(effectiveMethod) ? "CASH_SHARE_REQUESTED" : "SHARE_CREATED");
        return toShareResponse(hotelId, findShareById(hotelId, groupId));
    }

    @Transactional
    public SplitBillStateResponse cancelSplitShare(String chairCode, String qrSecret,
            String chairSessionToken, String splitJoinToken, String intentId) {
        ChairAccessContext ctx = resolveChairAccess(chairCode, qrSecret, chairSessionToken, splitJoinToken, true);
        return cancelSplitShareInternal(ctx, intentId);
    }

    @Transactional
    public SplitBillStateResponse cancelOrderSplitShare(String orderId, String trackingToken,
            String splitJoinToken, String intentId) {
        ChairAccessContext ctx = resolveChairAccessFromOrder(orderId, trackingToken, splitJoinToken);
        return cancelSplitShareInternal(ctx, intentId);
    }

    private SplitBillStateResponse cancelSplitShareInternal(ChairAccessContext ctx, String intentId) {
        String hotelId = ctx.hotel().getId();
        GroupShareRow share = findShareByIdForUpdate(hotelId, intentId);
        if (share == null || !ctx.chairId().equals(share.chairId())) {
            throw notFound("Split share not found for this chair");
        }
        if (List.of("PENDING", "PAYMENT_FAILED", "AWAITING_CASH").contains(share.status())) {
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET status = 'CANCELLED', updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                    """, hotelId, intentId);
            releaseUnitClaimsForGroup(hotelId, intentId);
            clearOrderReservationForGroup(hotelId, intentId);
            closeSplitCashServiceRequest(hotelId, intentId, null);
            List<ActiveOrderRow> orders = loadActiveChairOrders(hotelId, ctx.chairId(), false);
            if (!orders.isEmpty()) {
                publishSplitUpdated(hotelId, ctx.chairCode(), orders.getFirst().id(), "SHARE_CANCELLED");
            }
        }
        return buildSplitStateResponse(ctx);
    }

    /** Called by CustomerGroupedPaymentService on CAPTURED webhook or staff confirmCash for split groups. */
    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public CustomerPaymentService.WebhookResult settleSplitShareFromCapture(
            String hotelId, String groupId, String providerPaymentId, String method, long capturedPaise, boolean isStaffCash,
            String staffUserId, String staffRole) {
        GroupShareRow group = findShareByIdForUpdate(hotelId, groupId);
        if (group == null) return null;

        if ("CAPTURED".equals(group.status()) || "CASH_CONFIRMED".equals(group.status())) {
            return new CustomerPaymentService.WebhookResult(group.status(), true);
        }
        if ("LATE_OVERPAY".equals(group.status())) {
            return new CustomerPaymentService.WebhookResult("LATE_OVERPAY", true);
        }

        List<ActiveOrderRow> chairOrders = group.chairId() == null
                ? List.of() : loadActiveChairOrders(hotelId, group.chairId(), true);
        long remainingDuePaise = sumRemainingDuePaise(chairOrders);

        boolean expiredOrCancelled = List.of("EXPIRED", "CANCELLED").contains(group.status())
                || (!isStaffCash && group.expiresAt() != null && !group.expiresAt().isAfter(Instant.now()));
        boolean balanceShort = !isStaffCash && remainingDuePaise < group.amountPaise();

        // Scenario 1.3: Late Razorpay webhook after 5-min timeout OR after another friend already covered the chair balance!
        if (!isStaffCash && (expiredOrCancelled || balanceShort)) {
            return recordLateOverpayAndRefund(hotelId, group, providerPaymentId, capturedPaise);
        }

        if (!List.of("PENDING", "PAYMENT_FAILED", "AWAITING_CASH").contains(group.status())) {
            throw conflict("Split share payment is not open for settlement");
        }
        if (isStaffCash && !"AWAITING_CASH".equals(group.status())) {
            throw conflict("Only AWAITING_CASH shares can be confirmed here");
        }

        List<AllocationRow> allocations = loadAllocationsForGroup(hotelId, groupId);
        if (allocations.isEmpty()) throw conflict("Split share order allocations missing");

        for (AllocationRow alloc : allocations) {
            if (alloc.amountPaise() <= 0) continue;
            BigDecimal amount = BigDecimal.valueOf(alloc.amountPaise(), 2);
            if (isStaffCash) {
                settlement.settleWithStaff(hotelId, staffUserId, staffRole, alloc.orderId(), "CASH",
                        amount, alloc.paymentReferenceNo());
            } else {
                String ref = providerPaymentId != null && allocations.size() == 1
                        ? providerPaymentId : alloc.paymentReferenceNo();
                settlement.settle(hotelId, alloc.orderId(), method, amount, ref);
            }
        }

        jdbc.update("""
                UPDATE chair_split_unit_claim
                   SET status = 'PAID'
                 WHERE hotel_id = ? AND payment_group_id = ? AND status = 'CLAIMED'
                """, hotelId, groupId);

        if (isStaffCash) {
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET status = 'CASH_CONFIRMED', cash_confirmed_by = ?, cash_confirmed_at = clock_timestamp(),
                           updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                    """, staffUserId, hotelId, groupId);
            closeSplitCashServiceRequest(hotelId, groupId, staffUserId);
        } else {
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET status = 'CAPTURED', provider_payment_id = ?, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                    """, providerPaymentId, hotelId, groupId);
        }

        if (group.splitSessionId() != null) {
            reconcileSessionStatusAfterSettlement(hotelId, group.splitSessionId(), group.chairId());
        }
        if (group.chairId() != null && !chairOrders.isEmpty()) {
            String chairCode = resolveChairCode(hotelId, group.chairId());
            if (chairCode != null) {
                publishSplitUpdated(hotelId, chairCode, chairOrders.getFirst().id(), "SPLIT_SHARE_PAID");
            }
        }
        return new CustomerPaymentService.WebhookResult(isStaffCash ? "CASH_CONFIRMED" : "CAPTURED", false);
    }

    /** Called when PAYMENT_FAILED arrives on a split group so claimed items unlock immediately (Scenario 1.2). */
    @Transactional
    public void releaseOnSplitPaymentFailure(String hotelId, String groupId) {
        GroupShareRow group = findShareByIdForUpdate(hotelId, groupId);
        if (group == null) return;
        releaseUnitClaimsForGroup(hotelId, groupId);
        clearOrderReservationForGroup(hotelId, groupId);
        if (group.chairId() != null) {
            String chairCode = resolveChairCode(hotelId, group.chairId());
            List<ActiveOrderRow> orders = loadActiveChairOrders(hotelId, group.chairId(), false);
            if (chairCode != null && !orders.isEmpty()) {
                publishSplitUpdated(hotelId, chairCode, orders.getFirst().id(), "SHARE_FAILED");
            }
        }
    }

    private CustomerPaymentService.WebhookResult recordLateOverpayAndRefund(
            String hotelId, GroupShareRow group, String providerPaymentId, long capturedPaise) {
        PaymentGatewayClient.RefundResult refund = paymentGateway.refundPayment(
                new PaymentGatewayClient.RefundRequest(
                        hotelId, providerPaymentId, capturedPaise, group.id(),
                        "Late split payment capture after expiry or balance settlement"));
        String refundStatus = refund.succeeded() ? "REFUNDED" : "FAILED";
        jdbc.update("""
                UPDATE customer_payment_group
                   SET status = 'LATE_OVERPAY',
                       provider_payment_id = COALESCE(provider_payment_id, ?),
                       provider_refund_id = ?,
                       refund_status = ?,
                       refunded_at = CASE WHEN ? = 'REFUNDED' THEN clock_timestamp() ELSE refunded_at END,
                       late_overpay_at = clock_timestamp(),
                       updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ?
                """, providerPaymentId, refund.refundId(), refundStatus, refundStatus, hotelId, group.id());

        String auditId = "aud_" + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("""
                INSERT INTO audit_record (id, hotel_id, user_id, action, entity, entity_id, old_value, new_value, created_at)
                VALUES (?, ?, NULL, 'SPLIT_LATE_OVERPAY', 'Payment', ?, ?, ?, clock_timestamp())
                """, auditId, hotelId, group.id(), group.status(),
                "LATE_OVERPAY " + capturedPaise + "p (" + providerPaymentId + ") refund=" + refundStatus);

        if (group.chairId() != null) {
            String chairCode = resolveChairCode(hotelId, group.chairId());
            enqueueOutbox(hotelId, group.id(), "ORDER_UPDATED", Map.of(
                    "paymentGroupId", group.id(),
                    "chairCode", chairCode == null ? "" : chairCode,
                    "lateOverpay", true,
                    "amountPaise", capturedPaise,
                    "refundStatus", refundStatus,
                    "providerPaymentId", providerPaymentId == null ? "" : providerPaymentId));
        }
        return new CustomerPaymentService.WebhookResult("LATE_OVERPAY", false);
    }

    private SplitBillStateResponse buildHistoricalOrderSplitStateResponse(
            Hotel hotel,
            String chairId,
            String chairCode,
            String orderId,
            Instant orderVacatedAt,
            Instant orderCreatedAt) {
        String hotelId = hotel.getId();
        SplitSessionRow session = loadSplitSessionForHistoricalOrder(
                hotelId, chairId, orderId, orderVacatedAt, orderCreatedAt);
        List<ActiveOrderRow> orders = loadHistoricalOrdersForSplitSession(
                hotelId, chairId, orderId, session == null ? null : session.id(), orderVacatedAt);
        long grandTotalPaise = sumGrandTotalPaise(orders);
        long paidPaise = sumPaidPaise(orders);
        long writeOffPaise = sumWriteOffPaise(orders);
        long remainingDuePaise = Math.max(0L, grandTotalPaise - paidPaise - writeOffPaise);
        int heldItemCount = countHeldItems(hotelId, orders);

        boolean splitFlagEnabled = isSplitBillEnabled(hotel);
        boolean splitEnabled = splitFlagEnabled || session != null;
        String splitMode = session == null ? "FULL" : session.splitMode();
        boolean modeLocked = session != null && session.modeLocked();
        int totalShares = session == null ? 2 : Math.max(1, session.totalShares());
        long overpaidCreditPaise = session == null ? 0L : session.overpaidCreditPaise();
        if (paidPaise > grandTotalPaise) {
            overpaidCreditPaise = Math.max(overpaidCreditPaise, paidPaise - grandTotalPaise);
        }

        List<GroupShareRow> shares = session == null ? List.of() : loadSharesForSession(hotelId, session.id());
        int paidSharesCount = (int) shares.stream()
                .filter(s -> "CAPTURED".equals(s.status()) || "CASH_CONFIRMED".equals(s.status()))
                .count();
        List<SplitUnitItemView> units = expandUnitsForOrders(hotelId, orders);

        List<SplitShareSummaryView> shareViews = shares.stream().map(s -> new SplitShareSummaryView(
                s.id(),
                s.shareIndex() == null ? 1 : s.shareIndex(),
                s.totalShares() == null ? totalShares : s.totalShares(),
                s.splitMode() == null ? splitMode : s.splitMode(),
                s.method(),
                s.amountPaise(),
                s.loyaltyAppliedPaise(),
                s.status(),
                s.refundStatus(),
                s.expiresAt(),
                s.paymentUrl(),
                "UPI".equals(s.method()) ? s.paymentUrl() : null)).toList();

        return new SplitBillStateResponse(
                session == null ? null : session.id(),
                chairCode,
                splitEnabled,
                false,
                splitMode,
                modeLocked,
                totalShares,
                paidSharesCount,
                grandTotalPaise,
                paidPaise,
                writeOffPaise,
                remainingDuePaise,
                0L,
                0L,
                0L,
                0L,
                overpaidCreditPaise,
                heldItemCount,
                null,
                orders.stream().map(o -> new SplitRoundOrderSummary(
                        o.id(), o.orderNumber(), o.kitchenStatus(), o.paymentStatus(),
                        toPaise(o.grandTotal()), o.paidPaise(), o.writeOffPaise())).toList(),
                units,
                shareViews);
    }

    private SplitSessionRow loadSplitSessionForHistoricalOrder(
            String hotelId, String chairId, String orderId, Instant vacatedAt, Instant createdAt) {
        List<SplitSessionRow> linked = jdbc.query("""
                SELECT s.id, s.hotel_id, s.chair_id, s.chair_session_locked_at, s.split_mode, s.mode_locked,
                       s.total_shares, s.split_join_token_hash, s.status, s.overpaid_credit_paise
                  FROM chair_split_session s
                 WHERE s.hotel_id = ? AND s.chair_id = ?
                   AND EXISTS (
                       SELECT 1
                         FROM customer_payment_group g
                         JOIN customer_payment_group_order go
                           ON go.hotel_id = g.hotel_id AND go.payment_group_id = g.id
                        WHERE g.hotel_id = s.hotel_id
                          AND g.split_session_id = s.id
                          AND go.order_id = ?
                   )
                 ORDER BY s.updated_at DESC, s.created_at DESC
                 LIMIT 1
                """, (rs, row) -> new SplitSessionRow(
                rs.getString("id"),
                rs.getString("hotel_id"),
                rs.getString("chair_id"),
                rs.getTimestamp("chair_session_locked_at") == null ? null : rs.getTimestamp("chair_session_locked_at").toInstant(),
                rs.getString("split_mode"),
                rs.getBoolean("mode_locked"),
                rs.getInt("total_shares"),
                rs.getString("split_join_token_hash"),
                rs.getString("status"),
                rs.getLong("overpaid_credit_paise")), hotelId, chairId, orderId);
        if (!linked.isEmpty()) {
            return linked.getFirst();
        }
        List<SplitSessionRow> window = jdbc.query("""
                SELECT s.id, s.hotel_id, s.chair_id, s.chair_session_locked_at, s.split_mode, s.mode_locked,
                       s.total_shares, s.split_join_token_hash, s.status, s.overpaid_credit_paise
                  FROM chair_split_session s
                 WHERE s.hotel_id = ? AND s.chair_id = ?
                   AND s.created_at <= ?
                   AND s.updated_at >= ?
                 ORDER BY s.updated_at DESC, s.created_at DESC
                 LIMIT 1
                """, (rs, row) -> new SplitSessionRow(
                rs.getString("id"),
                rs.getString("hotel_id"),
                rs.getString("chair_id"),
                rs.getTimestamp("chair_session_locked_at") == null ? null : rs.getTimestamp("chair_session_locked_at").toInstant(),
                rs.getString("split_mode"),
                rs.getBoolean("mode_locked"),
                rs.getInt("total_shares"),
                rs.getString("split_join_token_hash"),
                rs.getString("status"),
                rs.getLong("overpaid_credit_paise")),
                hotelId, chairId, Timestamp.from(vacatedAt.plusSeconds(5)), Timestamp.from(createdAt));
        return window.isEmpty() ? null : window.getFirst();
    }

    private List<ActiveOrderRow> loadHistoricalOrdersForSplitSession(
            String hotelId, String chairId, String orderId, String splitSessionId, Instant vacatedAt) {
        return jdbc.query("""
                SELECT o.id, o.order_number, o.status, o.kitchen_status, o.payment_status,
                       o.grand_total, o.write_off_amount,
                       COALESCE((
                           SELECT SUM(p.amount) FROM payment p
                            WHERE p.hotel_id = o.hotel_id AND p.order_id = o.id AND p.refund_status = 'NONE'
                       ), 0) AS paid_amount
                  FROM pos_order o
                 WHERE o.hotel_id = ? AND o.chair_id = ?
                   AND o.status <> 'CANCELLED'
                   AND (
                     o.id = ?
                     OR o.vacated_at = ?
                     OR (? IS NOT NULL AND EXISTS (
                         SELECT 1
                           FROM customer_payment_group_order go
                           JOIN customer_payment_group g
                             ON g.hotel_id = go.hotel_id AND g.id = go.payment_group_id
                          WHERE go.hotel_id = o.hotel_id
                            AND go.order_id = o.id
                            AND g.split_session_id = ?
                     ))
                   )
                 ORDER BY o.created_at ASC, o.id ASC
                """, (rs, row) -> new ActiveOrderRow(
                rs.getString("id"),
                rs.getString("order_number"),
                rs.getString("status"),
                rs.getString("kitchen_status"),
                rs.getString("payment_status"),
                rs.getBigDecimal("grand_total"),
                toPaise(rs.getBigDecimal("paid_amount")),
                toPaise(rs.getBigDecimal("write_off_amount"))),
                hotelId, chairId, orderId, Timestamp.from(vacatedAt), splitSessionId, splitSessionId);
    }

    private SplitBillStateResponse buildSplitStateResponse(ChairAccessContext ctx) {
        String hotelId = ctx.hotel().getId();
        expirePendingSharesForChair(hotelId, ctx.chairId());
        List<ActiveOrderRow> orders = loadActiveChairOrders(hotelId, ctx.chairId(), false);
        long grandTotalPaise = sumGrandTotalPaise(orders);
        long paidPaise = sumPaidPaise(orders);
        long writeOffPaise = sumWriteOffPaise(orders);
        long remainingDuePaise = Math.max(0L, grandTotalPaise - paidPaise - writeOffPaise);
        int heldItemCount = countHeldItems(hotelId, orders);

        SplitSessionRow session = loadActiveSplitSession(hotelId, ctx.chairId(), false);
        boolean splitFlagEnabled = isSplitBillEnabled(ctx.hotel());
        boolean splitEnabled = splitFlagEnabled || (session != null && "PARTIALLY_PAID".equals(session.status()));

        String splitMode = session == null ? "FULL" : session.splitMode();
        boolean modeLocked = session != null && session.modeLocked();
        int totalShares = session == null ? 2 : Math.max(1, session.totalShares());
        long overpaidCreditPaise = session == null ? 0L : session.overpaidCreditPaise();
        if (paidPaise > grandTotalPaise) {
            overpaidCreditPaise = Math.max(overpaidCreditPaise, paidPaise - grandTotalPaise);
        }

        List<GroupShareRow> shares = session == null ? List.of() : loadSharesForSession(hotelId, session.id());
        int paidSharesCount = (int) shares.stream()
                .filter(s -> "CAPTURED".equals(s.status()) || "CASH_CONFIRMED".equals(s.status()))
                .count();
        long pendingOnlinePaise = shares.stream()
                .filter(s -> ("PENDING".equals(s.status()) || "PAYMENT_FAILED".equals(s.status()))
                        && s.expiresAt() != null && s.expiresAt().isAfter(Instant.now()))
                .mapToLong(GroupShareRow::amountPaise)
                .sum();
        long pendingCashPaise = shares.stream()
                .filter(s -> "AWAITING_CASH".equals(s.status())
                        && s.expiresAt() != null && s.expiresAt().isAfter(Instant.now()))
                .mapToLong(GroupShareRow::amountPaise)
                .sum();
        long availableToReservePaise = Math.max(0L, remainingDuePaise - pendingOnlinePaise - pendingCashPaise);

        int activePendingCount = (int) shares.stream()
                .filter(s -> List.of("PENDING", "PAYMENT_FAILED", "AWAITING_CASH").contains(s.status())
                        && s.expiresAt() != null && s.expiresAt().isAfter(Instant.now()))
                .count();
        int remSlots = Math.max(1, totalShares - paidSharesCount - activePendingCount);
        long suggestedEqualSharePaise = availableToReservePaise == 0 ? 0L
                : (remSlots <= 1 ? availableToReservePaise : Math.max(1L, availableToReservePaise / remSlots));

        List<SplitUnitItemView> units = expandUnitsForOrders(hotelId, orders);

        String splitJoinToken = null;
        if (ctx.sessionLockedAt() != null && splitEnabled && !orders.isEmpty()) {
            splitJoinToken = tokens.issueChairSplitJoinToken(hotelId, ctx.chairId(), ctx.chairCode(), ctx.sessionLockedAt());
        }

        List<SplitShareSummaryView> shareViews = shares.stream().map(s -> new SplitShareSummaryView(
                s.id(),
                s.shareIndex() == null ? 1 : s.shareIndex(),
                s.totalShares() == null ? totalShares : s.totalShares(),
                s.splitMode() == null ? splitMode : s.splitMode(),
                s.method(),
                s.amountPaise(),
                s.loyaltyAppliedPaise(),
                s.status(),
                s.refundStatus(),
                s.expiresAt(),
                s.paymentUrl(),
                "UPI".equals(s.method()) ? s.paymentUrl() : null)).toList();

        String settledTrackingToken = (remainingDuePaise == 0 && !orders.isEmpty())
                ? tokens.issueTrackingToken(hotelId, orders.getFirst().id())
                : null;
        boolean issueOrderTokens = remainingDuePaise == 0 && !orders.isEmpty();

        return new SplitBillStateResponse(
                session == null ? null : session.id(),
                ctx.chairCode(),
                splitEnabled,
                ctx.payOnly(),
                splitMode,
                modeLocked,
                totalShares,
                paidSharesCount,
                grandTotalPaise,
                paidPaise,
                writeOffPaise,
                remainingDuePaise,
                availableToReservePaise,
                pendingOnlinePaise,
                pendingCashPaise,
                suggestedEqualSharePaise,
                overpaidCreditPaise,
                heldItemCount,
                splitJoinToken,
                orders.stream().map(o -> new SplitRoundOrderSummary(
                        o.id(), o.orderNumber(), o.kitchenStatus(), o.paymentStatus(),
                        toPaise(o.grandTotal()), o.paidPaise(), o.writeOffPaise(),
                        issueOrderTokens ? tokens.issueTrackingToken(hotelId, o.id()) : null)).toList(),
                units,
                shareViews,
                settledTrackingToken);
    }

    private List<SplitUnitItemView> expandUnitsForOrders(String hotelId, List<ActiveOrderRow> orders) {
        if (orders.isEmpty()) return List.of();
        Map<String, ClaimLookupRow> claimByItemUnit = new HashMap<>();
        String orderPlaceholders = String.join(",", java.util.Collections.nCopies(orders.size(), "?"));
        List<Object> params = new ArrayList<>();
        params.add(hotelId);
        orders.forEach(o -> params.add(o.id()));

        jdbc.query("""
                SELECT c.order_item_id, c.unit_index, c.status, c.payment_group_id, g.expires_at
                  FROM chair_split_unit_claim c
                  JOIN customer_payment_group g
                    ON g.hotel_id = c.hotel_id AND g.id = c.payment_group_id
                 WHERE c.hotel_id = ? AND c.order_id IN (%s)
                   AND c.status IN ('CLAIMED', 'PAID')
                """.formatted(orderPlaceholders), (rs) -> {
            String key = rs.getString("order_item_id") + "#" + rs.getInt("unit_index");
            claimByItemUnit.put(key, new ClaimLookupRow(
                    rs.getString("status"),
                    rs.getString("payment_group_id"),
                    rs.getTimestamp("expires_at") == null ? null : rs.getTimestamp("expires_at").toInstant()));
        }, params.toArray());

        List<OrderItemTaxRow> itemRows = jdbc.query("""
                SELECT i.id, i.order_id, i.menu_item_id, i.name_snapshot, i.quantity,
                       i.line_total, i.discount_amount, i.tax_cgst, i.tax_sgst, i.tax_vat,
                       i.addons::text AS addons
                  FROM order_item i
                 WHERE i.hotel_id = ? AND i.order_id IN (%s)
                   AND i.kitchen_status <> 'CANCELLED'
                 ORDER BY i.created_at ASC, i.id ASC
                """.formatted(orderPlaceholders), (rs, rowNum) -> new OrderItemTaxRow(
                rs.getString("id"),
                rs.getString("order_id"),
                rs.getString("menu_item_id"),
                rs.getString("name_snapshot"),
                rs.getInt("quantity"),
                toPaise(rs.getBigDecimal("line_total")),
                toPaise(rs.getBigDecimal("discount_amount")),
                toPaise(rs.getBigDecimal("tax_cgst")),
                toPaise(rs.getBigDecimal("tax_sgst")),
                toPaise(rs.getBigDecimal("tax_vat")),
                readAddonsList(rs.getString("addons"))), params.toArray());

        Map<String, ActiveOrderRow> ordersById = new HashMap<>();
        orders.forEach(o -> ordersById.put(o.id(), o));

        Map<String, List<OrderItemTaxRow>> rowsByOrder = new LinkedHashMap<>();
        for (OrderItemTaxRow row : itemRows) {
            rowsByOrder.computeIfAbsent(row.orderId(), k -> new ArrayList<>()).add(row);
        }

        List<SplitUnitItemView> units = new ArrayList<>();
        for (Map.Entry<String, List<OrderItemTaxRow>> entry : rowsByOrder.entrySet()) {
            String oid = entry.getKey();
            List<OrderItemTaxRow> rowsForOrder = entry.getValue();
            List<SplitUnitItemView> orderUnits = new ArrayList<>();
            long sumUnitTotals = 0L;
            for (OrderItemTaxRow row : rowsForOrder) {
                int qty = Math.max(1, row.quantity());
                long[] unitTotals = splitIntegerPaise(row.lineTotalPaise(), qty);
                long[] unitDiscounts = splitIntegerPaise(row.discountPaise(), qty);
                long[] unitCgst = splitIntegerPaise(row.cgstPaise(), qty);
                long[] unitSgst = splitIntegerPaise(row.sgstPaise(), qty);
                long[] unitVat = splitIntegerPaise(row.vatPaise(), qty);

                for (int u = 1; u <= qty; u++) {
                    int idx = u - 1;
                    long taxSum = unitCgst[idx] + unitSgst[idx] + unitVat[idx];
                    long preTax = Math.max(0L, unitTotals[idx] - taxSum);
                    ClaimLookupRow claim = claimByItemUnit.get(row.id() + "#" + u);
                    String claimStatus = claim == null ? "AVAILABLE"
                            : ("PAID".equals(claim.status()) ? "PAID" : "CLAIMED");
                    sumUnitTotals += unitTotals[idx];
                    ActiveOrderRow parentOrder = ordersById.get(row.orderId());
                    String orderNo = parentOrder == null ? row.orderId() : parentOrder.orderNumber();
                    orderUnits.add(new SplitUnitItemView(
                            row.orderId(),
                            orderNo,
                            row.id(),
                            row.menuItemId(),
                            row.name(),
                            u,
                            qty,
                            row.addons(),
                            unitTotals[idx],
                            preTax,
                            unitDiscounts[idx],
                            unitCgst[idx],
                            unitSgst[idx],
                            unitVat[idx],
                            claimStatus,
                            claim == null ? null : claim.groupId(),
                            claim == null ? null : claim.expiresAt()));
                }
            }
            ActiveOrderRow orderRow = ordersById.get(oid);
            if (orderRow != null && !orderUnits.isEmpty()) {
                long orderGrandTotalPaise = toPaise(orderRow.grandTotal());
                long delta = orderGrandTotalPaise - sumUnitTotals;
                if (delta != 0L) {
                    orderUnits = distributeOrderDeltaAcrossUnits(orderUnits, delta, sumUnitTotals);
                }
            }
            units.addAll(orderUnits);
        }
        return units;
    }

    /**
     * Pro-rates any order-level coupon discount or rounding delta across every dish unit
     * so unit sums always reconcile to the exact order grand total (Scenario 1.11).
     */
    private static List<SplitUnitItemView> distributeOrderDeltaAcrossUnits(
            List<SplitUnitItemView> orderUnits, long deltaPaise, long baseSumPaise) {
        if (orderUnits.isEmpty() || deltaPaise == 0L) return orderUnits;
        int n = orderUnits.size();
        long[] adjustments = new long[n];
        long distributed = 0L;
        for (int i = 0; i < n; i++) {
            long unitTotal = orderUnits.get(i).unitTotalPaise();
            long share = baseSumPaise > 0
                    ? Math.round((double) deltaPaise * unitTotal / (double) baseSumPaise)
                    : (i == n - 1 ? deltaPaise : 0L);
            if (i == n - 1) {
                share = deltaPaise - distributed;
            }
            adjustments[i] = share;
            distributed += share;
        }
        List<SplitUnitItemView> adjusted = new ArrayList<>(n);
        for (int i = 0; i < n; i++) {
            SplitUnitItemView orig = orderUnits.get(i);
            long adj = adjustments[i];
            long nextTotal = Math.max(0L, orig.unitTotalPaise() + adj);
            long extraDiscount = adj < 0 ? (-adj) : 0L;
            adjusted.add(new SplitUnitItemView(
                    orig.orderId(), orig.orderNumber(), orig.orderItemId(), orig.menuItemId(),
                    orig.name(), orig.unitIndex(), orig.totalQuantity(), orig.addons(),
                    nextTotal, orig.unitPreTaxPaise(), orig.unitDiscountPaise() + extraDiscount,
                    orig.unitCgstPaise(), orig.unitSgstPaise(), orig.unitVatPaise(),
                    orig.claimStatus(), orig.claimedByIntentId(), orig.claimExpiresAt()));
        }
        return adjusted;
    }

    private List<UnitClaimCandidate> resolveAndVerifyUnitCandidates(
            String hotelId, List<ActiveOrderRow> orders, List<UnitSelectionInput> selections) {
        List<SplitUnitItemView> allUnits = expandUnitsForOrders(hotelId, orders);
        Map<String, SplitUnitItemView> byKey = new HashMap<>();
        allUnits.forEach(u -> byKey.put(u.orderItemId() + "#" + u.unitIndex(), u));

        java.util.Set<String> seen = new java.util.HashSet<>();
        List<UnitClaimCandidate> resolved = new ArrayList<>(selections.size());
        for (UnitSelectionInput sel : selections) {
            if (sel == null || sel.orderItemId() == null || sel.unitIndex() < 1) {
                throw bad("Invalid dish unit selection");
            }
            String key = sel.orderItemId().trim() + "#" + sel.unitIndex();
            if (!seen.add(key)) {
                throw bad("Duplicate dish unit selected: " + key);
            }
            SplitUnitItemView unit = byKey.get(key);
            if (unit == null) {
                throw bad("Selected dish unit is missing or cancelled: " + key);
            }
            if (!"AVAILABLE".equals(unit.claimStatus())) {
                throw conflict(unit.name() + " (#" + unit.unitIndex() + ") is already claimed or paid");
            }
            resolved.add(new UnitClaimCandidate(
                    unit.orderId(), unit.orderItemId(), unit.unitIndex(),
                    unit.unitTotalPaise(), unit.unitPreTaxPaise(), unit.unitDiscountPaise(),
                    unit.unitCgstPaise(), unit.unitSgstPaise(), unit.unitVatPaise()));
        }
        return resolved;
    }

    private static long[] splitIntegerPaise(long totalPaise, int parts) {
        long[] result = new long[parts];
        if (parts <= 0) return result;
        long base = totalPaise / parts;
        long rem = totalPaise % parts;
        for (int i = 0; i < parts; i++) {
            result[i] = base + (i == parts - 1 ? rem : 0L);
        }
        return result;
    }

    private List<OrderAllocation> allocateAcrossOrders(List<ActiveOrderRow> orders, long netPayablePaise) {
        List<OrderAllocation> allocations = new ArrayList<>();
        long left = netPayablePaise;
        for (ActiveOrderRow order : orders) {
            if (left <= 0) break;
            long orderDue = Math.max(0L, toPaise(order.grandTotal()) - order.paidPaise() - order.writeOffPaise());
            if (orderDue <= 0) continue;
            long take = Math.min(orderDue, left);
            allocations.add(new OrderAllocation(order.id(), take));
            left -= take;
        }
        if (allocations.isEmpty() && netPayablePaise == 0 && !orders.isEmpty()) {
            allocations.add(new OrderAllocation(orders.getFirst().id(), 0L));
        }
        if (left > 0) {
            throw conflict("Share amount exceeds unpaid order balances on this chair");
        }
        return allocations;
    }

    private SplitSessionRow ensureSplitSessionForShare(ChairAccessContext ctx, String requestedMode,
            Integer requestedShares, List<ActiveOrderRow> orders) {
        String hotelId = ctx.hotel().getId();
        SplitSessionRow existing = loadActiveSplitSession(hotelId, ctx.chairId(), true);
        boolean partialActive = existing != null && "PARTIALLY_PAID".equals(existing.status());
        if (!isSplitBillEnabled(ctx.hotel()) && !partialActive) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Split bill is disabled for this hotel");
        }
        Instant lockedAt = ensureChairSessionLockTimestamp(hotelId, ctx.chairId(), ctx.sessionLockedAt());
        String splitToken = tokens.issueChairSplitJoinToken(hotelId, ctx.chairId(), ctx.chairCode(), lockedAt);
        String splitTokenHash = sha256(splitToken);

        int targetShares = requestedShares == null
                ? (existing == null ? 2 : existing.totalShares())
                : requestedShares;
        if (targetShares < 1 || targetShares > MAX_SPLIT_SHARES) {
            throw bad("totalShares must be between 1 and " + MAX_SPLIT_SHARES);
        }

        if (existing == null) {
            String newId = "css_" + UUID.randomUUID().toString().replace("-", "");
            jdbc.update("""
                    INSERT INTO chair_split_session
                        (id, hotel_id, chair_id, chair_session_locked_at, split_mode, mode_locked,
                         total_shares, split_join_token_hash, status)
                    VALUES (?, ?, ?, ?, ?, FALSE, ?, ?, 'OPEN')
                    """, newId, hotelId, ctx.chairId(), Timestamp.from(lockedAt),
                    requestedMode, targetShares, splitTokenHash);
            return loadActiveSplitSession(hotelId, ctx.chairId(), true);
        }
        if (!existing.modeLocked() && requestedShares != null && requestedShares != existing.totalShares()) {
            jdbc.update("""
                    UPDATE chair_split_session
                       SET total_shares = ?, updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ?
                    """, targetShares, hotelId, existing.id());
            return loadActiveSplitSession(hotelId, ctx.chairId(), true);
        }
        return existing;
    }

    private void reconcileSessionStatusAfterSettlement(String hotelId, String splitSessionId, String chairId) {
        List<ActiveOrderRow> orders = chairId == null ? List.of() : loadActiveChairOrders(hotelId, chairId, true);
        long remDue = sumRemainingDuePaise(orders);
        String nextStatus = remDue <= 0 ? "SETTLED" : "PARTIALLY_PAID";
        jdbc.update("""
                UPDATE chair_split_session
                   SET mode_locked = TRUE,
                       status = ?,
                       updated_at = clock_timestamp()
                 WHERE hotel_id = ? AND id = ?
                """, nextStatus, hotelId, splitSessionId);
        if (remDue <= 0 && chairId != null) {
            jdbc.update("""
                    UPDATE customer_service_request
                       SET status = 'ATTENDED',
                           attended_at = clock_timestamp()
                     WHERE hotel_id = ? AND chair_id = ?
                       AND id LIKE 'cs\\_%' ESCAPE '\\'
                       AND request_type = 'BILL_SETTLEMENT'
                       AND status = 'OPEN'
                    """, hotelId, chairId);
        }
    }

    private void expirePendingSharesForChair(String hotelId, String chairId) {
        List<String> expiredIds = jdbc.queryForList("""
                SELECT id FROM customer_payment_group
                 WHERE hotel_id = ? AND chair_id = ?
                   AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                   AND expires_at <= now()
                """, String.class, hotelId, chairId);
        if (expiredIds.isEmpty()) return;
        for (String groupId : expiredIds) {
            jdbc.update("""
                    UPDATE customer_payment_group
                       SET status = 'EXPIRED', updated_at = clock_timestamp()
                     WHERE hotel_id = ? AND id = ? AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                    """, hotelId, groupId);
            releaseUnitClaimsForGroup(hotelId, groupId);
            clearOrderReservationForGroup(hotelId, groupId);
            closeSplitCashServiceRequest(hotelId, groupId, null);
        }
    }

    private void createSplitCashServiceRequest(String hotelId, String chairId, String groupId,
            int shareIndex, int totalShares, long netPayablePaise, List<ActiveOrderRow> orders) {
        if (chairId == null) return;
        String amountRupees = BigDecimal.valueOf(netPayablePaise, 2).toPlainString();
        String orderNumbersText = orders == null || orders.isEmpty()
                ? ""
                : orders.stream()
                        .map(o -> "#" + o.orderNumber())
                        .collect(java.util.stream.Collectors.joining(", "));
        String forOrders = orderNumbersText.isEmpty() ? "" : (" for " + orderNumbersText);
        String callMessage = "CASH Settlement Requested (Split Share " + shareIndex + "/" + totalShares
                + " · ₹" + amountRupees + ")" + forOrders + " — Pay via Waiter & Collect Cash at chair";
        if (callMessage.length() > 500) {
            callMessage = callMessage.substring(0, 500);
        }
        jdbc.update("""
                INSERT INTO customer_service_request
                    (id, hotel_id, table_id, chair_id, request_type, message, status, created_at)
                VALUES (?, ?, NULL, ?, 'BILL_SETTLEMENT', ?, 'OPEN', clock_timestamp())
                ON CONFLICT DO NOTHING
                """, splitCashCallId(groupId), hotelId, chairId, callMessage);
    }

    private void closeSplitCashServiceRequest(String hotelId, String groupId, String staffUserId) {
        jdbc.update("""
                UPDATE customer_service_request
                   SET status = 'ATTENDED',
                       attended_at = clock_timestamp(),
                       attended_by = COALESCE(attended_by, ?)
                 WHERE hotel_id = ? AND id = ? AND status = 'OPEN'
                """, staffUserId, hotelId, splitCashCallId(groupId));
    }

    private static String splitCashCallId(String groupId) {
        return "cs_" + sha256("csr:" + groupId).substring(0, 32);
    }

    private void releaseUnitClaimsForGroup(String hotelId, String groupId) {
        jdbc.update("""
                UPDATE chair_split_unit_claim
                   SET status = 'RELEASED'
                 WHERE hotel_id = ? AND payment_group_id = ? AND status = 'CLAIMED'
                """, hotelId, groupId);
    }

    private void clearOrderReservationForGroup(String hotelId, String groupId) {
        jdbc.update("""
                UPDATE pos_order
                   SET active_customer_payment_id = NULL, active_customer_payment_expires_at = NULL
                 WHERE hotel_id = ? AND active_customer_payment_id = ?
                """, hotelId, groupId);
    }

    private ChairAccessContext resolveChairAccess(String chairCode, String qrSecret,
            String chairSessionToken, String splitJoinToken, boolean requireActiveOrOpen) {
        boolean hasSplitToken = splitJoinToken != null && !splitJoinToken.isBlank();
        PublicChairTokenService.ResolvedChair chair = (qrSecret == null || qrSecret.isBlank()) && hasSplitToken
                ? chairTokens.resolveActiveChairByCode(chairCode)
                : chairTokens.resolveChair(chairCode, qrSecret);
        requireCustomerModule(chair.hotelId());
        Hotel hotel = activeHotel(chair.hotelId());
        rls.bindHotel(hotel.getId());
        ChairLockRow lock = lockChair(hotel.getId(), chair.chairId());

        boolean hasValidSessionToken = chairSessionToken != null && !chairSessionToken.isBlank()
                && lock.activeSessionTokenHash() != null
                && matchesHash(chairSessionToken.trim(), lock.activeSessionTokenHash());
        if (hasValidSessionToken) {
            return new ChairAccessContext(hotel, chair.chairId(), chair.chairCode(), lock.sessionLockedAt(), false);
        }
        if (hasSplitToken) {
            if (lock.activeSessionTokenHash() != null && lock.sessionLockedAt() != null
                    && tokens.isValidChairSplitJoinToken(
                            splitJoinToken.trim(), hotel.getId(), chair.chairId(), lock.sessionLockedAt())) {
                return new ChairAccessContext(hotel, chair.chairId(), chair.chairCode(), lock.sessionLockedAt(), true);
            }
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "This split bill pass has expired because the chair was vacated");
        }
        if (lock.activeSessionTokenHash() == null) {
            return new ChairAccessContext(hotel, chair.chairId(), chair.chairCode(), lock.sessionLockedAt(), false);
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT, "Chair is occupied, please move to another chair");
    }

    private Instant ensureChairSessionLockTimestamp(String hotelId, String chairId, Instant existingLockedAt) {
        if (existingLockedAt != null) return existingLockedAt;
        Instant now = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        jdbc.update("""
                UPDATE dining_chair
                   SET session_locked_at = COALESCE(session_locked_at, ?),
                       updated_at = NOW()
                 WHERE hotel_id = ? AND id = ?
                """, Timestamp.from(now), hotelId, chairId);
        return now;
    }

    private ChairLockRow lockChair(String hotelId, String chairId) {
        List<ChairLockRow> rows = jdbc.query("""
                SELECT id, chair_code, active_session_token_hash, session_locked_at
                  FROM dining_chair
                 WHERE hotel_id = ? AND id = ?
                 FOR UPDATE
                """, (rs, row) -> new ChairLockRow(
                rs.getString("id"),
                rs.getString("chair_code"),
                rs.getString("active_session_token_hash"),
                rs.getTimestamp("session_locked_at") == null ? null : rs.getTimestamp("session_locked_at").toInstant()),
                hotelId, chairId);
        return rows.stream().findFirst().orElseThrow(() -> notFound("Chair not found"));
    }

    private List<ActiveOrderRow> loadActiveChairOrders(String hotelId, String chairId, boolean forUpdate) {
        return jdbc.query("""
                SELECT o.id, o.order_number, o.status, o.kitchen_status, o.payment_status,
                       o.grand_total, o.write_off_amount,
                       COALESCE((
                           SELECT SUM(p.amount) FROM payment p
                            WHERE p.hotel_id = o.hotel_id AND p.order_id = o.id AND p.refund_status = 'NONE'
                       ), 0) AS paid_amount
                  FROM pos_order o
                 WHERE o.hotel_id = ? AND o.chair_id = ?
                   AND o.status <> 'CANCELLED'
                   AND o.vacated_at IS NULL
                   AND o.order_source IN ('QR_CUSTOMER', 'WAITER', 'POS')
                 ORDER BY o.created_at ASC, o.id ASC
                """ + (forUpdate ? " FOR UPDATE" : ""), (rs, row) -> new ActiveOrderRow(
                rs.getString("id"),
                rs.getString("order_number"),
                rs.getString("status"),
                rs.getString("kitchen_status"),
                rs.getString("payment_status"),
                rs.getBigDecimal("grand_total"),
                toPaise(rs.getBigDecimal("paid_amount")),
                toPaise(rs.getBigDecimal("write_off_amount"))), hotelId, chairId);
    }

    private SplitSessionRow loadActiveSplitSession(String hotelId, String chairId, boolean forUpdate) {
        List<SplitSessionRow> rows = jdbc.query("""
                SELECT s.id, s.hotel_id, s.chair_id, s.chair_session_locked_at, s.split_mode, s.mode_locked,
                       s.total_shares, s.split_join_token_hash, s.status, s.overpaid_credit_paise
                  FROM chair_split_session s
                 WHERE s.hotel_id = ? AND s.chair_id = ?
                   AND (
                     s.status IN ('OPEN', 'PARTIALLY_PAID')
                     OR (
                       s.status = 'SETTLED'
                       AND s.split_join_token_hash IS NOT NULL
                       AND EXISTS (
                         SELECT 1 FROM pos_order o
                          WHERE o.hotel_id = s.hotel_id
                            AND o.chair_id = s.chair_id
                            AND o.vacated_at IS NULL
                            AND o.status <> 'CANCELLED'
                       )
                     )
                   )
                 ORDER BY s.updated_at DESC, s.created_at DESC
                 LIMIT 1
                """ + (forUpdate ? " FOR UPDATE" : ""), (rs, row) -> new SplitSessionRow(
                rs.getString("id"),
                rs.getString("hotel_id"),
                rs.getString("chair_id"),
                rs.getTimestamp("chair_session_locked_at") == null ? null : rs.getTimestamp("chair_session_locked_at").toInstant(),
                rs.getString("split_mode"),
                rs.getBoolean("mode_locked"),
                rs.getInt("total_shares"),
                rs.getString("split_join_token_hash"),
                rs.getString("status"),
                rs.getLong("overpaid_credit_paise")), hotelId, chairId);
        return rows.stream().findFirst().orElse(null);
    }

    private GroupShareRow findShareByIdempotency(String hotelId, String digest, boolean forUpdate) {
        return queryOneGroupShare("""
                SELECT id, hotel_id, chair_id, split_session_id, split_mode, share_index, total_shares,
                       amount_paise, loyalty_applied_paise, currency_code, payment_method, status,
                       refund_status, provider_transaction_id, provider_payment_id, payment_url, expires_at
                  FROM customer_payment_group
                 WHERE hotel_id = ? AND idempotency_digest = ?
                """ + (forUpdate ? " FOR UPDATE" : ""), hotelId, digest);
    }

    private GroupShareRow findShareById(String hotelId, String groupId) {
        return queryOneGroupShare("""
                SELECT id, hotel_id, chair_id, split_session_id, split_mode, share_index, total_shares,
                       amount_paise, loyalty_applied_paise, currency_code, payment_method, status,
                       refund_status, provider_transaction_id, provider_payment_id, payment_url, expires_at
                  FROM customer_payment_group
                 WHERE hotel_id = ? AND id = ?
                """, hotelId, groupId);
    }

    private GroupShareRow findShareByIdForUpdate(String hotelId, String groupId) {
        return queryOneGroupShare("""
                SELECT id, hotel_id, chair_id, split_session_id, split_mode, share_index, total_shares,
                       amount_paise, loyalty_applied_paise, currency_code, payment_method, status,
                       refund_status, provider_transaction_id, provider_payment_id, payment_url, expires_at
                  FROM customer_payment_group
                 WHERE hotel_id = ? AND id = ?
                 FOR UPDATE
                """, hotelId, groupId);
    }

    private GroupShareRow queryOneGroupShare(String sql, String p1, String p2) {
        List<GroupShareRow> rows = jdbc.query(sql, (rs, row) -> new GroupShareRow(
                rs.getString("id"),
                rs.getString("hotel_id"),
                rs.getString("chair_id"),
                rs.getString("split_session_id"),
                rs.getString("split_mode"),
                (Integer) rs.getObject("share_index"),
                (Integer) rs.getObject("total_shares"),
                rs.getLong("amount_paise"),
                rs.getLong("loyalty_applied_paise"),
                rs.getString("currency_code"),
                rs.getString("payment_method"),
                rs.getString("status"),
                rs.getString("refund_status"),
                rs.getString("provider_transaction_id"),
                rs.getString("provider_payment_id"),
                rs.getString("payment_url"),
                rs.getTimestamp("expires_at") == null ? null : rs.getTimestamp("expires_at").toInstant()), p1, p2);
        return rows.stream().findFirst().orElse(null);
    }

    private List<GroupShareRow> loadSharesForSession(String hotelId, String sessionId) {
        return jdbc.query("""
                SELECT id, hotel_id, chair_id, split_session_id, split_mode, share_index, total_shares,
                       amount_paise, loyalty_applied_paise, currency_code, payment_method, status,
                       refund_status, provider_transaction_id, provider_payment_id, payment_url, expires_at
                  FROM customer_payment_group
                 WHERE hotel_id = ? AND split_session_id = ?
                 ORDER BY COALESCE(share_index, 0) ASC, created_at ASC
                """, (rs, row) -> new GroupShareRow(
                rs.getString("id"),
                rs.getString("hotel_id"),
                rs.getString("chair_id"),
                rs.getString("split_session_id"),
                rs.getString("split_mode"),
                (Integer) rs.getObject("share_index"),
                (Integer) rs.getObject("total_shares"),
                rs.getLong("amount_paise"),
                rs.getLong("loyalty_applied_paise"),
                rs.getString("currency_code"),
                rs.getString("payment_method"),
                rs.getString("status"),
                rs.getString("refund_status"),
                rs.getString("provider_transaction_id"),
                rs.getString("provider_payment_id"),
                rs.getString("payment_url"),
                rs.getTimestamp("expires_at") == null ? null : rs.getTimestamp("expires_at").toInstant()),
                hotelId, sessionId);
    }

    private List<AllocationRow> loadAllocationsForGroup(String hotelId, String groupId) {
        return jdbc.query("""
                SELECT order_id, amount_paise, payment_reference_no
                  FROM customer_payment_group_order
                 WHERE hotel_id = ? AND payment_group_id = ?
                 ORDER BY order_id ASC
                """, (rs, row) -> new AllocationRow(
                rs.getString("order_id"),
                rs.getLong("amount_paise"),
                rs.getString("payment_reference_no")), hotelId, groupId);
    }

    private SplitSharePaymentResponse toShareResponse(String hotelId, GroupShareRow row) {
        List<String> orderIds = jdbc.queryForList("""
                SELECT order_id FROM customer_payment_group_order
                 WHERE hotel_id = ? AND payment_group_id = ? ORDER BY order_id
                """, String.class, hotelId, row.id());
        return new SplitSharePaymentResponse(
                row.id(),
                row.splitSessionId(),
                orderIds,
                row.splitMode(),
                row.shareIndex() == null ? 1 : row.shareIndex(),
                row.totalShares() == null ? 1 : row.totalShares(),
                row.amountPaise(),
                row.loyaltyAppliedPaise(),
                row.currency(),
                row.method(),
                row.status(),
                row.paymentUrl(),
                "UPI".equals(row.method()) ? row.paymentUrl() : null,
                row.providerTransactionId(),
                row.expiresAt());
    }

    private int countPaidShares(String hotelId, String sessionId) {
        Integer count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM customer_payment_group
                 WHERE hotel_id = ? AND split_session_id = ?
                   AND status IN ('CAPTURED', 'CASH_CONFIRMED')
                """, Integer.class, hotelId, sessionId);
        return count == null ? 0 : count;
    }

    private int countPendingShares(String hotelId, String sessionId) {
        Integer count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM customer_payment_group
                 WHERE hotel_id = ? AND split_session_id = ?
                   AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                   AND expires_at > now()
                """, Integer.class, hotelId, sessionId);
        return count == null ? 0 : count;
    }

    private int countNonExpiredShares(String hotelId, String sessionId) {
        return countPaidShares(hotelId, sessionId) + countPendingShares(hotelId, sessionId);
    }

    private long sumPendingSharesPaise(String hotelId, String sessionId) {
        Long sum = jdbc.queryForObject("""
                SELECT COALESCE(SUM(amount_paise + loyalty_applied_paise), 0)
                  FROM customer_payment_group
                 WHERE hotel_id = ? AND split_session_id = ?
                   AND status IN ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH')
                   AND expires_at > now()
                """, Long.class, hotelId, sessionId);
        return sum == null ? 0L : sum;
    }

    private int countHeldItems(String hotelId, List<ActiveOrderRow> orders) {
        if (orders.isEmpty()) return 0;
        String placeholders = String.join(",", java.util.Collections.nCopies(orders.size(), "?"));
        List<Object> params = new ArrayList<>();
        params.add(hotelId);
        orders.forEach(o -> params.add(o.id()));
        Integer held = jdbc.queryForObject("""
                SELECT COUNT(*) FROM order_item
                 WHERE hotel_id = ? AND order_id IN (%s)
                   AND kitchen_status = 'HELD'
                """.formatted(placeholders), Integer.class, params.toArray());
        return held == null ? 0 : held;
    }

    private int countUnservedNonHeldItems(String hotelId, List<ActiveOrderRow> orders) {
        if (orders.isEmpty()) return 0;
        String placeholders = String.join(",", java.util.Collections.nCopies(orders.size(), "?"));
        List<Object> params = new ArrayList<>();
        params.add(hotelId);
        orders.forEach(o -> params.add(o.id()));
        Integer unserved = jdbc.queryForObject("""
                SELECT COUNT(*) FROM order_item
                 WHERE hotel_id = ? AND order_id IN (%s)
                   AND kitchen_status NOT IN ('SERVED', 'CANCELLED', 'HELD')
                """.formatted(placeholders), Integer.class, params.toArray());
        return unserved == null ? 0 : unserved;
    }

    private String resolveChairCode(String hotelId, String chairId) {
        List<String> codes = jdbc.queryForList(
                "SELECT chair_code FROM dining_chair WHERE hotel_id = ? AND id = ?",
                String.class, hotelId, chairId);
        return codes.isEmpty() ? null : codes.getFirst();
    }

    private void publishSplitUpdated(String hotelId, String chairCode, String primaryOrderId, String reason) {
        Map<String, Object> customerPayload = new LinkedHashMap<>();
        customerPayload.put("orderId", primaryOrderId);
        customerPayload.put("chairCode", chairCode);
        customerPayload.put("splitUpdated", true);
        customerPayload.put("reason", reason);
        customerPayload.put("updatedAt", Instant.now().toString());
        enqueueOutbox(hotelId, primaryOrderId, "CUSTOMER_ORDER_STATUS_CHANGED", customerPayload);

        Map<String, Object> posPayload = new LinkedHashMap<>();
        posPayload.put("orderId", primaryOrderId);
        posPayload.put("chairCode", chairCode);
        posPayload.put("splitUpdated", true);
        posPayload.put("reason", reason);
        posPayload.put("updatedAt", Instant.now().toString());
        enqueueOutbox(hotelId, primaryOrderId, "ORDER_UPDATED", posPayload);
    }

    private void enqueueOutbox(String hotelId, String aggregateId, String eventType, Map<String, ?> payload) {
        try {
            jdbc.update("""
                    INSERT INTO outbox_events
                      (event_id, hotel_id, aggregate_type, aggregate_id, event_type, payload,
                       state, attempts, next_attempt_at, created_at, updated_at)
                    VALUES (?, ?, 'Order', ?, ?, ?::jsonb, 'PENDING', 0,
                            clock_timestamp(), clock_timestamp(), clock_timestamp())
                    """, UUID.randomUUID(), hotelId, aggregateId, eventType, objectMapper.writeValueAsString(payload));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Split outbox event could not be serialized", ex);
        }
    }

    private List<String> readAddonsList(String raw) {
        if (raw == null || raw.isBlank() || "null".equals(raw)) return List.of();
        try {
            List<String> parsed = objectMapper.readValue(raw, new com.fasterxml.jackson.core.type.TypeReference<>() { });
            return parsed == null ? List.of() : parsed;
        } catch (JsonProcessingException ex) {
            return List.of();
        }
    }

    private static long sumGrandTotalPaise(List<ActiveOrderRow> orders) {
        long sum = 0L;
        for (ActiveOrderRow order : orders) sum += toPaise(order.grandTotal());
        return sum;
    }

    private static long sumPaidPaise(List<ActiveOrderRow> orders) {
        long sum = 0L;
        for (ActiveOrderRow order : orders) sum += order.paidPaise();
        return sum;
    }

    private static long sumWriteOffPaise(List<ActiveOrderRow> orders) {
        long sum = 0L;
        for (ActiveOrderRow order : orders) sum += order.writeOffPaise();
        return sum;
    }

    private static long sumRemainingDuePaise(List<ActiveOrderRow> orders) {
        long sum = 0L;
        for (ActiveOrderRow order : orders) {
            sum += Math.max(0L, toPaise(order.grandTotal()) - order.paidPaise() - order.writeOffPaise());
        }
        return sum;
    }

    private static boolean isSplitBillEnabled(Hotel hotel) {
        return !Boolean.FALSE.equals(hotel.getReceiptDetails().get("splitBillEnabled"));
    }

    private Hotel activeHotel(String hotelId) {
        return hotels.findByIdAndStatus(hotelId, "ACTIVE").orElseThrow(() -> notFound("Hotel not found"));
    }

    private void requireCustomerModule(String hotelId) {
        if (entitlements != null) {
            entitlements.requireModule(hotelId, HotelModule.CUSTOMER_QR);
        }
    }

    private static String normalizeSplitMode(String mode) {
        String normalized = mode.trim().toUpperCase(Locale.ROOT);
        if (!List.of("FULL", "EQUAL", "ITEM_UNIT", "CUSTOM").contains(normalized)) {
            throw bad("splitMode must be FULL, EQUAL, ITEM_UNIT, or CUSTOM");
        }
        return normalized;
    }

    private static String normalizeRequestedMethod(String method) {
        if (method == null || method.isBlank()) throw bad("Payment method is required");
        String normalized = method.trim().toUpperCase(Locale.ROOT);
        if (!List.of("CASH", "UPI", "CARD").contains(normalized)) {
            throw bad("Payment method must be CASH, UPI, or CARD");
        }
        return normalized;
    }

    private static String splitPaymentReference(String groupId, String orderId, String method) {
        String prefix = switch (method) {
            case "CASH" -> "CASH_SPL_";
            case "ZERO" -> "ZERO_SPL_";
            default -> "pay_split_";
        };
        return prefix + sha256(groupId + "\u0000" + orderId).substring(0, 40);
    }

    private static void validateIdempotencyKey(String key) {
        if (key == null || key.isBlank() || key.length() > 255 || key.chars().anyMatch(Character::isISOControl)) {
            throw bad("A valid Idempotency-Key header is required");
        }
    }

    private static long toPaise(BigDecimal amount) {
        if (amount == null) return 0L;
        return amount.movePointRight(2).longValueExact();
    }

    private static boolean matchesHash(String rawToken, String expectedHash) {
        String actual = sha256(rawToken);
        return MessageDigest.isEqual(
                actual.getBytes(StandardCharsets.US_ASCII),
                expectedHash.getBytes(StandardCharsets.US_ASCII));
    }

    private static String sha256(String value) {
        try {
            return java.util.HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is not available", ex);
        }
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    private static ResponseStatusException notFound(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }

    private record ChairLockRow(String id, String chairCode, String activeSessionTokenHash, Instant sessionLockedAt) { }
    private record ChairAccessContext(Hotel hotel, String chairId, String chairCode, Instant sessionLockedAt, boolean payOnly) { }
    private record ActiveOrderRow(String id, String orderNumber, String status, String kitchenStatus,
            String paymentStatus, BigDecimal grandTotal, long paidPaise, long writeOffPaise) { }
    private record SplitSessionRow(String id, String hotelId, String chairId, Instant chairSessionLockedAt,
            String splitMode, boolean modeLocked, int totalShares, String splitJoinTokenHash,
            String status, long overpaidCreditPaise) { }
    private record GroupShareRow(String id, String hotelId, String chairId, String splitSessionId, String splitMode,
            Integer shareIndex, Integer totalShares, long amountPaise, long loyaltyAppliedPaise,
            String currency, String method, String status, String refundStatus,
            String providerTransactionId, String providerPaymentId, String paymentUrl, Instant expiresAt) { }
    private record OrderItemTaxRow(String id, String orderId, String menuItemId, String name, int quantity,
            long lineTotalPaise, long discountPaise, long cgstPaise, long sgstPaise, long vatPaise,
            List<String> addons) { }
    private record ClaimLookupRow(String status, String groupId, Instant expiresAt) { }
    private record UnitClaimCandidate(String orderId, String orderItemId, int unitIndex,
            long unitTotalPaise, long unitPreTaxPaise, long unitDiscountPaise,
            long unitCgstPaise, long unitSgstPaise, long unitVatPaise) { }
    private record OrderAllocation(String orderId, long amountPaise) { }
    private record AllocationRow(String orderId, long amountPaise, String paymentReferenceNo) { }

    public record SplitConfigRequest(String splitMode, Integer totalShares) { }
    public record UnitSelectionInput(String orderItemId, int unitIndex) { }
    public record CreateSplitShareRequest(
            String splitMode,
            String method,
            Integer totalShares,
            Long customAmountPaise,
            Long loyaltyAppliedPaise,
            Boolean payAllRemaining,
            Boolean acknowledgeHeldItems,
            List<UnitSelectionInput> units) { }

    public record SplitAccessResponse(String chairCode, boolean splitAvailable, String splitJoinToken,
            long remainingDuePaise, long grandTotalPaise) { }

    public record SplitRoundOrderSummary(String orderId, String orderNumber, String kitchenStatus,
            String paymentStatus, long grandTotalPaise, long paidPaise, long writeOffPaise,
            String trackingToken) {
        public SplitRoundOrderSummary(String orderId, String orderNumber, String kitchenStatus,
                String paymentStatus, long grandTotalPaise, long paidPaise, long writeOffPaise) {
            this(orderId, orderNumber, kitchenStatus, paymentStatus,
                    grandTotalPaise, paidPaise, writeOffPaise, null);
        }
    }

    public record SplitUnitItemView(String orderId, String orderNumber, String orderItemId, String menuItemId,
            String name, int unitIndex, int totalQuantity, List<String> addons, long unitTotalPaise,
            long unitPreTaxPaise, long unitDiscountPaise, long unitCgstPaise, long unitSgstPaise,
            long unitVatPaise, String claimStatus, String claimedByIntentId, Instant claimExpiresAt) { }

    public record SplitShareSummaryView(String intentId, int shareIndex, int totalShares, String splitMode,
            String method, long amountPaise, long loyaltyAppliedPaise, String status, String refundStatus,
            Instant expiresAt, String paymentUrl, String upiUrl) { }

    public record SplitSharePaymentResponse(String intentId, String splitSessionId, List<String> orderIds,
            String splitMode, int shareIndex, int totalShares, long amountPaise, long loyaltyAppliedPaise,
            String currency, String method, String status, String paymentUrl, String upiUrl,
            String providerTransactionId, Instant expiresAt) { }

    public record SplitBillStateResponse(
            String splitSessionId,
            String chairCode,
            boolean splitEnabled,
            boolean payOnly,
            String splitMode,
            boolean modeLocked,
            int totalShares,
            int paidSharesCount,
            long grandTotalPaise,
            long paidPaise,
            long writeOffPaise,
            long remainingDuePaise,
            long availableToReservePaise,
            long pendingOnlinePaise,
            long pendingCashPaise,
            long suggestedEqualSharePaise,
            long overpaidCreditPaise,
            int heldItemCount,
            String splitJoinToken,
            List<SplitRoundOrderSummary> orders,
            List<SplitUnitItemView> units,
            List<SplitShareSummaryView> shares,
            String settledTrackingToken) {
        public SplitBillStateResponse(
                String splitSessionId,
                String chairCode,
                boolean splitEnabled,
                boolean payOnly,
                String splitMode,
                boolean modeLocked,
                int totalShares,
                int paidSharesCount,
                long grandTotalPaise,
                long paidPaise,
                long writeOffPaise,
                long remainingDuePaise,
                long availableToReservePaise,
                long pendingOnlinePaise,
                long pendingCashPaise,
                long suggestedEqualSharePaise,
                long overpaidCreditPaise,
                int heldItemCount,
                String splitJoinToken,
                List<SplitRoundOrderSummary> orders,
                List<SplitUnitItemView> units,
                List<SplitShareSummaryView> shares) {
            this(splitSessionId, chairCode, splitEnabled, payOnly, splitMode, modeLocked,
                    totalShares, paidSharesCount, grandTotalPaise, paidPaise, writeOffPaise,
                    remainingDuePaise, availableToReservePaise, pendingOnlinePaise, pendingCashPaise,
                    suggestedEqualSharePaise, overpaidCreditPaise, heldItemCount, splitJoinToken,
                    orders, units, shares, null);
        }
    }
}
