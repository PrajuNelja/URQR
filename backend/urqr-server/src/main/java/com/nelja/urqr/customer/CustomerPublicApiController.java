package com.nelja.urqr.customer;

import com.nelja.urqr.customer.CustomerPublicApiService.CreateOrderRequest;
import com.nelja.urqr.customer.CustomerPublicApiService.MenuResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.ChairMenuResponse;
import com.nelja.urqr.customer.CustomerPublicApiService.OrderCreatedResponse;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.auth.security.TableOrderingFeature;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.transaction.Transactional;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Customer QR API. Every response contains only the minimum customer-visible data. */
@RestController
@RequestMapping("/api/v1/public")
public class CustomerPublicApiController {

    private final CustomerPublicApiService customerApi;
    private final CustomerPaymentService customerPayments;
    private final PublicTableTokenService trackingTokens;
    private final HotelRlsContext rls;
    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;
    private final TableOrderingFeature tableOrdering;
    private final WaiterPaymentSelectionService waiterPaymentSelections;
    private final ChairSplitBillService splitBills;

    public CustomerPublicApiController(CustomerPublicApiService customerApi, CustomerPaymentService customerPayments,
            PublicTableTokenService trackingTokens, HotelRlsContext rls, JdbcTemplate jdbc,
            ObjectMapper objectMapper, TableOrderingFeature tableOrdering) {
        this(customerApi, customerPayments, trackingTokens, rls, jdbc, objectMapper, tableOrdering, null, null);
    }

    @Autowired
    public CustomerPublicApiController(CustomerPublicApiService customerApi, CustomerPaymentService customerPayments,
            PublicTableTokenService trackingTokens, HotelRlsContext rls, JdbcTemplate jdbc,
            ObjectMapper objectMapper, TableOrderingFeature tableOrdering,
            org.springframework.beans.factory.ObjectProvider<WaiterPaymentSelectionService> waiterPaymentSelectionsProvider,
            org.springframework.beans.factory.ObjectProvider<ChairSplitBillService> splitBillsProvider) {
        this.customerApi = customerApi;
        this.customerPayments = customerPayments;
        this.trackingTokens = trackingTokens;
        this.rls = rls;
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
        this.tableOrdering = tableOrdering;
        this.waiterPaymentSelections =
                waiterPaymentSelectionsProvider == null ? null : waiterPaymentSelectionsProvider.getIfAvailable();
        this.splitBills = splitBillsProvider == null ? null : splitBillsProvider.getIfAvailable();
    }

    /** Kept for the controller's isolated menu/order contract tests. */
    public CustomerPublicApiController(CustomerPublicApiService customerApi) {
        this.customerApi = customerApi;
        this.customerPayments = null;
        this.trackingTokens = null;
        this.rls = null;
        this.jdbc = null;
        this.objectMapper = null;
        this.tableOrdering = new TableOrderingFeature(true);
        this.waiterPaymentSelections = null;
        this.splitBills = null;
    }

    @GetMapping("/h/{hotelCode}/t/{tableCode}/menu")
    @Operation(summary = "Get the active customer menu for one hotel table")
    public MenuResponse menu(@PathVariable String hotelCode, @PathVariable String tableCode,
            @org.springframework.web.bind.annotation.RequestParam(name = "qr_token", required = false) String qrToken) {
        tableOrdering.requireEnabled();
        return customerApi.menu(hotelCode, tableCode, qrToken);
    }

    @GetMapping("/c/{chairCode}/menu")
    @Operation(summary = "Get the active public menu for one QR chair")
    public ChairMenuResponse chairMenu(@PathVariable String chairCode,
            @RequestParam(name = "t", required = false) String secret,
            @RequestHeader(name = "X-Chair-Session", required = false) String chairSessionHeader,
            HttpServletRequest httpRequest) {
        String sessionToken = resolveChairSessionToken(chairCode, chairSessionHeader, httpRequest);
        return customerApi.chairMenu(chairCode, secret, sessionToken);
    }

    @GetMapping("/c/{chairCode}/active-orders")
    @Operation(summary = "List active customer and waiter-placed orders for one QR chair")
    public CustomerPublicApiService.ActiveChairOrdersResponse activeChairOrders(@PathVariable String chairCode,
            @RequestParam(name = "t", required = false) String secret,
            @RequestHeader(name = "X-Chair-Session", required = false) String chairSessionHeader,
            HttpServletRequest httpRequest) {
        String sessionToken = resolveChairSessionToken(chairCode, chairSessionHeader, httpRequest);
        return customerApi.activeChairOrders(chairCode, secret, sessionToken);
    }

    @PostMapping("/h/{hotelCode}/t/{tableCode}/orders")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create an idempotent customer QR order")
    public OrderCreatedResponse createOrder(@PathVariable String hotelCode, @PathVariable String tableCode,
            @org.springframework.web.bind.annotation.RequestParam(name = "qr_token", required = false) String qrToken,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody CreateOrderRequest request) {
        tableOrdering.requireEnabled();
        return customerApi.createOrder(hotelCode, tableCode, qrToken, idempotencyKey, request);
    }

    @PostMapping("/c/{chairCode}/orders")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create an idempotent public QR order for one chair")
    public OrderCreatedResponse createChairOrder(@PathVariable String chairCode,
            @RequestParam(name = "t", required = false) String secret,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @RequestHeader(name = "X-Chair-Session", required = false) String chairSessionHeader,
            @Valid @RequestBody CreateOrderRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse) {
        String sessionToken = resolveChairSessionToken(chairCode, chairSessionHeader, httpRequest);
        OrderCreatedResponse created = customerApi.createChairOrder(
                chairCode, secret, idempotencyKey, request, sessionToken);
        if (created.chairSessionToken() != null && !created.chairSessionToken().isBlank()) {
            ResponseCookie cookie = ResponseCookie
                    .from(chairSessionCookieName(chairCode), created.chairSessionToken())
                    .httpOnly(true)
                    .path("/")
                    .sameSite("Lax")
                    .maxAge(Duration.ofHours(12))
                    .build();
            httpResponse.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        }
        return created;
    }

    private static String chairSessionCookieName(String chairCode) {
        String normalized = chairCode == null ? "" : chairCode.trim().toUpperCase(Locale.ROOT);
        return "urqr_chair_session_" + normalized;
    }

    private static String resolveChairSessionToken(String chairCode, String headerToken,
            HttpServletRequest request) {
        if (headerToken != null && !headerToken.isBlank()) {
            return headerToken.trim();
        }
        if (request == null || request.getCookies() == null) {
            return null;
        }
        String cookieName = chairSessionCookieName(chairCode);
        for (Cookie cookie : request.getCookies()) {
            if (cookieName.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isBlank()) {
                return cookie.getValue().trim();
            }
        }
        return null;
    }

    @GetMapping("/orders/{orderId}")
    @Operation(summary = "Get sanitized order status using the customer tracking token")
    public OrderStatusResponse orderStatus(@PathVariable String orderId,
            @RequestParam("token") String trackingToken) {
        CustomerPublicApiService.OrderStatusResponse order = customerApi.orderStatus(orderId, trackingToken);
        CustomerPaymentService.OrderPaymentDetails payment = customerPayments == null ? null
                : customerPayments.orderPaymentDetails(orderId, trackingToken);
        boolean isAlreadyPaid = payment != null && "PAID".equalsIgnoreCase(payment.paymentStatus());
        WaiterPaymentSelectionService.WaiterSelectionSnapshot waiterSelection =
                !isAlreadyPaid && waiterPaymentSelections != null
                        ? waiterPaymentSelections.findForPublicOrder(orderId, trackingToken)
                        : null;
        return new OrderStatusResponse(order.orderId(), order.orderNumber(), order.status(), order.kitchenStatus(),
                order.items(), order.subtotalPaise(), order.taxPaise(), order.totalPaise(), order.createdAt(),
                order.updatedAt(), order.hotelName(), order.tableCode(), order.tableLabel(),
                payment == null ? null : payment.paymentStatus(), payment == null ? null : payment.paymentMethod(),
                payment == null ? null : payment.receiptNumber(), payment == null ? null : payment.receiptCreatedAt(),
                order.cgstPaise(), order.sgstPaise(), order.vatPaise(), order.discountPaise(),
                order.hotelGstin(), order.hotelAddress(), order.hotelPhone(), order.chairCode(),
                payment == null ? null : payment.settledBy(),
                waiterSelection == null ? null : waiterSelection.mode(),
                waiterSelection == null ? null : waiterSelection.upiUri(),
                waiterSelection == null ? null : waiterSelection.amountPaise(),
                order.feedbackRating(),
                order.feedbackTags() == null ? List.of() : order.feedbackTags(),
                order.feedbackCreatedAt(),
                order.receiptHeader(),
                order.receiptFooter(),
                order.selfCheckoutEnabled(),
                order.payAtCounterEnabled(),
                payment == null ? null : payment.paidPaise(),
                payment == null ? null : payment.balanceDuePaise(),
                order.liveEtaEnabled(),
                order.serverTime(),
                order.etaStatus(),
                order.etaMinMinutes(),
                order.etaMaxMinutes(),
                order.etaLabel(),
                order.etaOverdue(),
                order.stationProgress() == null ? List.of() : order.stationProgress());
    }

    @GetMapping("/orders/{orderId}/chair-orders")
    @Operation(summary = "List active chair sibling orders using an order tracking token")
    public CustomerPublicApiService.ActiveChairOrdersResponse activeChairOrdersByOrder(@PathVariable String orderId,
            @RequestParam("token") String trackingToken) {
        return customerApi.activeChairOrdersByOrder(orderId, trackingToken);
    }

    @PostMapping("/orders/{orderId}/payment-intent")
    @Operation(summary = "Create an idempotent UPI or card payment intent for a tracked QR order")
    public CustomerPaymentService.PaymentIntentResponse paymentIntent(@PathVariable String orderId,
            @RequestParam("token") String trackingToken,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody PaymentIntentRequest request) {
        return customerPayments.createPaymentIntent(orderId, trackingToken, idempotencyKey, request.method());
    }

    @PostMapping("/orders/group-payment-intent")
    @Operation(summary = "Create one idempotent payment for selected customer orders at one chair or legacy table",
            description = "The server verifies every order tracking token and calculates the combined total. "
                    + "CASH returns AWAITING_CASH for a staff confirmation; UPI and CARD return one hosted payment link.")
    public CustomerGroupedPaymentService.GroupPaymentResponse groupedPaymentIntent(
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody GroupPaymentIntentRequest request) {
        List<CustomerGroupedPaymentService.OrderTrackingToken> orders = request.orders().stream()
                .map(order -> new CustomerGroupedPaymentService.OrderTrackingToken(order.orderId(), order.token()))
                .toList();
        return customerPayments.createGroupedPaymentIntent(orders, idempotencyKey, request.method());
    }

    @GetMapping("/orders/{orderId}/group-payment-intents/{intentId}")
    @Operation(summary = "Poll a grouped customer payment using one included order tracking token")
    public CustomerGroupedPaymentService.GroupPaymentResponse groupedPaymentStatus(
            @PathVariable String orderId, @PathVariable String intentId, @RequestParam("token") String token) {
        return customerPayments.groupedPaymentStatus(orderId, token, intentId);
    }

    @GetMapping("/c/{chairCode}/split-access")
    @Operation(summary = "Check whether Pay-Only split checkout is available on an occupied QR chair")
    public ChairSplitBillService.SplitAccessResponse chairSplitAccess(@PathVariable String chairCode,
            @RequestParam(name = "t", required = false) String secret) {
        return requireSplitService().getSplitAccessForOccupiedChair(chairCode, secret);
    }

    @GetMapping("/c/{chairCode}/split-bill")
    @Operation(summary = "Get the full chair-level split bill state (equal shares, dish units, and live share progress)")
    public ChairSplitBillService.SplitBillStateResponse chairSplitBill(@PathVariable String chairCode,
            @RequestParam(name = "t", required = false) String secret,
            @RequestParam(name = "st", required = false) String splitJoinToken,
            @RequestHeader(name = "X-Chair-Session", required = false) String chairSessionHeader,
            HttpServletRequest httpRequest) {
        String sessionToken = resolveChairSessionToken(chairCode, chairSessionHeader, httpRequest);
        return requireSplitService().getChairSplitState(chairCode, secret, sessionToken, splitJoinToken);
    }

    @GetMapping("/orders/{orderId}/split-bill")
    @Operation(summary = "Get chair-level split bill state using an order tracking token")
    public ChairSplitBillService.SplitBillStateResponse orderSplitBill(@PathVariable String orderId,
            @RequestParam("token") String trackingToken,
            @RequestParam(name = "st", required = false) String splitJoinToken) {
        return requireSplitService().getOrderSplitState(orderId, trackingToken, splitJoinToken);
    }

    @PostMapping("/c/{chairCode}/split-bill/config")
    @Operation(summary = "Configure equal shares or split mode on a chair before the first share is settled")
    public ChairSplitBillService.SplitBillStateResponse configureChairSplit(@PathVariable String chairCode,
            @RequestParam(name = "t", required = false) String secret,
            @RequestParam(name = "st", required = false) String splitJoinToken,
            @RequestHeader(name = "X-Chair-Session", required = false) String chairSessionHeader,
            @Valid @RequestBody ChairSplitBillService.SplitConfigRequest request,
            HttpServletRequest httpRequest) {
        String sessionToken = resolveChairSessionToken(chairCode, chairSessionHeader, httpRequest);
        return requireSplitService().updateSplitConfig(chairCode, secret, sessionToken, splitJoinToken, request);
    }

    @PostMapping("/c/{chairCode}/split-bill/shares")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create an idempotent split share payment (Equal, Dish-Unit, Custom, or Remaining) on one chair")
    public ChairSplitBillService.SplitSharePaymentResponse createChairSplitShare(@PathVariable String chairCode,
            @RequestParam(name = "t", required = false) String secret,
            @RequestParam(name = "st", required = false) String splitJoinToken,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @RequestHeader(name = "X-Chair-Session", required = false) String chairSessionHeader,
            @Valid @RequestBody ChairSplitBillService.CreateSplitShareRequest request,
            HttpServletRequest httpRequest) {
        String sessionToken = resolveChairSessionToken(chairCode, chairSessionHeader, httpRequest);
        return requireSplitService().createSplitSharePayment(
                chairCode, secret, sessionToken, splitJoinToken, null, null, idempotencyKey, request);
    }

    @PostMapping("/orders/{orderId}/split-bill/shares")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create an idempotent chair split share payment via an order tracking token")
    public ChairSplitBillService.SplitSharePaymentResponse createOrderSplitShare(@PathVariable String orderId,
            @RequestParam("token") String trackingToken,
            @RequestParam(name = "st", required = false) String splitJoinToken,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody ChairSplitBillService.CreateSplitShareRequest request) {
        return requireSplitService().createSplitSharePayment(
                null, null, null, splitJoinToken, orderId, trackingToken, idempotencyKey, request);
    }

    @PostMapping("/c/{chairCode}/split-bill/shares/{intentId}/cancel")
    @Operation(summary = "Release claimed dishes immediately when a guest cancels or fails an unpaid split share")
    public ChairSplitBillService.SplitBillStateResponse cancelChairSplitShare(@PathVariable String chairCode,
            @PathVariable String intentId,
            @RequestParam(name = "t", required = false) String secret,
            @RequestParam(name = "st", required = false) String splitJoinToken,
            @RequestHeader(name = "X-Chair-Session", required = false) String chairSessionHeader,
            HttpServletRequest httpRequest) {
        String sessionToken = resolveChairSessionToken(chairCode, chairSessionHeader, httpRequest);
        return requireSplitService().cancelSplitShare(chairCode, secret, sessionToken, splitJoinToken, intentId);
    }

    @PostMapping("/orders/{orderId}/split-bill/config")
    @Operation(summary = "Configure equal shares or split mode via order tracking token")
    public ChairSplitBillService.SplitBillStateResponse configureOrderSplit(@PathVariable String orderId,
            @RequestParam("token") String trackingToken,
            @RequestParam(name = "st", required = false) String splitJoinToken,
            @Valid @RequestBody ChairSplitBillService.SplitConfigRequest request) {
        return requireSplitService().updateOrderSplitConfig(orderId, trackingToken, splitJoinToken, request);
    }

    @PostMapping("/orders/{orderId}/split-bill/shares/{intentId}/cancel")
    @Operation(summary = "Cancel an unpaid split share and release claimed dishes via order tracking token")
    public ChairSplitBillService.SplitBillStateResponse cancelOrderSplitShare(@PathVariable String orderId,
            @PathVariable String intentId,
            @RequestParam("token") String trackingToken,
            @RequestParam(name = "st", required = false) String splitJoinToken) {
        return requireSplitService().cancelOrderSplitShare(orderId, trackingToken, splitJoinToken, intentId);
    }

    private ChairSplitBillService requireSplitService() {
        if (splitBills == null) {
            throw new org.springframework.web.server.ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "Split bill service is unavailable");
        }
        return splitBills;
    }

    @PostMapping("/orders/{orderId}/feedback")
    @Operation(summary = "Save or update guest feedback for a tracked QR order")
    @Transactional
    public FeedbackSavedResponse feedback(@PathVariable String orderId,
            @RequestParam("token") String trackingToken, @Valid @RequestBody FeedbackRequest request) {
        if (request.rating() < 1 || request.rating() > 5) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Rating must be between 1 and 5");
        }
        List<String> tags = normalizeTags(request.tags());
        String hotelId = trackingTokens.verifyOrderTrackingToken(orderId, trackingToken);
        rls.bindHotel(hotelId);
        String tagsJson;
        try {
            tagsJson = objectMapper.writeValueAsString(tags);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Feedback tags could not be serialized", exception);
        }
        int affected = jdbc.update("""
                INSERT INTO order_feedback (id, hotel_id, order_id, rating, tags, created_at)
                VALUES (?, ?, ?, ?, ?::jsonb, clock_timestamp())
                ON CONFLICT (order_id) DO UPDATE
                    SET rating = EXCLUDED.rating, tags = EXCLUDED.tags
                    WHERE order_feedback.hotel_id = EXCLUDED.hotel_id
                """, "feedback_" + UUID.randomUUID(), hotelId, orderId, request.rating(), tagsJson);
        if (affected != 1) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.CONFLICT,
                    "Feedback could not be saved for this order");
        }
        return new FeedbackSavedResponse(true);
    }

    private static List<String> normalizeTags(List<String> values) {
        if (values == null) return List.of();
        if (values.size() > 20) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "At most 20 feedback tags are allowed");
        }
        java.util.LinkedHashSet<String> normalized = new java.util.LinkedHashSet<>();
        for (String value : values) {
            if (value == null || value.isBlank() || value.trim().length() > 40
                    || value.chars().anyMatch(Character::isISOControl)) {
                throw new org.springframework.web.server.ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Feedback tags must be non-empty and at most 40 characters");
            }
            normalized.add(value.trim());
        }
        return List.copyOf(normalized);
    }

    public record PaymentIntentRequest(@NotBlank @Pattern(regexp = "UPI|CARD") String method) { }
    public record GroupPaymentOrderRequest(@NotBlank @Size(max = 96) String orderId,
            @NotBlank @Size(max = 2048) String token) { }
    public record GroupPaymentIntentRequest(@NotEmpty @Size(min = 2, max = 20)
            List<@NotNull @Valid GroupPaymentOrderRequest> orders,
            @NotBlank @Pattern(regexp = "CASH|UPI|CARD") String method) { }
    public record FeedbackRequest(@Min(1) @Max(5) int rating,
            @Size(max = 20) List<@Size(max = 40) String> tags) { }
    public record FeedbackSavedResponse(boolean saved) { }
    public record OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
            List<CustomerPublicApiService.OrderItemResponse> items, long subtotalPaise, long taxPaise,
            long totalPaise, Instant createdAt, Instant updatedAt, String hotelName, String tableCode,
            String tableLabel, String paymentStatus, String paymentMethod, String receiptNumber,
            Instant receiptCreatedAt, Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
            String hotelGstin, String hotelAddress, String hotelPhone, String chairCode, String settledBy,
            String waiterPaymentMode, String waiterUpiUri, Long waiterPaymentAmountPaise,
            Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt,
            String receiptHeader, String receiptFooter, Boolean selfCheckoutEnabled,
            Boolean payAtCounterEnabled, Long paidPaise, Long balanceDuePaise,
            Boolean liveEtaEnabled, Instant serverTime, String etaStatus, Integer etaMinMinutes,
            Integer etaMaxMinutes, String etaLabel, Boolean etaOverdue,
            List<com.nelja.urqr.common.access.LiveOrderEtaService.StationProgressSummary> stationProgress) {
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<CustomerPublicApiService.OrderItemResponse> items, long subtotalPaise, long taxPaise,
                long totalPaise, Instant createdAt, Instant updatedAt, String hotelName, String tableCode,
                String tableLabel, String paymentStatus, String paymentMethod, String receiptNumber,
                Instant receiptCreatedAt, Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode, String settledBy,
                String waiterPaymentMode, String waiterUpiUri, Long waiterPaymentAmountPaise,
                Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt,
                String receiptHeader, String receiptFooter, Boolean selfCheckoutEnabled,
                Boolean payAtCounterEnabled, Long paidPaise, Long balanceDuePaise) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise, totalPaise,
                    createdAt, updatedAt, hotelName, tableCode, tableLabel, paymentStatus, paymentMethod,
                    receiptNumber, receiptCreatedAt, cgstPaise, sgstPaise, vatPaise, discountPaise,
                    hotelGstin, hotelAddress, hotelPhone, chairCode, settledBy,
                    waiterPaymentMode, waiterUpiUri, waiterPaymentAmountPaise, feedbackRating, feedbackTags,
                    feedbackCreatedAt, receiptHeader, receiptFooter, selfCheckoutEnabled, payAtCounterEnabled,
                    paidPaise, balanceDuePaise, Boolean.TRUE, null, null, null, null, null, Boolean.FALSE, List.of());
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<CustomerPublicApiService.OrderItemResponse> items, long subtotalPaise, long taxPaise,
                long totalPaise, Instant createdAt, Instant updatedAt, String hotelName, String tableCode,
                String tableLabel, String paymentStatus, String paymentMethod, String receiptNumber,
                Instant receiptCreatedAt, Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode, String settledBy,
                String waiterPaymentMode, String waiterUpiUri, Long waiterPaymentAmountPaise,
                Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt,
                String receiptHeader, String receiptFooter, Boolean selfCheckoutEnabled,
                Boolean payAtCounterEnabled) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise, totalPaise,
                    createdAt, updatedAt, hotelName, tableCode, tableLabel, paymentStatus, paymentMethod,
                    receiptNumber, receiptCreatedAt, cgstPaise, sgstPaise, vatPaise, discountPaise,
                    hotelGstin, hotelAddress, hotelPhone, chairCode, settledBy,
                    waiterPaymentMode, waiterUpiUri, waiterPaymentAmountPaise, feedbackRating, feedbackTags,
                    feedbackCreatedAt, receiptHeader, receiptFooter, selfCheckoutEnabled, payAtCounterEnabled,
                    null, null);
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<CustomerPublicApiService.OrderItemResponse> items, long subtotalPaise, long taxPaise,
                long totalPaise, Instant createdAt, Instant updatedAt, String hotelName, String tableCode,
                String tableLabel, String paymentStatus, String paymentMethod, String receiptNumber,
                Instant receiptCreatedAt, Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode, String settledBy,
                String waiterPaymentMode, String waiterUpiUri, Long waiterPaymentAmountPaise,
                Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise, totalPaise,
                    createdAt, updatedAt, hotelName, tableCode, tableLabel, paymentStatus, paymentMethod,
                    receiptNumber, receiptCreatedAt, cgstPaise, sgstPaise, vatPaise, discountPaise,
                    hotelGstin, hotelAddress, hotelPhone, chairCode, settledBy,
                    waiterPaymentMode, waiterUpiUri, waiterPaymentAmountPaise, feedbackRating, feedbackTags,
                    feedbackCreatedAt, null, null, null, null);
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<CustomerPublicApiService.OrderItemResponse> items, long subtotalPaise, long taxPaise,
                long totalPaise, Instant createdAt, Instant updatedAt, String hotelName, String tableCode,
                String tableLabel, String paymentStatus, String paymentMethod, String receiptNumber,
                Instant receiptCreatedAt, Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode, String settledBy,
                String waiterPaymentMode, String waiterUpiUri, Long waiterPaymentAmountPaise) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise, totalPaise,
                    createdAt, updatedAt, hotelName, tableCode, tableLabel, paymentStatus, paymentMethod,
                    receiptNumber, receiptCreatedAt, cgstPaise, sgstPaise, vatPaise, discountPaise,
                    hotelGstin, hotelAddress, hotelPhone, chairCode, settledBy,
                    waiterPaymentMode, waiterUpiUri, waiterPaymentAmountPaise, null, List.of(), null);
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<CustomerPublicApiService.OrderItemResponse> items, long subtotalPaise, long taxPaise,
                long totalPaise, Instant createdAt, Instant updatedAt, String hotelName, String tableCode,
                String tableLabel, String paymentStatus, String paymentMethod, String receiptNumber,
                Instant receiptCreatedAt, Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode, String settledBy) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise, totalPaise,
                    createdAt, updatedAt, hotelName, tableCode, tableLabel, paymentStatus, paymentMethod,
                    receiptNumber, receiptCreatedAt, cgstPaise, sgstPaise, vatPaise, discountPaise,
                    hotelGstin, hotelAddress, hotelPhone, chairCode, settledBy, null, null, null);
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<CustomerPublicApiService.OrderItemResponse> items, long subtotalPaise, long taxPaise,
                long totalPaise, Instant createdAt, Instant updatedAt, String hotelName, String tableCode,
                String tableLabel, String paymentStatus, String paymentMethod, String receiptNumber,
                Instant receiptCreatedAt, Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise, totalPaise,
                    createdAt, updatedAt, hotelName, tableCode, tableLabel, paymentStatus, paymentMethod,
                    receiptNumber, receiptCreatedAt, cgstPaise, sgstPaise, vatPaise, discountPaise,
                    hotelGstin, hotelAddress, hotelPhone, chairCode, null, null, null, null);
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<CustomerPublicApiService.OrderItemResponse> items, long subtotalPaise, long taxPaise,
                long totalPaise, Instant createdAt, Instant updatedAt, String hotelName, String tableCode,
                String tableLabel, String paymentStatus, String paymentMethod, String receiptNumber,
                Instant receiptCreatedAt) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise, totalPaise,
                    createdAt, updatedAt, hotelName, tableCode, tableLabel, paymentStatus, paymentMethod,
                    receiptNumber, receiptCreatedAt, null, null, null, null, null, null, null, null, null,
                    null, null, null);
        }
    }

}
