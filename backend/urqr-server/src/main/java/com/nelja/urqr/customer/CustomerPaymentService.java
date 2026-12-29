package com.nelja.urqr.customer;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.common.payment.GuestPaymentSettlement;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Creates idempotent guest payment intents and settles signed provider captures. */
@Service
public class CustomerPaymentService {

    private static final Logger LOG = LoggerFactory.getLogger(CustomerPaymentService.class);
    private static final String INTENT_KEY_PREFIX = "urqr:customer-payment:intent:v2:";
    private static final String IDEMPOTENCY_KEY_PREFIX = "urqr:customer-payment:idempotency:v2:";
    private static final String PROVIDER_KEY_PREFIX = "urqr:customer-payment:provider:v2:";
    private static final DefaultRedisScript<String> STORE_INTENT_SCRIPT = storeIntentScript();

    private final PublicTableTokenService tokens;
    private final HotelRlsContext rls;
    private final JdbcTemplate jdbc;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final GuestPaymentSettlement paymentSettlement;
    private final HotelRepository hotels;
    private final PaymentGatewayClient paymentGateway;
    private final CustomerGroupedPaymentService groupedPayments;
    private final Duration intentTtl;

    public CustomerPaymentService(PublicTableTokenService tokens, HotelRlsContext rls, JdbcTemplate jdbc,
            StringRedisTemplate redis, ObjectMapper objectMapper, GuestPaymentSettlement paymentSettlement,
            HotelRepository hotels, PaymentGatewayClient paymentGateway, CustomerGroupedPaymentService groupedPayments,
            @Value("${app.payment.intent-ttl-seconds:604800}") long intentTtlSeconds) {
        if (intentTtlSeconds < 60 || intentTtlSeconds > 2_592_000) {
            throw new IllegalArgumentException("Payment intent TTL must be from 60 to 2592000 seconds");
        }
        this.tokens = tokens;
        this.rls = rls;
        this.jdbc = jdbc;
        this.redis = redis;
        this.objectMapper = objectMapper;
        this.paymentSettlement = paymentSettlement;
        this.hotels = hotels;
        this.paymentGateway = paymentGateway;
        this.groupedPayments = groupedPayments;
        this.intentTtl = Duration.ofSeconds(intentTtlSeconds);
    }

    @Transactional
    public PaymentIntentResponse createPaymentIntent(String orderId, String trackingToken,
            String idempotencyKey, String method) {
        validateIdempotencyKey(idempotencyKey);
        if (!"UPI".equals(method) && !"CARD".equals(method)) {
            throw badRequest("Payment method must be UPI or CARD");
        }

        String hotelId = tokens.verifyOrderTrackingToken(orderId, trackingToken);
        rls.bindHotel(hotelId);
        OrderPaymentState order = loadOrderState(hotelId, orderId, true);
        if (!isCustomerAccessibleOrder(order)) throw notFound();
        long amountPaise = toPaise(order.grandTotal());
        if (amountPaise <= 0) throw conflict("A zero-value order does not need a payment intent");
        Hotel hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE").orElseThrow(CustomerPaymentService::notFound);
        if (Boolean.FALSE.equals(hotel.getReceiptDetails().get("selfCheckoutEnabled"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Self-checkout is disabled for this hotel; please pay at the counter or via waiter.");
        }

        String digest = sha256(hotelId + "\u0000" + orderId + "\u0000" + idempotencyKey);
        String idempotencyRedisKey = IDEMPOTENCY_KEY_PREFIX + digest;
        if ("CANCELLED".equals(order.status())) throw conflict("Cancelled orders cannot be paid");
        PaymentIntentRecord cached = readIntent(idempotencyRedisKey);
        if (cached != null) {
            if (!"CAPTURED".equals(cached.status())
                    && (!"OPEN".equals(order.status()) || !"UNPAID".equals(order.paymentStatus()))) {
                throw conflict("Payment intents are available only for unpaid open orders");
            }
            if (!"CAPTURED".equals(cached.status())) {
                groupedPayments.assertOrderNotReserved(hotelId, orderId, cached.intentId());
                groupedPayments.reserveSingleIntent(hotelId, orderId, cached.intentId());
            }
            return existingIntent(cached, hotelId, orderId, amountPaise, hotel.getCurrencyCode(), method);
        }

        groupedPayments.assertOrderNotReserved(hotelId, orderId, null);

        if (!"OPEN".equals(order.status()) || !"UNPAID".equals(order.paymentStatus())) {
            throw conflict("Payment intents are available only for unpaid open orders");
        }
        if (!"SERVED".equalsIgnoreCase(order.kitchenStatus())) {
            throw conflict("Order must be SERVED before payment");
        }
        BigDecimal alreadyPaid = jdbc.queryForObject(
                "SELECT COALESCE(SUM(amount), 0) FROM payment WHERE hotel_id = ? AND order_id = ?",
                BigDecimal.class, hotelId, orderId);
        if (alreadyPaid != null && alreadyPaid.signum() != 0) {
            throw conflict("An order with recorded payments cannot start a customer payment intent");
        }

        String intentId = "pi_" + digest.substring(0, 36);
        PaymentGatewayClient.PaymentLink providerLink = paymentGateway.createPaymentLink(
                new PaymentGatewayClient.PaymentRequest(intentId, hotelId, orderId, amountPaise,
                        hotel.getCurrencyCode(), method));
        PaymentIntentRecord candidate = new PaymentIntentRecord(intentId, hotelId, orderId,
                amountPaise, hotel.getCurrencyCode(), method, "PENDING", digest,
                providerLink.providerTransactionId(), providerLink.paymentUrl());
        String stored = storeIntent(idempotencyRedisKey, candidate);
        PaymentIntentRecord selected = decodeIntent(stored);
        groupedPayments.reserveSingleIntent(hotelId, orderId, selected.intentId());
        return existingIntent(selected, hotelId, orderId, amountPaise, hotel.getCurrencyCode(), method);
    }

    @Transactional
    public CustomerGroupedPaymentService.GroupPaymentResponse createGroupedPaymentIntent(
            List<CustomerGroupedPaymentService.OrderTrackingToken> orders, String idempotencyKey, String method) {
        return groupedPayments.createPaymentIntent(orders, idempotencyKey, method);
    }

    @Transactional
    public CustomerGroupedPaymentService.GroupPaymentResponse groupedPaymentStatus(
            String orderId, String trackingToken, String groupId) {
        return groupedPayments.status(orderId, trackingToken, groupId);
    }

    @Transactional
    public CustomerGroupedPaymentService.GroupPaymentResponse confirmGroupedCash(
            String hotelId, String userId, String callerRole, String groupId) {
        return groupedPayments.confirmCash(hotelId, userId, callerRole, groupId);
    }

    @Transactional(readOnly = true)
    public OrderPaymentDetails orderPaymentDetails(String orderId, String trackingToken) {
        String hotelId = tokens.verifyOrderTrackingToken(orderId, trackingToken);
        rls.bindHotel(hotelId);
        List<OrderPaymentDetails> details = jdbc.query("""
                SELECT o.payment_status,
                       (SELECT CASE COUNT(DISTINCT p.method)
                                 WHEN 0 THEN NULL
                                 WHEN 1 THEN MIN(p.method)
                                 ELSE 'MIXED'
                               END
                          FROM payment p
                         WHERE p.hotel_id = o.hotel_id AND p.order_id = o.id) AS payment_method,
                       r.receipt_number, r.created_at AS receipt_created_at,
                       COALESCE(
                           (SELECT NULLIF(BTRIM(su.username), '')
                              FROM payment p2
                              JOIN audit_record ar ON ar.hotel_id = p2.hotel_id
                                AND ar.entity = 'Payment'
                                AND ar.entity_id = p2.id
                                AND ar.action = 'PAYMENT_RECORDED'
                              JOIN staff_user su ON su.hotel_id = ar.hotel_id AND su.id = ar.user_id
                             WHERE p2.hotel_id = o.hotel_id AND p2.order_id = o.id
                               AND p2.refund_status = 'NONE'
                             ORDER BY p2.created_at DESC, ar.created_at DESC
                             LIMIT 1),
                           NULLIF(BTRIM(r.snapshot->>'settledBy'), '')
                       ) AS settled_by,
                       COALESCE((
                           SELECT SUM(p3.amount)
                             FROM payment p3
                            WHERE p3.hotel_id = o.hotel_id AND p3.order_id = o.id AND p3.refund_status = 'NONE'
                       ), 0) AS paid_amount,
                       GREATEST(0, o.grand_total - COALESCE((
                           SELECT SUM(p3.amount)
                             FROM payment p3
                            WHERE p3.hotel_id = o.hotel_id AND p3.order_id = o.id AND p3.refund_status = 'NONE'
                       ), 0) - COALESCE(o.write_off_amount, 0)) AS balance_due
                  FROM pos_order o
                  LEFT JOIN receipt r ON r.hotel_id = o.hotel_id AND r.order_id = o.id
                 WHERE o.hotel_id = ? AND o.id = ?
                   AND (o.order_source = 'QR_CUSTOMER' OR o.chair_id IS NOT NULL)
                """, (rs, row) -> {
            var receiptTimestamp = rs.getTimestamp("receipt_created_at");
            String settledBy = rs.getString("settled_by");
            String cleanSettledBy = settledBy == null || settledBy.isBlank() ? null : settledBy.trim();
            long paidPaise = toPaise(rs.getBigDecimal("paid_amount"));
            long balanceDuePaise = toPaise(rs.getBigDecimal("balance_due"));
            return new OrderPaymentDetails(rs.getString("payment_status"), rs.getString("payment_method"),
                    rs.getString("receipt_number"), receiptTimestamp == null ? null : receiptTimestamp.toInstant(),
                    cleanSettledBy, paidPaise, balanceDuePaise);
        }, hotelId, orderId);
        return details.stream().findFirst().orElseThrow(CustomerPaymentService::notFound);
    }

    @Transactional
    public DevOutcomeResult applyDevOutcome(String orderId, String trackingToken, String intentId,
            String requestedOutcome, String failureReason) {
        if (!validIdentifier(intentId, 96)) {
            throw badRequest("Valid payment intent id is required");
        }
        String hotelId = tokens.verifyOrderTrackingToken(orderId, trackingToken);
        return applyDevOutcomeAuthorized(hotelId, orderId, intentId, requestedOutcome, failureReason);
    }

    public DevOutcomeResult applyDevOutcomeAuthorized(String hotelId, String orderId, String intentId,
            String requestedOutcome, String failureReason) {
        if (!validIdentifier(intentId, 96)) {
            throw badRequest("Valid payment intent id is required");
        }
        rls.bindHotel(hotelId);

        String normalizedOutcome = requestedOutcome == null ? "" : requestedOutcome.trim().toUpperCase(Locale.ROOT);
        if (!List.of("CAPTURED", "PAYMENT_FAILED", "CANCELLED").contains(normalizedOutcome)) {
            throw badRequest("Outcome must be CAPTURED, PAYMENT_FAILED, or CANCELLED");
        }

        if (intentId.startsWith("gpi_")) {
            if ("CANCELLED".equals(normalizedOutcome)) {
                var cancelled = groupedPayments.cancelGroupReservationForSwitch(hotelId, orderId, intentId);
                return new DevOutcomeResult(cancelled.intentId(), orderId, cancelled.method(),
                        cancelled.amountPaise(), "CANCELLED", null);
            }
            var group = groupedPayments.loadGroupForDevOutcome(hotelId, orderId, intentId);
            String providerRef = ("CAPTURED".equals(normalizedOutcome) ? "devpay_" : "devfail_")
                    + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
            PaymentEvent event = new PaymentEvent(normalizedOutcome, group.intentId(), null,
                    providerRef, group.amountPaise(), group.method());
            if ("CAPTURED".equals(normalizedOutcome)) {
                WebhookResult res = capture(event);
                return new DevOutcomeResult(group.intentId(), orderId, group.method(),
                        group.amountPaise(), res.status(), null);
            }
            WebhookResult res = paymentFailed(event);
            return new DevOutcomeResult(group.intentId(), orderId, group.method(),
                    group.amountPaise(), res.status(), failureReason);
        }

        PaymentIntentRecord intent = resolveWebhookIntent(intentId);
        if (intent == null || !intent.hotelId().equals(hotelId) || !intent.orderId().equals(orderId)) {
            throw notFound();
        }
        if ("CANCELLED".equals(normalizedOutcome)) {
            jdbc.update("""
                    UPDATE pos_order
                       SET active_customer_payment_id = NULL,
                           active_customer_payment_expires_at = NULL
                     WHERE hotel_id = ? AND id = ? AND active_customer_payment_id = ?
                    """, hotelId, orderId, intentId);
            if ("PENDING".equals(intent.status())) {
                scheduleIntentUpdate(withStatus(intent, "CANCELLED"), intent.providerTransactionId());
            }
            return new DevOutcomeResult(intent.intentId(), orderId, intent.method(),
                    intent.amountPaise(), "CANCELLED", null);
        }
        String providerRef = ("CAPTURED".equals(normalizedOutcome) ? "devpay_" : "devfail_")
                + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        PaymentEvent event = new PaymentEvent(normalizedOutcome, intent.intentId(), intent.orderId(),
                providerRef, intent.amountPaise(), intent.method());
        if ("CAPTURED".equals(normalizedOutcome)) {
            WebhookResult res = capture(event);
            return new DevOutcomeResult(intent.intentId(), orderId, intent.method(),
                    intent.amountPaise(), res.status(), null);
        }
        WebhookResult res = paymentFailed(event);
        return new DevOutcomeResult(intent.intentId(), orderId, intent.method(),
                intent.amountPaise(), res.status(), failureReason);
    }

    @Transactional
    public WebhookResult capture(PaymentEvent event) {
        validateCapturedEvent(event);
        WebhookResult grouped = groupedPayments.captureIfGrouped(event);
        if (grouped != null) return grouped;
        PaymentIntentRecord intent = resolveEventIntent(event);
        if (intent == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment intent not found");
        validateIntentEvent(event, intent);
        lockProviderPaymentId(event.providerPaymentId());
        rls.allowPlatformAdministration();
        List<ExistingPayment> previous = jdbc.query("""
                SELECT hotel_id, order_id, method, amount, refund_status
                  FROM payment
                 WHERE reference_no = ?
                """, (rs, row) -> new ExistingPayment(rs.getString("hotel_id"), rs.getString("order_id"),
                rs.getString("method"), rs.getBigDecimal("amount"), rs.getString("refund_status")),
                event.providerPaymentId());
        if (!previous.isEmpty()) {
            boolean samePayment = previous.size() == 1
                    && previous.getFirst().orderId().equals(intent.orderId())
                    && previous.getFirst().amount().compareTo(BigDecimal.valueOf(event.amountPaise(), 2)) == 0;
            if (!samePayment) throw conflict("Provider payment id was already used for another settlement");
            return new WebhookResult("CAPTURED", true);
        }

        String method = paymentMethod(event.method(), intent.method());
        if (!"UPI".equals(method) && !"CARD".equals(method)) {
            throw conflict("Only UPI and card intents can be captured");
        }

        rls.bindHotel(intent.hotelId());
        OrderPaymentState order = loadOrderState(intent.hotelId(), intent.orderId(), true);
        if (!isCustomerAccessibleOrder(order)) throw notFound();
        if ("CANCELLED".equals(order.status())) throw conflict("Cancelled orders cannot be settled");
        if (!"OPEN".equals(order.status()) || !"UNPAID".equals(order.paymentStatus())) {
            throw conflict("Order is no longer available for payment");
        }
        if (toPaise(order.grandTotal()) != event.amountPaise()) {
            throw conflict("Captured amount does not match the open order balance");
        }

        groupedPayments.releaseSingleIntentForCapture(intent.hotelId(), intent.orderId(), intent.intentId());
        paymentSettlement.settle(intent.hotelId(), intent.orderId(), method,
                BigDecimal.valueOf(event.amountPaise(), 2), event.providerPaymentId());
        scheduleIntentUpdate(withStatus(intent, "CAPTURED"), event.providerPaymentId());
        return new WebhookResult("CAPTURED", false);
    }

    @Transactional
    public WebhookResult paymentFailed(PaymentEvent event) {
        validateProviderEvent(event, "PAYMENT_FAILED");
        WebhookResult grouped = groupedPayments.paymentFailedIfGrouped(event);
        if (grouped != null) return grouped;
        PaymentIntentRecord intent = resolveEventIntent(event);
        if (intent == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment intent not found");
        validateIntentEvent(event, intent);
        if ("CAPTURED".equals(intent.status())) return new WebhookResult("CAPTURED", true);
        if ("FAILED".equals(intent.status())) return new WebhookResult("PAYMENT_FAILED", true);
        PaymentIntentRecord failed = withStatus(intent, "FAILED");
        scheduleIntentUpdate(failed, event.providerPaymentId());
        return new WebhookResult("PAYMENT_FAILED", false);
    }

    @Transactional
    @CacheEvict(cacheNames = "dailySales", allEntries = true)
    public WebhookResult refund(PaymentEvent event) {
        validateProviderEvent(event, "REFUNDED");
        WebhookResult grouped = groupedPayments.refundIfGrouped(event);
        if (grouped != null) return grouped;
        PaymentIntentRecord intent = resolveEventIntent(event);
        if (intent == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment intent not found");
        validateIntentEvent(event, intent);
        lockProviderPaymentId(event.providerPaymentId());
        rls.allowPlatformAdministration();
        List<ExistingPayment> payments = jdbc.query("""
                SELECT hotel_id, order_id, method, amount, refund_status
                  FROM payment
                 WHERE reference_no = ?
                """, (rs, row) -> new ExistingPayment(rs.getString("hotel_id"), rs.getString("order_id"),
                rs.getString("method"), rs.getBigDecimal("amount"), rs.getString("refund_status")),
                event.providerPaymentId());
        if (payments.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Captured payment for refund was not found");
        }
        ExistingPayment payment = payments.getFirst();
        if (!payment.orderId().equals(intent.orderId())) throw conflict("Refund does not match the payment intent");
        if ("REFUNDED".equals(payment.refundStatus())) return new WebhookResult("REFUNDED", true);
        if (payments.size() != 1 || payment.amount().compareTo(BigDecimal.valueOf(event.amountPaise(), 2)) != 0) {
            throw conflict("Only a full refund matching the captured payment can be recorded");
        }
        rls.bindHotel(payment.hotelId());
        jdbc.update("""
                UPDATE payment
                   SET refund_status = 'REFUNDED', refunded_at = CURRENT_TIMESTAMP
                 WHERE hotel_id = ? AND order_id = ? AND reference_no = ? AND refund_status = 'NONE'
                """, payment.hotelId(), payment.orderId(), event.providerPaymentId());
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
                """, payment.hotelId(), payment.orderId());
        scheduleIntentUpdate(withStatus(intent, "REFUNDED"), event.providerPaymentId());
        return new WebhookResult("REFUNDED", false);
    }

    private PaymentIntentResponse existingIntent(PaymentIntentRecord intent, String hotelId, String orderId,
            long amountPaise, String currency, String method) {
        if (!intent.hotelId().equals(hotelId) || !intent.orderId().equals(orderId)
                || intent.amountPaise() != amountPaise || !intent.currency().equals(currency)
                || !intent.method().equals(method)) {
            throw conflict("Idempotency-Key was already used with a different payment request");
        }
        return new PaymentIntentResponse(intent.intentId(), intent.orderId(), intent.amountPaise(),
                intent.currency(), intent.method(), intent.status(),
                "UPI".equals(method) ? intent.paymentUrl() : null, intent.paymentUrl(),
                intent.providerTransactionId());
    }

    private String storeIntent(String idempotencyRedisKey, PaymentIntentRecord candidate) {
        String json = encodeIntent(candidate);
        try {
            String stored = redis.execute(STORE_INTENT_SCRIPT,
                    List.of(idempotencyRedisKey, INTENT_KEY_PREFIX + candidate.intentId(),
                            PROVIDER_KEY_PREFIX + candidate.providerTransactionId()), json,
                    Long.toString(intentTtl.toMillis()), candidate.intentId());
            if (stored == null) throw new IllegalStateException("Redis did not return the payment intent");
            return stored;
        } catch (DataAccessException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Payment intent storage is temporarily unavailable", exception);
        }
    }

    private PaymentIntentRecord readIntent(String redisKey) {
        try {
            String value = redis.opsForValue().get(redisKey);
            return value == null ? null : decodeIntent(value);
        } catch (DataAccessException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Payment intent storage is temporarily unavailable", exception);
        }
    }

    private PaymentIntentRecord resolveWebhookIntent(String identifier) {
        PaymentIntentRecord intent = readIntent(INTENT_KEY_PREFIX + identifier);
        if (intent != null) return intent;
        try {
            String intentId = redis.opsForValue().get(PROVIDER_KEY_PREFIX + identifier);
            return intentId == null ? null : readIntent(INTENT_KEY_PREFIX + intentId);
        } catch (DataAccessException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Payment intent storage is temporarily unavailable", exception);
        }
    }

    private PaymentIntentRecord resolveEventIntent(PaymentEvent event) {
        PaymentIntentRecord intent = resolveWebhookIntent(event.intentId());
        if (intent != null || event.providerPaymentId() == null) return intent;
        return resolveWebhookIntent(event.providerPaymentId());
    }

    private void scheduleIntentUpdate(PaymentIntentRecord updated, String providerPaymentId) {
        String json = encodeIntent(updated);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                try {
                    redis.opsForValue().set(INTENT_KEY_PREFIX + updated.intentId(), json, intentTtl);
                    redis.opsForValue().set(IDEMPOTENCY_KEY_PREFIX + updated.idempotencyDigest(), json, intentTtl);
                    if (validIdentifier(providerPaymentId, 120)) {
                        redis.opsForValue().set(PROVIDER_KEY_PREFIX + providerPaymentId,
                                updated.intentId(), intentTtl);
                    }
                } catch (DataAccessException exception) {
                    LOG.warn("Payment event committed but cached intent status could not be updated for {}",
                            updated.intentId(), exception);
                }
            }
        });
    }

    private static PaymentIntentRecord withStatus(PaymentIntentRecord intent, String status) {
        return new PaymentIntentRecord(intent.intentId(), intent.hotelId(), intent.orderId(), intent.amountPaise(),
                intent.currency(), intent.method(), status, intent.idempotencyDigest(),
                intent.providerTransactionId(), intent.paymentUrl());
    }

    private static void validateIntentEvent(PaymentEvent event, PaymentIntentRecord intent) {
        if (event.orderId() != null && !event.orderId().isBlank() && !intent.orderId().equals(event.orderId())) {
            throw conflict("Payment event order does not match the payment intent");
        }
        if (event.amountPaise() > 0 && intent.amountPaise() != event.amountPaise()) {
            throw conflict("Payment event amount does not match the payment intent");
        }
    }

    private static String paymentMethod(String providerMethod, String requestedMethod) {
        if (providerMethod == null || providerMethod.isBlank()) return requestedMethod;
        return switch (providerMethod.trim().toUpperCase(java.util.Locale.ROOT)) {
            case "UPI" -> "UPI";
            case "CARD" -> "CARD";
            default -> requestedMethod;
        };
    }

    private String encodeIntent(PaymentIntentRecord intent) {
        try {
            return objectMapper.writeValueAsString(intent);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Payment intent could not be serialized", exception);
        }
    }

    private PaymentIntentRecord decodeIntent(String json) {
        try {
            return objectMapper.readValue(json, PaymentIntentRecord.class);
        } catch (JsonProcessingException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Stored payment intent is invalid", exception);
        }
    }

    private OrderPaymentState loadOrderState(String hotelId, String orderId, boolean forUpdate) {
        String lock = forUpdate ? " FOR UPDATE" : "";
        List<OrderPaymentState> orders = jdbc.query("""
                SELECT status, payment_status, order_source, chair_id, kitchen_status, grand_total
                  FROM pos_order
                 WHERE hotel_id = ? AND id = ?
                """ + lock, (rs, row) -> new OrderPaymentState(rs.getString("status"),
                rs.getString("payment_status"), rs.getString("order_source"), rs.getString("chair_id"),
                rs.getString("kitchen_status"), rs.getBigDecimal("grand_total")),
                hotelId, orderId);
        return orders.stream().findFirst().orElseThrow(CustomerPaymentService::notFound);
    }

    private static boolean isCustomerAccessibleOrder(OrderPaymentState order) {
        return "QR_CUSTOMER".equals(order.orderSource())
                || (order.chairId() != null && !order.chairId().isBlank());
    }

    private void lockProviderPaymentId(String providerPaymentId) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))",
                (org.springframework.jdbc.core.ResultSetExtractor<Void>) rs -> {
                    if (!rs.next()) throw new IllegalStateException("Provider payment lock was not acquired");
                    return null;
                }, providerPaymentId);
    }

    private void validateCapturedEvent(PaymentEvent event) {
        validateProviderEvent(event, "CAPTURED");
    }

    private void validateProviderEvent(PaymentEvent event, String expectedEvent) {
        if (event == null || !expectedEvent.equals(event.event()) || !validIdentifier(event.intentId(), 96)
                || (event.orderId() != null && !validIdentifier(event.orderId(), 96))
                || !validIdentifier(event.providerPaymentId(), 120) || event.amountPaise() <= 0) {
            throw badRequest("Invalid " + expectedEvent + " payment event");
        }
    }

    private static void validateIdempotencyKey(String key) {
        if (!validIdentifier(key, 255)) throw badRequest("A valid Idempotency-Key header is required");
    }

    private static boolean validIdentifier(String value, int maxLength) {
        return value != null && !value.isBlank() && value.length() <= maxLength
                && value.chars().noneMatch(Character::isISOControl);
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

    private static DefaultRedisScript<String> storeIntentScript() {
        DefaultRedisScript<String> script = new DefaultRedisScript<>();
        script.setScriptText("""
                local existing = redis.call('GET', KEYS[1])
                if existing then return existing end
                redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
                redis.call('SET', KEYS[2], ARGV[1], 'PX', ARGV[2])
                redis.call('SET', KEYS[3], ARGV[3], 'PX', ARGV[2])
                return ARGV[1]
                """);
        script.setResultType(String.class);
        return script;
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer QR order not found");
    }

    private record OrderPaymentState(String status, String paymentStatus, String orderSource, String chairId,
            String kitchenStatus, BigDecimal grandTotal) { }
    private record ExistingPayment(String hotelId, String orderId, String method, BigDecimal amount,
            String refundStatus) { }
    private record PaymentIntentRecord(String intentId, String hotelId, String orderId, long amountPaise,
            String currency, String method, String status, String idempotencyDigest,
            String providerTransactionId, String paymentUrl) { }

    public record PaymentIntentResponse(String intentId, String orderId, long amountPaise,
            String currency, String method, String status, String upiUrl, String paymentUrl,
            String providerTransactionId) { }
    public record OrderPaymentDetails(String paymentStatus, String paymentMethod,
            String receiptNumber, Instant receiptCreatedAt, String settledBy,
            Long paidPaise, Long balanceDuePaise) {
        public OrderPaymentDetails(String paymentStatus, String paymentMethod,
                String receiptNumber, Instant receiptCreatedAt, String settledBy) {
            this(paymentStatus, paymentMethod, receiptNumber, receiptCreatedAt, settledBy, null, null);
        }
        public OrderPaymentDetails(String paymentStatus, String paymentMethod,
                String receiptNumber, Instant receiptCreatedAt) {
            this(paymentStatus, paymentMethod, receiptNumber, receiptCreatedAt, null, null, null);
        }
    }
    public record WebhookResult(String status, boolean duplicate) { }
    public record DevOutcomeResult(String intentId, String orderId, String method, long amountPaise,
            String status, String failureReason) { }
    public record PaymentEvent(String event, String intentId, String orderId,
            String providerPaymentId, long amountPaise, String method) { }
}
