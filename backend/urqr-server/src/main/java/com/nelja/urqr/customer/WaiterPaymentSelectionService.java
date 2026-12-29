package com.nelja.urqr.customer;

import com.nelja.urqr.common.access.WaiterChairAssignmentGuard;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Syncs a waiter's active checkout selection (Cash / UPI / Card) to open guest QR orders
 * via Redis + Centrifugo outbox events so customers immediately see UPI QR, Card POS, or Cash details.
 */
@Service
public class WaiterPaymentSelectionService {

    private static final Logger LOG = LoggerFactory.getLogger(WaiterPaymentSelectionService.class);
    private static final String KEY_PREFIX = "urqr:waiter-payment-selection:v1:";
    private static final Duration SELECTION_TTL = Duration.ofMinutes(30);
    private static final int MAX_ORDERS = 20;

    private final JdbcTemplate jdbc;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final HotelRepository hotels;
    private final HotelRlsContext rls;
    private final PublicTableTokenService trackingTokens;
    private final WaiterChairAssignmentGuard waiterAssignments;

    @org.springframework.beans.factory.annotation.Autowired
    public WaiterPaymentSelectionService(
            JdbcTemplate jdbc,
            StringRedisTemplate redis,
            ObjectMapper objectMapper,
            HotelRepository hotels,
            HotelRlsContext rls,
            PublicTableTokenService trackingTokens,
            WaiterChairAssignmentGuard waiterAssignments) {
        this.jdbc = jdbc;
        this.redis = redis;
        this.objectMapper = objectMapper;
        this.hotels = hotels;
        this.rls = rls;
        this.trackingTokens = trackingTokens;
        this.waiterAssignments = waiterAssignments;
    }

    /** Compatibility constructor for service tests which exercise non-waiter callers. */
    public WaiterPaymentSelectionService(JdbcTemplate jdbc, StringRedisTemplate redis,
            ObjectMapper objectMapper, HotelRepository hotels, HotelRlsContext rls,
            PublicTableTokenService trackingTokens) {
        this(jdbc, redis, objectMapper, hotels, rls, trackingTokens,
                new WaiterChairAssignmentGuard(jdbc));
    }

    @Transactional
    public SelectionResponse select(String hotelId, String userId, String callerRole,
            List<String> rawOrderIds, String rawMethod) {
        rls.bindHotel(hotelId);
        List<String> orderIds = normalizeOrderIds(rawOrderIds);
        if (isWaiter(callerRole)) {
            for (String orderId : orderIds.stream().sorted().toList()) {
                waiterAssignments.assertOrderAssignedForUpdate(hotelId, userId, orderId);
            }
        }
        String method = normalizeMethod(rawMethod);
        List<SelectedOrderRow> rows = loadOrders(hotelId, orderIds);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No matching open orders found");
        }
        if ("CASH".equals(method)) {
            assertNoLiveOnlineSplitPayment(hotelId, orderIds);
        }

        if (method == null) {
            clearKeys(hotelId, orderIds);
            Instant now = Instant.now();
            for (SelectedOrderRow row : rows) {
                if (isCustomerSyncable(row)) {
                    publishSelectionEvent(hotelId, row, null, null, null, now);
                }
            }
            return new SelectionResponse(orderIds, null, null, 0L);
        }

        long totalDuePaise = 0;
        List<String> orderNumbers = new ArrayList<>();
        for (SelectedOrderRow row : rows) {
            if (!"CANCELLED".equals(row.status()) && !"PAID".equals(row.paymentStatus())) {
                if (!"SERVED".equalsIgnoreCase(row.kitchenStatus())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "Order must be SERVED before payment");
                }
                BigDecimal due = row.grandTotal().subtract(row.paidAmount());
                if (due.signum() > 0) {
                    totalDuePaise += due.movePointRight(2).longValueExact();
                    orderNumbers.add(row.orderNumber());
                }
            }
        }
        if (totalDuePaise <= 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Selected orders have no unpaid balance");
        }

        Hotel hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE")
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
        String upiUri = "UPI".equals(method) ? buildUpiUri(hotel, totalDuePaise, orderNumbers) : null;
        String staffName = resolveStaffDisplayName(hotelId, userId);
        Instant updatedAt = Instant.now();
        WaiterSelectionSnapshot snapshot = new WaiterSelectionSnapshot(
                method, upiUri, totalDuePaise, staffName, updatedAt.toString());

        for (SelectedOrderRow row : rows) {
            writeSnapshot(hotelId, row.orderId(), snapshot);
            if (isCustomerSyncable(row)) {
                publishSelectionEvent(hotelId, row, method, upiUri, totalDuePaise, updatedAt);
            }
        }

        return new SelectionResponse(orderIds, method, upiUri, totalDuePaise);
    }

    @Transactional(readOnly = true)
    public WaiterSelectionSnapshot findForPublicOrder(String orderId, String trackingToken) {
        if (orderId == null || orderId.isBlank() || trackingToken == null || trackingToken.isBlank()) {
            return null;
        }
        try {
            String hotelId = trackingTokens.verifyOrderTrackingToken(orderId, trackingToken);
            String json = redis.opsForValue().get(redisKey(hotelId, orderId));
            if (json == null || json.isBlank()) {
                return null;
            }
            return objectMapper.readValue(json, WaiterSelectionSnapshot.class);
        } catch (Exception ex) {
            LOG.debug("Ignoring lookup failure for waiter payment selection on order {}: {}", orderId, ex.getMessage());
            return null;
        }
    }

    private void writeSnapshot(String hotelId, String orderId, WaiterSelectionSnapshot snapshot) {
        try {
            String json = objectMapper.writeValueAsString(snapshot);
            redis.opsForValue().set(redisKey(hotelId, orderId), json, SELECTION_TTL);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Waiter payment selection could not be serialized", ex);
        }
    }

    private void clearKeys(String hotelId, List<String> orderIds) {
        for (String orderId : orderIds) {
            try {
                redis.delete(redisKey(hotelId, orderId));
            } catch (Exception ex) {
                LOG.debug("Failed deleting waiter selection key for {}: {}", orderId, ex.getMessage());
            }
        }
    }

    private void publishSelectionEvent(
            String hotelId,
            SelectedOrderRow row,
            String method,
            String upiUri,
            Long amountPaise,
            Instant updatedAt) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("orderId", row.orderId());
        payload.put("orderNumber", row.orderNumber());
        payload.put("status", row.kitchenStatus());
        payload.put("kitchenStatus", row.kitchenStatus());
        payload.put("paymentStatus", row.paymentStatus());
        payload.put("waiterPaymentMode", method);
        payload.put("waiterUpiUri", upiUri);
        payload.put("waiterPaymentAmountPaise", amountPaise);
        payload.put("updatedAt", updatedAt.toString());
        try {
            jdbc.update("""
                    INSERT INTO outbox_events
                      (event_id, hotel_id, aggregate_type, aggregate_id, event_type, payload,
                       state, attempts, next_attempt_at, created_at, updated_at)
                    VALUES (?, ?, 'Order', ?, ?, ?::jsonb, 'PENDING', 0,
                            clock_timestamp(), clock_timestamp(), clock_timestamp())
                    """, java.util.UUID.randomUUID(), hotelId, row.orderId(),
                    "CUSTOMER_ORDER_STATUS_CHANGED", objectMapper.writeValueAsString(payload));
        } catch (JsonProcessingException exception) {
            throw new IllegalArgumentException("Waiter payment selection event could not be serialized", exception);
        }
    }

    private List<SelectedOrderRow> loadOrders(String hotelId, List<String> orderIds) {
        String placeholders = String.join(",", Collections.nCopies(orderIds.size(), "?"));
        Object[] params = new Object[1 + orderIds.size()];
        params[0] = hotelId;
        for (int i = 0; i < orderIds.size(); i++) {
            params[1 + i] = orderIds.get(i);
        }
        return jdbc.query("""
                SELECT o.id, o.order_number, o.order_source, o.chair_id, o.status, o.kitchen_status,
                       o.payment_status, o.grand_total,
                       COALESCE((SELECT SUM(p.amount) FROM payment p
                                  WHERE p.hotel_id = o.hotel_id AND p.order_id = o.id
                                    AND p.refund_status = 'NONE'), 0) AS paid_amount
                  FROM pos_order o
                 WHERE o.hotel_id = ? AND o.id IN (%s)
                """.formatted(placeholders),
                (rs, rowNum) -> new SelectedOrderRow(
                        rs.getString("id"),
                        rs.getString("order_number"),
                        rs.getString("order_source"),
                        rs.getString("chair_id"),
                        rs.getString("status"),
                        rs.getString("kitchen_status"),
                        rs.getString("payment_status"),
                        rs.getBigDecimal("grand_total"),
                        rs.getBigDecimal("paid_amount")),
                params);
    }

    private String resolveStaffDisplayName(String hotelId, String userId) {
        if (userId == null || userId.isBlank()) return null;
        try {
            List<String> rows = jdbc.query(
                    "SELECT username FROM staff_user WHERE hotel_id = ? AND id = ?",
                    (rs, rowNum) -> rs.getString("username"), hotelId, userId);
            return rows.isEmpty() ? null : rows.getFirst();
        } catch (Exception ignored) {
            return null;
        }
    }

    private static String buildUpiUri(Hotel hotel, long amountPaise, List<String> orderNumbers) {
        Map<String, Object> details = hotel.getReceiptDetails();
        String vpa = firstNonBlank(
                details.get("upiId"),
                details.get("upiVpa"),
                details.get("vpa"),
                details.get("merchantUpiId"));
        if (vpa == null) {
            String slug = hotel.getName().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "");
            if (slug.isEmpty()) slug = "urqr";
            if (slug.length() > 18) slug = slug.substring(0, 18);
            vpa = slug + "@upi";
        }
        String amount = BigDecimal.valueOf(amountPaise, 2).toPlainString();
        String note = orderNumbers.isEmpty()
                ? "URQR Bill"
                : "URQR " + String.join(",", orderNumbers);
        if (note.length() > 60) note = note.substring(0, 60);

        return "upi://pay?pa=" + encode(vpa)
                + "&pn=" + encode(hotel.getName())
                + "&am=" + encode(amount)
                + "&cu=" + encode(hotel.getCurrencyCode())
                + "&tn=" + encode(note);
    }

    private static String firstNonBlank(Object... values) {
        for (Object value : values) {
            if (value instanceof String text && !text.isBlank()) {
                return text.trim();
            }
        }
        return null;
    }

    private static String encode(String raw) {
        return URLEncoder.encode(raw, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private void assertNoLiveOnlineSplitPayment(String hotelId, List<String> orderIds) {
        if (orderIds == null || orderIds.isEmpty()) return;
        String placeholders = String.join(",", Collections.nCopies(orderIds.size(), "?"));
        List<Object> params = new ArrayList<>(1 + orderIds.size() * 2);
        params.add(hotelId);
        params.addAll(orderIds);
        params.addAll(orderIds);
        Integer activeCount = jdbc.queryForObject("""
                SELECT COUNT(*)
                  FROM customer_payment_group g
                 WHERE g.hotel_id = ?
                   AND g.status = 'PENDING'
                   AND g.payment_method IN ('UPI', 'CARD')
                   AND g.expires_at > NOW()
                   AND (
                       EXISTS (
                           SELECT 1 FROM customer_payment_group_order go
                            WHERE go.hotel_id = g.hotel_id AND go.payment_group_id = g.id
                              AND go.order_id IN (""" + placeholders + """
                           )
                       )
                       OR g.chair_id IN (
                           SELECT DISTINCT o.chair_id FROM pos_order o
                            WHERE o.hotel_id = g.hotel_id AND o.id IN (""" + placeholders + """
                           ) AND o.chair_id IS NOT NULL
                       )
                   )
                """, Integer.class, params.toArray());
        if (activeCount != null && activeCount > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Guest has an active online split payment in progress; wait or cancel it before collecting cash");
        }
    }

    private static List<String> normalizeOrderIds(List<String> rawOrderIds) {
        if (rawOrderIds == null || rawOrderIds.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one orderId is required");
        }
        List<String> clean = rawOrderIds.stream()
                .filter(id -> id != null && !id.isBlank())
                .map(String::trim)
                .distinct()
                .toList();
        if (clean.isEmpty() || clean.size() > MAX_ORDERS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide between 1 and 20 valid orderIds");
        }
        return clean;
    }

    private static String normalizeMethod(String rawMethod) {
        if (rawMethod == null || rawMethod.isBlank() || "NONE".equalsIgnoreCase(rawMethod.trim())) {
            return null;
        }
        String upper = rawMethod.trim().toUpperCase(Locale.ROOT);
        if (!List.of("CASH", "UPI", "CARD").contains(upper)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment method must be CASH, UPI, or CARD");
        }
        return upper;
    }

    private static String redisKey(String hotelId, String orderId) {
        return KEY_PREFIX + hotelId + ":" + orderId;
    }

    private static boolean isCustomerSyncable(SelectedOrderRow row) {
        return "QR_CUSTOMER".equals(row.orderSource())
                || (row.chairId() != null && !row.chairId().isBlank());
    }

    private static boolean isWaiter(String callerRole) {
        if (callerRole == null) return false;
        String role = callerRole.trim().toUpperCase(Locale.ROOT);
        return "WAITER".equals(role) || "ROLE_WAITER".equals(role);
    }

    private record SelectedOrderRow(
            String orderId,
            String orderNumber,
            String orderSource,
            String chairId,
            String status,
            String kitchenStatus,
            String paymentStatus,
            BigDecimal grandTotal,
            BigDecimal paidAmount) { }

    public record WaiterSelectionSnapshot(
            String mode,
            String upiUri,
            Long amountPaise,
            String waiterName,
            String updatedAt) { }

    public record SelectionResponse(
            List<String> orderIds,
            String method,
            String upiUri,
            long amountPaise) { }
}
