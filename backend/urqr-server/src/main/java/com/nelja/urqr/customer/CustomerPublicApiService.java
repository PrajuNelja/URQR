package com.nelja.urqr.customer;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.PublicTableTokenService;
import com.nelja.urqr.auth.security.PublicChairTokenService;
import com.nelja.urqr.common.access.LiveOrderEtaService;
import com.nelja.urqr.common.access.PromoSchedulePricingService;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.HashSet;
import java.util.UUID;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Operations backing the public customer QR endpoints. */
@Service
public class CustomerPublicApiService {

    private static final BigDecimal ONE_HUNDRED = new BigDecimal("100");

    private final JdbcTemplate jdbc;
    private final HotelRepository hotels;
    private final HotelRlsContext rls;
    private final BusinessIdGenerator ids;
    private final PublicTableTokenService tokens;
    private final PublicChairTokenService chairTokens;
    private final ObjectMapper objectMapper;
    private final PublicMenuCacheService publicMenus;
    private final com.nelja.urqr.common.access.HotelEntitlementService entitlements;
    private final LiveOrderEtaService liveOrderEta;
    private final PromoSchedulePricingService promoPricing;

    @Autowired
    public CustomerPublicApiService(JdbcTemplate jdbc, HotelRepository hotels, HotelRlsContext rls,
            BusinessIdGenerator ids, PublicTableTokenService tokens, ObjectMapper objectMapper,
            PublicMenuCacheService publicMenus, PublicChairTokenService chairTokens,
            com.nelja.urqr.common.access.HotelEntitlementService entitlements,
            @Autowired(required = false) LiveOrderEtaService liveOrderEta,
            @Autowired(required = false) PromoSchedulePricingService promoPricing) {
        this.jdbc = jdbc;
        this.hotels = hotels;
        this.rls = rls;
        this.ids = ids;
        this.tokens = tokens;
        this.chairTokens = chairTokens;
        this.objectMapper = objectMapper;
        this.publicMenus = publicMenus;
        this.entitlements = entitlements;
        this.liveOrderEta = liveOrderEta;
        this.promoPricing = promoPricing;
    }

    public CustomerPublicApiService(JdbcTemplate jdbc, HotelRepository hotels, HotelRlsContext rls,
            BusinessIdGenerator ids, PublicTableTokenService tokens, ObjectMapper objectMapper,
            PublicMenuCacheService publicMenus, PublicChairTokenService chairTokens,
            com.nelja.urqr.common.access.HotelEntitlementService entitlements,
            LiveOrderEtaService liveOrderEta) {
        this(jdbc, hotels, rls, ids, tokens, objectMapper, publicMenus, chairTokens, entitlements, liveOrderEta, null);
    }

    public CustomerPublicApiService(JdbcTemplate jdbc, HotelRepository hotels, HotelRlsContext rls,
            BusinessIdGenerator ids, PublicTableTokenService tokens, ObjectMapper objectMapper,
            PublicMenuCacheService publicMenus, PublicChairTokenService chairTokens,
            com.nelja.urqr.common.access.HotelEntitlementService entitlements) {
        this(jdbc, hotels, rls, ids, tokens, objectMapper, publicMenus, chairTokens, entitlements, null, null);
    }

    public CustomerPublicApiService(JdbcTemplate jdbc, HotelRepository hotels, HotelRlsContext rls,
            BusinessIdGenerator ids, PublicTableTokenService tokens, ObjectMapper objectMapper,
            PublicMenuCacheService publicMenus, PublicChairTokenService chairTokens) {
        this(jdbc, hotels, rls, ids, tokens, objectMapper, publicMenus, chairTokens, null, null, null);
    }

    /** Constructor retained for focused service tests that do not start Spring caching. */
    public CustomerPublicApiService(JdbcTemplate jdbc, HotelRepository hotels, HotelRlsContext rls,
            BusinessIdGenerator ids, PublicTableTokenService tokens, ObjectMapper objectMapper) {
        this(jdbc, hotels, rls, ids, tokens, objectMapper,
                new PublicMenuCacheService(jdbc, hotels, rls), null, null, null, null);
    }

    @Transactional(readOnly = true)
    public MenuResponse menu(String hotelCode, String tableCode, String qrToken) {
        PublicTableTokenService.ResolvedTable table = tokens.resolveTable(hotelCode, tableCode, qrToken);
        requireCustomerModule(table.hotelId());
        PublicMenuCacheService.MenuSnapshot menu = publicMenus.forHotel(table.hotelId());
        boolean liveEtaEnabled = liveOrderEta == null
                || liveOrderEta.getHotelEtaConfig(table.hotelId()).liveEtaEnabled();
        boolean combosHappyHourEnabled = promoPricing == null
                || promoPricing.getHotelConfig(table.hotelId()).combosHappyHourEnabled();
        List<PromoSchedulePricingService.CouponSummaryDto> coupons = promoPricing == null
                ? List.of() : promoPricing.listActiveCoupons(table.hotelId());
        return new MenuResponse(menu.hotelName(), table.hotelId(), table.tableCode(), table.tableLabel(),
                menu.categories(), enrichMenuItems(table.hotelId(), menu.items()), null,
                liveEtaEnabled, Instant.now(), combosHappyHourEnabled, coupons);
    }

    private static final SecureRandom CHAIR_SESSION_RANDOM = new SecureRandom();

    /** Returns active unpaid/unvacated orders on a chair, issuing tracking tokens for waiter-placed orders. */
    @Transactional
    public ActiveChairOrdersResponse activeChairOrders(String chairCode, String qrSecret, String chairSessionToken) {
        if (chairTokens == null) {
            throw new IllegalStateException("Chair QR service is not configured");
        }
        PublicChairTokenService.ResolvedChair chair = chairTokens.resolveChair(chairCode, qrSecret);
        requireCustomerModule(chair.hotelId());
        verifyChairSessionAccess(chair.hotelId(), chair.chairId(), chairSessionToken);
        if (!hasChairSessionLock(chair.hotelId(), chair.chairId())
                && isChairAwaitingVacate(chair.hotelId(), chair.chairId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Chair is occupied, please move to another chair");
        }
        return loadActiveChairOrderSummaries(chair.hotelId(), chair.chairId(), chair.chairCode());
    }

    /** Returns active unvacated chair siblings using an already-issued order tracking token. */
    @Transactional
    public ActiveChairOrdersResponse activeChairOrdersByOrder(String orderId, String trackingToken) {
        String hotelId = tokens.verifyOrderTrackingToken(orderId, trackingToken);
        rls.bindHotel(hotelId);
        List<ChairOrderScope> scopes = jdbc.query("""
                SELECT o.chair_id, c.chair_code, o.status, o.vacated_at
                  FROM pos_order o
                  LEFT JOIN dining_chair c ON c.hotel_id = o.hotel_id AND c.id = o.chair_id
                 WHERE o.hotel_id = ? AND o.id = ?
                   AND (o.order_source = 'QR_CUSTOMER' OR o.chair_id IS NOT NULL)
                """, (rs, rowNum) -> new ChairOrderScope(
                rs.getString("chair_id"),
                rs.getString("chair_code"),
                rs.getString("status"),
                rs.getTimestamp("vacated_at")), hotelId, orderId);
        if (scopes.isEmpty()) {
            throw notFound();
        }
        ChairOrderScope scope = scopes.getFirst();
        if (scope.chairId() == null || scope.chairCode() == null
                || "CANCELLED".equalsIgnoreCase(scope.status())
                || scope.vacatedAt() != null) {
            return new ActiveChairOrdersResponse(hotelId, scope.chairCode() == null ? "" : scope.chairCode(), List.of());
        }
        return loadActiveChairOrderSummaries(hotelId, scope.chairId(), scope.chairCode());
    }

    private ActiveChairOrdersResponse loadActiveChairOrderSummaries(String hotelId, String chairId, String chairCode) {
        List<ChairActiveOrderRow> rows = jdbc.query("""
                SELECT o.id, o.order_number, o.order_source, o.status, o.kitchen_status,
                       o.payment_status, o.created_at, o.tracking_token_hash
                  FROM pos_order o
                 WHERE o.hotel_id = ? AND o.chair_id = ?
                   AND o.status <> 'CANCELLED'
                   AND o.vacated_at IS NULL
                   AND o.order_source IN ('QR_CUSTOMER', 'WAITER', 'POS')
                 ORDER BY o.created_at ASC, o.id ASC
                """, (rs, rowNum) -> new ChairActiveOrderRow(
                rs.getString("id"),
                rs.getString("order_number"),
                rs.getString("order_source"),
                rs.getString("status"),
                rs.getString("kitchen_status"),
                rs.getString("payment_status"),
                rs.getTimestamp("created_at").toInstant(),
                rs.getString("tracking_token_hash")),
                hotelId, chairId);

        List<ActiveChairOrderSummary> result = new ArrayList<>(rows.size());
        for (ChairActiveOrderRow row : rows) {
            String trackingToken = null;
            if (!"QR_CUSTOMER".equals(row.orderSource())) {
                trackingToken = ensureWaiterOrderTrackingToken(hotelId, row);
            }
            result.add(new ActiveChairOrderSummary(
                    row.orderId(),
                    row.orderNumber(),
                    row.orderSource(),
                    row.status(),
                    row.kitchenStatus(),
                    row.paymentStatus(),
                    row.createdAt(),
                    trackingToken));
        }
        return new ActiveChairOrdersResponse(hotelId, chairCode, result);
    }

    private record ChairOrderScope(String chairId, String chairCode, String status, java.sql.Timestamp vacatedAt) {}

    private boolean hasChairSessionLock(String hotelId, String chairId) {
        List<String> hashes = jdbc.query("""
                SELECT active_session_token_hash FROM dining_chair
                 WHERE hotel_id = ? AND id = ?
                """, (rs, rowNum) -> rs.getString("active_session_token_hash"), hotelId, chairId);
        return !hashes.isEmpty() && hashes.getFirst() != null;
    }

    private String ensureWaiterOrderTrackingToken(String hotelId, ChairActiveOrderRow row) {
        Instant deterministicIssuedAt = row.createdAt().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        String tokenId = "chair:" + row.orderId();
        String candidate = tokens.issueTrackingToken(hotelId, row.orderId(), deterministicIssuedAt, tokenId);
        if (tokens.isValidTrackingToken(candidate, hotelId, row.orderId())) {
            return candidate;
        }
        Instant currentBucket = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.HOURS);
        return tokens.issueTrackingToken(hotelId, row.orderId(), currentBucket, tokenId);
    }

    @Transactional(readOnly = true)
    public ChairMenuResponse chairMenu(String chairCode, String qrSecret) {
        return chairMenu(chairCode, qrSecret, null);
    }

    @Transactional(readOnly = true)
    public ChairMenuResponse chairMenu(String chairCode, String qrSecret, String chairSessionToken) {
        if (chairTokens == null) throw new IllegalStateException("Public chair ordering is not configured");
        PublicChairTokenService.ResolvedChair chair = chairTokens.resolveChair(chairCode, qrSecret);
        requireCustomerModule(chair.hotelId());
        verifyChairSessionAccess(chair.hotelId(), chair.chairId(), chairSessionToken);
        PublicMenuCacheService.MenuSnapshot menu = publicMenus.forHotel(chair.hotelId());
        boolean vacatePending = isChairAwaitingVacate(chair.hotelId(), chair.chairId());
        boolean liveEtaEnabled = liveOrderEta == null
                || liveOrderEta.getHotelEtaConfig(chair.hotelId()).liveEtaEnabled();
        boolean combosHappyHourEnabled = promoPricing == null
                || promoPricing.getHotelConfig(chair.hotelId()).combosHappyHourEnabled();
        List<PromoSchedulePricingService.CouponSummaryDto> coupons = promoPricing == null
                ? List.of() : promoPricing.listActiveCoupons(chair.hotelId());
        return new ChairMenuResponse(menu.hotelName(), chair.hotelId(), chair.chairCode(),
                menu.categories(), enrichMenuItems(chair.hotelId(), menu.items()), vacatePending,
                liveEtaEnabled, Instant.now(), combosHappyHourEnabled, coupons);
    }

    private List<MenuItemResponse> enrichMenuItems(String hotelId, List<MenuItemResponse> items) {
        if (items == null || items.isEmpty()) {
            return items;
        }
        Map<String, LiveOrderEtaService.MenuItemEtaInfo> previews = Map.of();
        if (liveOrderEta != null) {
            List<LiveOrderEtaService.MenuItemPreviewRequest> requests = items.stream()
                    .map(i -> new LiveOrderEtaService.MenuItemPreviewRequest(i.id(), i.kitchenStation()))
                    .toList();
            previews = liveOrderEta.previewMenuItems(hotelId, requests);
        }
        Map<String, PromoSchedulePricingService.ItemPromoEvaluation> promoByItem = Map.of();
        if (promoPricing != null) {
            List<PromoSchedulePricingService.CatalogItemInput> activeInputs = promoPricing.loadActiveHotelItems(hotelId);
            List<PromoSchedulePricingService.CatalogItemInput> inputs = !activeInputs.isEmpty()
                    ? activeInputs
                    : items.stream()
                            .map(i -> new PromoSchedulePricingService.CatalogItemInput(
                                    i.id(), i.categoryId(), i.name(),
                                    BigDecimal.valueOf(i.pricePaise(), 2), i.available(),
                                    BigDecimal.ZERO, i.cgstRate(), i.sgstRate(), BigDecimal.ZERO,
                                    i.kitchenStation()))
                            .toList();
            promoByItem = promoPricing.evaluateCatalog(hotelId, inputs);
        }
        final Map<String, LiveOrderEtaService.MenuItemEtaInfo> etaMap = previews;
        final Map<String, PromoSchedulePricingService.ItemPromoEvaluation> promoMap = promoByItem;
        return items.stream().map(item -> {
            LiveOrderEtaService.MenuItemEtaInfo info = etaMap.get(item.id());
            PromoSchedulePricingService.ItemPromoEvaluation promo = promoMap.get(item.id());
            Integer prepMin = info == null ? item.prepTimeMinutes() : info.prepTimeMinutes();
            Integer etaMin = info == null ? item.etaMinMinutes() : info.etaMinMinutes();
            Integer etaMax = info == null ? item.etaMaxMinutes() : info.etaMaxMinutes();
            // Scenario 3.15: roll up combo prep ETA from active child components if combo parent has no explicit prep time
            if (promo != null && promo.isCombo() && promo.comboComponents() != null && !promo.comboComponents().isEmpty()
                    && liveOrderEta != null) {
                int maxChildMin = 0;
                int maxChildMax = 0;
                int maxChildPrep = prepMin == null ? 0 : prepMin;
                for (PromoSchedulePricingService.ComboComponentPreview child : promo.comboComponents()) {
                    LiveOrderEtaService.MenuItemEtaInfo childEta = etaMap.get(child.menuItemId());
                    if (childEta != null) {
                        if (childEta.prepTimeMinutes() > 0) {
                            maxChildPrep = Math.max(maxChildPrep, childEta.prepTimeMinutes());
                        }
                        if (childEta.etaMinMinutes() > 0) {
                            maxChildMin = Math.max(maxChildMin, childEta.etaMinMinutes());
                        }
                        if (childEta.etaMaxMinutes() > 0) {
                            maxChildMax = Math.max(maxChildMax, childEta.etaMaxMinutes());
                        }
                    }
                }
                if (maxChildPrep > 0) prepMin = maxChildPrep;
                if (maxChildMin > 0) etaMin = maxChildMin;
                if (maxChildMax > 0) etaMax = maxChildMax;
            }
            return new MenuItemResponse(
                    item.id(), item.categoryId(), item.name(), item.pricePaise(), item.cgstRate(), item.sgstRate(),
                    item.available(), item.veg(), item.description(), item.imageUrl(), item.addons(), item.dietaryType(),
                    info == null ? item.kitchenStation() : info.kitchenStation(),
                    info == null ? item.stationLabel() : info.stationLabel(),
                    prepMin, etaMin, etaMax, promo);
        }).toList();
    }

    @Transactional
    public OrderCreatedResponse createOrder(String hotelCode, String tableCode, String qrToken,
            String idempotencyKey, CreateOrderRequest request) {
        validateCreateRequest(idempotencyKey, request);
        PublicTableTokenService.ResolvedTable table = tokens.resolveTable(hotelCode, tableCode, qrToken);
        return createOrderFor(table.hotelId(), table.tableId(), null, null, table.tableCode(),
                idempotencyKey, request, null);
    }

    @Transactional
    public OrderCreatedResponse createChairOrder(String chairCode, String qrSecret,
            String idempotencyKey, CreateOrderRequest request) {
        return createChairOrder(chairCode, qrSecret, idempotencyKey, request, null);
    }

    @Transactional
    public OrderCreatedResponse createChairOrder(String chairCode, String qrSecret,
            String idempotencyKey, CreateOrderRequest request, String chairSessionToken) {
        validateCreateRequest(idempotencyKey, request);
        if (chairTokens == null) throw new IllegalStateException("Public chair ordering is not configured");
        PublicChairTokenService.ResolvedChair chair = chairTokens.resolveChair(chairCode, qrSecret);
        return createOrderFor(chair.hotelId(), null, chair.chairId(), chair.chairCode(),
                null, idempotencyKey, request, chairSessionToken);
    }

    private OrderCreatedResponse createOrderFor(String hotelId, String tableId, String chairId,
            String chairCode, String tableCode, String idempotencyKey, CreateOrderRequest request,
            String chairSessionToken) {
        requireCustomerModule(hotelId);
        Hotel hotel = activeHotel(hotelId);
        rls.bindHotel(hotel.getId());
        if (chairId != null && isChairAwaitingVacate(hotel.getId(), chairId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Chair is occupied, please move to another chair");
        }
        String issuedChairSessionToken = chairId == null
                ? null
                : acquireOrVerifyChairSessionLock(hotel.getId(), chairId, chairSessionToken);
        String keyHash = sha256(idempotencyKey.trim());
        String requestHash = hashRequest(request);

        ExistingOrder previous = findByIdempotency(hotel.getId(), tableId, chairId, keyHash);
        if (previous != null) {
            if (!MessageDigest.isEqual(previous.requestHash().getBytes(StandardCharsets.US_ASCII),
                    requestHash.getBytes(StandardCharsets.US_ASCII))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Idempotency-Key was already used with a different customer order");
            }
            String trackingToken = tokens.issueTrackingToken(hotel.getId(), previous.id(),
                    previous.createdAt(), keyHash);
            if (!tokens.matchesTrackingTokenHash(trackingToken, previous.trackingTokenHash())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "The stored customer order token cannot be replayed");
            }
            return new OrderCreatedResponse(previous.id(), previous.orderNumber(), trackingToken,
                    "QUEUED", toPaise(previous.subtotal()), toPaise(previous.taxTotal()),
                    toPaise(previous.total()), previous.createdAt(), chairCode, issuedChairSessionToken);
        }

        List<String> uniqueItemIds = request.items().stream().map(OrderLineRequest::menuItemId)
                .distinct().toList();
        Map<String, MenuItem> menu = lockSellableItems(hotel.getId(), uniqueItemIds);
        if (menu.size() != uniqueItemIds.size()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "One or more menu items are not available at this table");
        }
        if (menu.values().stream().anyMatch(item -> !item.available())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "One or more menu items are currently unavailable");
        }
        Map<String, List<ConfiguredAddon>> configuredAddons = loadConfiguredAddons(hotel.getId(), uniqueItemIds);

        List<CalculatedLine> lines = new ArrayList<>();
        BigDecimal subtotal = BigDecimal.ZERO.setScale(2);
        BigDecimal discountTotal = BigDecimal.ZERO.setScale(2);
        BigDecimal taxTotal = BigDecimal.ZERO.setScale(2);
        BigDecimal grandTotal = BigDecimal.ZERO.setScale(2);
        String appliedCouponCode = null;
        if (promoPricing != null) {
            List<PromoSchedulePricingService.OrderLinePricingRequest> pricingReqs = new ArrayList<>(request.items().size());
            Map<Integer, List<AddonSelection>> addonsByIndex = new HashMap<>();
            for (int idx = 0; idx < request.items().size(); idx++) {
                OrderLineRequest input = request.items().get(idx);
                MenuItem item = menu.get(input.menuItemId());
                List<AddonSelection> selectedAddons = resolveAddons(item.id(), input.addons(), configuredAddons);
                addonsByIndex.put(idx, selectedAddons);
                long addonUnitDeltaPaise = selectedAddons.stream()
                        .map(AddonSelection::priceDelta)
                        .mapToLong(CustomerPublicApiService::toPaise)
                        .sum();
                List<String> addonNames = selectedAddons.stream().map(AddonSelection::name).toList();
                pricingReqs.add(new PromoSchedulePricingService.OrderLinePricingRequest(
                        item.id(), input.quantity(), addonUnitDeltaPaise, addonNames, input.notes(),
                        input.comboSelections(), input.expectedUnitPricePaise()));
            }
            List<PromoSchedulePricingService.CatalogItemInput> activeHotelItems = promoPricing.loadActiveHotelItems(hotel.getId());
            if (activeHotelItems.isEmpty()) {
                activeHotelItems = menu.values().stream()
                        .map(mi -> new PromoSchedulePricingService.CatalogItemInput(
                                mi.id(), mi.categoryId(), mi.name(), mi.price(), mi.available(),
                                mi.discountPercent(), mi.cgstRate(), mi.sgstRate(), mi.vatRate(), "ALL"))
                        .toList();
            }
            PromoSchedulePricingService.OrderPricingResult priced = promoPricing.priceOrder(
                    hotel.getId(), pricingReqs, activeHotelItems, request.couponCode(), true);
            for (int idx = 0; idx < priced.lines().size(); idx++) {
                PromoSchedulePricingService.FinalLineResult res = priced.lines().get(idx);
                MenuItem item = menu.get(res.item().id());
                List<AddonSelection> selectedAddons = addonsByIndex.getOrDefault(idx, List.of());
                BigDecimal lineTax = res.cgst().add(res.sgst()).add(res.vat());
                lines.add(new CalculatedLine(
                        item, res.quantity(), clean(res.request().notes()),
                        res.buildStoredAddons(), selectedAddons,
                        res.unitPriceSnapshot(),
                        res.gross(), res.discount(), res.cgst(), res.sgst(), res.vat(), lineTax, res.total()));
            }
            subtotal = priced.grossSubtotal();
            discountTotal = priced.totalDiscount();
            taxTotal = priced.totalTax();
            grandTotal = priced.grandTotal();
            appliedCouponCode = priced.appliedCouponCode();
        } else {
            for (OrderLineRequest input : request.items()) {
                MenuItem item = menu.get(input.menuItemId());
                List<AddonSelection> selectedAddons = resolveAddons(item.id(), input.addons(), configuredAddons);
                CalculatedLine line = calculate(item, input.quantity(), input.notes(), selectedAddons);
                lines.add(line);
                subtotal = subtotal.add(line.gross());
                discountTotal = discountTotal.add(line.discount());
                taxTotal = taxTotal.add(line.tax());
                grandTotal = grandTotal.add(line.total());
            }
        }
        if (grandTotal.precision() > 12) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Order total exceeds supported amount");
        }
        String initialPaymentStatus = grandTotal.signum() == 0 ? "PAID" : "UNPAID";

        String orderId = ids.nextOrderId(hotel.getId());
        String orderNumber = "ORD-" + orderId;
        Instant createdAt = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        String trackingToken = tokens.issueTrackingToken(hotel.getId(), orderId, createdAt, keyHash);
        String tokenHash = tokens.hashTrackingToken(trackingToken);
        try {
            jdbc.update("""
                    INSERT INTO pos_order
                      (id, hotel_id, order_number, status, payment_status, subtotal, discount_total,
                       tax_total, grand_total, created_by, created_at, updated_at, refund_status,
                       refunded_amount, kitchen_status, kitchen_updated_at, order_source,
                       table_id, chair_id, customer_name, customer_phone, tracking_token_hash,
                       idempotency_key_hash, idempotency_request_hash)
                    VALUES (?, ?, ?, 'OPEN', ?, ?, ?, ?, ?, NULL, ?, ?, 'NONE', 0,
                            'QUEUED', ?, 'QR_CUSTOMER', ?, ?, ?, ?, ?, ?, ?)
                    """, orderId, hotel.getId(), orderNumber, initialPaymentStatus, subtotal, discountTotal, taxTotal, grandTotal,
                    Timestamp.from(createdAt), Timestamp.from(createdAt), Timestamp.from(createdAt), tableId, chairId,
                    clean(request.customerName()), clean(request.customerPhone()), tokenHash, keyHash, requestHash);
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Another order with this Idempotency-Key is being processed", exception);
        }
        if (appliedCouponCode != null && !appliedCouponCode.isBlank()) {
            enqueue(hotel.getId(), orderId, "ORDER_UPDATED", Map.of(
                    "orderId", orderId, "couponCode", appliedCouponCode, "discountTotal", discountTotal));
        }

        List<Map<String, Object>> eventItems = lines.stream().map(line -> {
            Map<String, Object> eventItem = new LinkedHashMap<>();
            eventItem.put("menuItemId", line.item().id());
            eventItem.put("name", line.item().name());
            eventItem.put("quantity", line.quantity());
            eventItem.put("notes", line.notes());
            eventItem.put("addons", line.addons());
            eventItem.put("lineTotal", line.total());
            return eventItem;
        }).toList();
        enqueue(hotel.getId(), orderId, "ORDER_CREATED", Map.of("orderId", orderId,
                "orderNumber", orderNumber, "grandTotal", grandTotal, "currency", hotel.getCurrencyCode(),
                "itemCount", lines.size(), "customerOrder", true,
                "chairCode", chairCode == null ? "" : chairCode));
        Map<String, Object> kitchenPayload = new LinkedHashMap<>();
        kitchenPayload.put("orderId", orderId);
        kitchenPayload.put("orderNumber", orderNumber);
        kitchenPayload.put("kitchenStatus", "QUEUED");
        kitchenPayload.put("createdAt", createdAt.toString());
        if (tableCode != null) kitchenPayload.put("tableCode", tableCode);
        if (chairCode != null) kitchenPayload.put("chairCode", chairCode);
        kitchenPayload.put("items", eventItems);
        enqueue(hotel.getId(), orderId, "KITCHEN_ORDER_CREATED", kitchenPayload);
        enqueue(hotel.getId(), orderId, "CUSTOMER_ORDER_CREATED", Map.of("orderId", orderId,
                "orderNumber", orderNumber, "status", "QUEUED", "kitchenStatus", "QUEUED",
                "subtotalPaise", toPaise(subtotal), "taxPaise", toPaise(taxTotal),
                "totalPaise", toPaise(grandTotal), "createdAt", createdAt.toString(),
                "chairCode", chairCode == null ? "" : chairCode));

        for (CalculatedLine line : lines) insertOrderLine(orderId, hotel.getId(), line);
        if (grandTotal.signum() == 0) {
            insertZeroTotalReceipt(hotel, orderId, orderNumber, chairCode, tableCode,
                    lines, subtotal, discountTotal, taxTotal, grandTotal, createdAt);
        }
        if (liveOrderEta != null) {
            liveOrderEta.onOrderCreated(hotel.getId(), orderId);
        }
        return new OrderCreatedResponse(orderId, orderNumber, trackingToken, "QUEUED",
                toPaise(subtotal), toPaise(taxTotal), toPaise(grandTotal), createdAt, chairCode,
                issuedChairSessionToken);
    }

    private void requireCustomerModule(String hotelId) {
        if (entitlements != null) {
            entitlements.requireModule(hotelId, com.nelja.urqr.common.access.HotelModule.CUSTOMER_QR);
        }
    }

    @Transactional(readOnly = true)
    public OrderStatusResponse orderStatus(String orderId, String trackingToken) {
        String hotelId = tokens.verifyOrderTrackingToken(orderId, trackingToken);
        CustomerOrder order = findCustomerOrder(hotelId, orderId);
        String status = customerVisibleStatus(order.orderStatus(), order.kitchenStatus());
        record OrderItemTaxRow(OrderItemResponse item, BigDecimal cgst, BigDecimal sgst, BigDecimal vat,
                BigDecimal discount, String kitchenStation) {}
        List<OrderItemTaxRow> rows = jdbc.query("""
                SELECT order_item.id AS id, order_item.menu_item_id, order_item.name_snapshot,
                       order_item.price_snapshot, order_item.quantity, order_item.customer_note,
                       order_item.kitchen_status, order_item.kitchen_updated_at,
                       order_item.line_total, order_item.addons::text AS addons,
                       tax_cgst, tax_sgst, tax_vat, discount_amount, menu.image_url AS image_url,
                       menu.kitchen_station AS kitchen_station
                  FROM order_item
                  LEFT JOIN menu_item menu
                    ON menu.hotel_id = order_item.hotel_id AND menu.id = order_item.menu_item_id
                 WHERE order_item.hotel_id = ? AND order_item.order_id = ?
                 ORDER BY order_item.id
                """, (rs, row) -> {
            BigDecimal cgst = nonNullAmount(rs.getBigDecimal("tax_cgst"));
            BigDecimal sgst = nonNullAmount(rs.getBigDecimal("tax_sgst"));
            BigDecimal vat = nonNullAmount(rs.getBigDecimal("tax_vat"));
            BigDecimal discount = nonNullAmount(rs.getBigDecimal("discount_amount"));
            long lineCgstPaise = toPaise(cgst);
            long lineSgstPaise = toPaise(sgst);
            long lineVatPaise = toPaise(vat);
            long lineDiscountPaise = toPaise(discount);
            long lineTotalPaise = toPaise(rs.getBigDecimal("line_total"));
            long preTaxTotalPaise = Math.max(0L, lineTotalPaise - lineCgstPaise - lineSgstPaise - lineVatPaise);
            return new OrderItemTaxRow(
                    new OrderItemResponse(rs.getString("id"), rs.getString("menu_item_id"),
                            rs.getString("name_snapshot"), rs.getInt("quantity"),
                            toPaise(rs.getBigDecimal("price_snapshot")), lineTotalPaise,
                            rs.getString("customer_note"), readAddons(rs.getString("addons")),
                            rs.getString("kitchen_status"),
                            rs.getTimestamp("kitchen_updated_at") == null
                                    ? null : rs.getTimestamp("kitchen_updated_at").toInstant(),
                            preTaxTotalPaise, lineDiscountPaise, lineCgstPaise, lineSgstPaise, lineVatPaise,
                            rs.getString("image_url")),
                    cgst, sgst, vat, discount, rs.getString("kitchen_station"));
        }, hotelId, orderId);
        List<OrderItemResponse> items = new ArrayList<>(rows.size());
        BigDecimal cgstTotal = BigDecimal.ZERO;
        BigDecimal sgstTotal = BigDecimal.ZERO;
        BigDecimal vatTotal = BigDecimal.ZERO;
        BigDecimal discountTotal = BigDecimal.ZERO;
        for (OrderItemTaxRow r : rows) {
            items.add(r.item());
            if ("CANCELLED".equals(r.item().kitchenStatus())) continue;
            cgstTotal = cgstTotal.add(r.cgst());
            sgstTotal = sgstTotal.add(r.sgst());
            vatTotal = vatTotal.add(r.vat());
            discountTotal = discountTotal.add(r.discount());
        }
        Instant serverNow = Instant.now();
        LiveOrderEtaService.OrderEtaSummary etaSummary = null;
        if (liveOrderEta != null) {
            List<LiveOrderEtaService.OrderItemEtaInput> etaInputs = rows.stream()
                    .map(r -> new LiveOrderEtaService.OrderItemEtaInput(
                            r.item().id(),
                            r.item().menuItemId(),
                            r.kitchenStation(),
                            r.item().kitchenStatus(),
                            r.item().quantity(),
                            r.item().kitchenUpdatedAt()))
                    .toList();
            etaSummary = liveOrderEta.computeOrderEta(
                    hotelId, orderId, order.orderType(), order.createdAt(), serverNow, etaInputs);
            Map<String, LiveOrderEtaService.OrderItemEtaInfo> etaById = new HashMap<>();
            for (var info : etaSummary.items()) {
                if (info.itemId() != null) etaById.put(info.itemId(), info);
            }
            items = items.stream().map(it -> {
                var info = it.id() == null ? null : etaById.get(it.id());
                if (info == null) return it;
                return new OrderItemResponse(
                        it.id(), it.menuItemId(), it.name(), it.quantity(), it.unitPricePaise(),
                        it.lineTotalPaise(), it.notes(), it.addons(), it.kitchenStatus(), it.kitchenUpdatedAt(),
                        it.preTaxTotalPaise(), it.discountPaise(), it.cgstPaise(), it.sgstPaise(),
                        it.vatPaise(), it.imageUrl(),
                        info.kitchenStation(), info.stationLabel(), info.basePrepMinutes(),
                        info.etaStatus(), info.etaMinMinutes(), info.etaMaxMinutes(), info.etaLabel(),
                        info.overdue());
            }).toList();
        }
        Hotel hotel = activeHotel(hotelId);
        Map<String, Object> receiptDetails = hotel.getReceiptDetails();
        OrderFeedbackRow feedback = loadOrderFeedback(hotelId, orderId);
        return new OrderStatusResponse(order.id(), order.orderNumber(), status, status, items,
                toPaise(order.subtotal()), toPaise(order.taxTotal()), toPaise(order.total()),
                order.createdAt(), order.updatedAt(), hotel.getName(),
                order.tableCode(), order.tableLabel(),
                toPaise(cgstTotal), toPaise(sgstTotal), toPaise(vatTotal), toPaise(discountTotal),
                cleanDetail(receiptDetails.get("gstin")),
                cleanDetail(receiptDetails.get("address")),
                cleanDetail(receiptDetails.get("phone")), order.chairCode(),
                feedback == null ? null : feedback.rating(),
                feedback == null ? List.of() : feedback.tags(),
                feedback == null ? null : feedback.createdAt(),
                cleanDetail(receiptDetails.get("receiptHeader")),
                cleanDetail(receiptDetails.get("receiptFooter")),
                boolDetail(receiptDetails.get("selfCheckoutEnabled")),
                boolDetail(receiptDetails.get("payAtCounterEnabled")),
                etaSummary == null ? Boolean.TRUE : etaSummary.liveEtaEnabled(),
                serverNow,
                etaSummary == null ? null : etaSummary.etaStatus(),
                etaSummary == null ? null : etaSummary.etaMinMinutes(),
                etaSummary == null ? null : etaSummary.etaMaxMinutes(),
                etaSummary == null ? null : etaSummary.etaLabel(),
                etaSummary != null && etaSummary.overdue(),
                etaSummary == null ? List.of() : etaSummary.stationProgress());
    }

    private OrderFeedbackRow loadOrderFeedback(String hotelId, String orderId) {
        List<OrderFeedbackRow> rows = jdbc.query("""
                SELECT rating, tags::text AS tags, created_at
                  FROM order_feedback
                 WHERE hotel_id = ? AND order_id = ?
                 LIMIT 1
                """, (rs, rowNum) -> new OrderFeedbackRow(
                        rs.getInt("rating"),
                        readAddons(rs.getString("tags")),
                        rs.getTimestamp("created_at") == null ? null : rs.getTimestamp("created_at").toInstant()),
                hotelId, orderId);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private static BigDecimal nonNullAmount(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value;
    }

    private static String cleanDetail(Object value) {
        if (value == null) return null;
        String text = value.toString().trim();
        return text.isEmpty() ? null : text;
    }

    private static Boolean boolDetail(Object value) {
        return value instanceof Boolean b ? b : null;
    }

    private Hotel activeHotel(String hotelCode) {
        if (hotelCode == null || hotelCode.isBlank() || hotelCode.length() > 64) throw notFound();
        return hotels.findByIdAndStatus(hotelCode, "ACTIVE").orElseThrow(CustomerPublicApiService::notFound);
    }

    private Map<String, MenuItem> lockSellableItems(String hotelId, Collection<String> itemIds) {
        if (itemIds.isEmpty()) return Map.of();
        String placeholders = String.join(",", java.util.Collections.nCopies(itemIds.size(), "?"));
        List<Object> parameters = new ArrayList<>();
        parameters.add(hotelId);
        parameters.addAll(itemIds);
        List<MenuItem> rows = jdbc.query("""
                SELECT i.id, i.category_id, i.name, i.price, i.available, i.discount_percent,
                       i.cgst_rate, i.sgst_rate, i.vat_rate
                  FROM menu_item i
                  JOIN menu_category c ON c.hotel_id = i.hotel_id AND c.id = i.category_id
                 WHERE i.hotel_id = ? AND i.id IN (%s) AND i.active = TRUE AND c.active = TRUE
                 ORDER BY i.id
                 FOR UPDATE OF i, c
                """.formatted(placeholders), (rs, row) -> new MenuItem(rs.getString("id"),
                rs.getString("category_id"), rs.getString("name"), rs.getBigDecimal("price"),
                rs.getBoolean("available"), false, null, rs.getBigDecimal("cgst_rate"),
                rs.getBigDecimal("sgst_rate"), rs.getBigDecimal("vat_rate"),
                rs.getBigDecimal("discount_percent")), parameters.toArray());
        Map<String, MenuItem> byId = new HashMap<>();
        rows.forEach(item -> byId.put(item.id(), item));
        return byId;
    }

    private Map<String, List<ConfiguredAddon>> loadConfiguredAddons(String hotelId, Collection<String> itemIds) {
        if (itemIds.isEmpty()) return Map.of();
        String placeholders = String.join(",", java.util.Collections.nCopies(itemIds.size(), "?"));
        List<Object> parameters = new ArrayList<>();
        parameters.add(hotelId);
        parameters.addAll(itemIds);
        Map<String, List<ConfiguredAddon>> byItem = new HashMap<>();
        jdbc.query("""
                SELECT menu_item_id, id, name, price_delta, active, available
                  FROM menu_item_addon
                 WHERE hotel_id = ? AND menu_item_id IN (%s)
                 ORDER BY menu_item_id, active DESC, available DESC, sort_order, id
                """.formatted(placeholders), (rs, row) -> {
            String itemId = rs.getString("menu_item_id");
            byItem.computeIfAbsent(itemId, ignored -> new ArrayList<>()).add(new ConfiguredAddon(
                    rs.getObject("id", UUID.class), rs.getString("name"), rs.getBigDecimal("price_delta"),
                    rs.getBoolean("active"), rs.getBoolean("available")));
            return itemId;
        }, parameters.toArray());
        return byItem;
    }

    private static List<AddonSelection> resolveAddons(String menuItemId, List<String> requested,
            Map<String, List<ConfiguredAddon>> configuredAddons) {
        if (requested == null || requested.isEmpty()) return List.of();
        List<ConfiguredAddon> configured = configuredAddons.get(menuItemId);
        Set<String> selected = new HashSet<>();
        List<AddonSelection> resolved = new ArrayList<>(requested.size());
        for (String raw : requested) {
            String value = raw.trim();
            if (configured == null || configured.isEmpty()) {
                String key = value.toLowerCase(Locale.ROOT);
                if (!selected.add(key)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "An add-on may be selected only once per item");
                }
                // Preserve the old free-text preference contract for items that have never had configured add-ons.
                resolved.add(new AddonSelection(null, value, BigDecimal.ZERO.setScale(2)));
                continue;
            }

            ConfiguredAddon option = findById(configured, value);
            if (option == null) {
                option = configured.stream().filter(ConfiguredAddon::active)
                        .filter(ConfiguredAddon::available)
                        .filter(candidate -> candidate.name().equalsIgnoreCase(value))
                        .findFirst().orElse(null);
            }
            if (option == null || !option.active() || !option.available()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "One or more selected add-ons are not available for this menu item");
            }
            if (!selected.add(option.id().toString())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "An add-on may be selected only once per item");
            }
            resolved.add(new AddonSelection(option.id(), option.name(), option.priceDelta()));
        }
        return List.copyOf(resolved);
    }

    private static ConfiguredAddon findById(List<ConfiguredAddon> configured, String value) {
        try {
            UUID id = UUID.fromString(value);
            return configured.stream().filter(candidate -> candidate.id().equals(id)).findFirst().orElse(null);
        } catch (IllegalArgumentException notAnId) {
            return null;
        }
    }

    private ExistingOrder findByIdempotency(String hotelId, String tableId, String chairId, String keyHash) {
        List<ExistingOrder> rows = jdbc.query("""
                SELECT id, order_number, created_at, subtotal, tax_total, grand_total,
                       tracking_token_hash, idempotency_request_hash
                  FROM pos_order
                 WHERE hotel_id = ? AND idempotency_key_hash = ?
                   AND ((? IS NULL AND chair_id IS NULL AND table_id = ?)
                        OR (? IS NOT NULL AND chair_id = ?))
                   AND order_source = 'QR_CUSTOMER'
                """, (rs, row) -> new ExistingOrder(rs.getString("id"), rs.getString("order_number"),
                rs.getTimestamp("created_at").toInstant(), rs.getBigDecimal("subtotal"),
                rs.getBigDecimal("tax_total"), rs.getBigDecimal("grand_total"),
                rs.getString("tracking_token_hash"), rs.getString("idempotency_request_hash")),
                hotelId, keyHash, chairId, tableId, chairId, chairId);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private CustomerOrder findCustomerOrder(String hotelId, String orderId) {
        List<CustomerOrder> rows = jdbc.query("""
                SELECT o.id, o.order_number, o.status, o.kitchen_status, o.subtotal, o.tax_total,
                       o.grand_total, o.tracking_token_hash, o.created_at, o.updated_at,
                       t.table_code, t.label AS table_label, c.chair_code, o.order_type
                  FROM pos_order o
                  LEFT JOIN dining_table t ON t.hotel_id = o.hotel_id AND t.id = o.table_id
                  LEFT JOIN dining_chair c ON c.hotel_id = o.hotel_id AND c.id = o.chair_id
                 WHERE o.id = ? AND o.hotel_id = ? AND (o.order_source = 'QR_CUSTOMER' OR o.chair_id IS NOT NULL)
                """, (rs, row) -> new CustomerOrder(rs.getString("id"), rs.getString("order_number"),
                rs.getString("status"), rs.getString("kitchen_status"), rs.getBigDecimal("subtotal"),
                rs.getBigDecimal("tax_total"), rs.getBigDecimal("grand_total"),
                rs.getString("tracking_token_hash"), rs.getTimestamp("created_at").toInstant(),
                rs.getTimestamp("updated_at").toInstant(), rs.getString("table_code"),
                rs.getString("table_label"), rs.getString("chair_code"), rs.getString("order_type")),
                orderId, hotelId);
        return rows.stream().findFirst().orElseThrow(CustomerPublicApiService::notFound);
    }

    private void insertOrderLine(String orderId, String hotelId, CalculatedLine line) {
        try {
            String orderItemId = ids.nextOrderItemId(orderId);
            jdbc.update("""
                    INSERT INTO order_item
                      (id, hotel_id, order_id, menu_item_id, name_snapshot, price_snapshot, quantity,
                       discount_amount, tax_cgst, tax_sgst, tax_vat, line_total, created_at,
                       customer_note, addons)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp(), ?, ?::jsonb)
                    """, orderItemId, hotelId, orderId, line.item().id(), line.item().name(),
                    line.unitPriceSnapshot() != null ? line.unitPriceSnapshot() : line.item().price(),
                    line.quantity(), line.discount(), line.cgst(), line.sgst(), line.vat(),
                    line.total(), clean(line.notes()), objectMapper.writeValueAsString(
                            line.addons() == null ? List.of() : line.addons()));
            for (AddonSelection addon : line.addonSelections()) {
                jdbc.update("""
                        INSERT INTO order_item_addon
                          (id, hotel_id, order_item_id, menu_item_addon_id, name_snapshot,
                           unit_price_snapshot, quantity)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """, UUID.randomUUID(), hotelId, orderItemId, addon.id(), addon.name(),
                        addon.priceDelta(), line.quantity());
            }
        } catch (JsonProcessingException exception) {
            throw new IllegalArgumentException("Customer order add-ons could not be serialized", exception);
        }
    }

    private void insertZeroTotalReceipt(Hotel hotel, String orderId, String orderNumber,
            String chairCode, String tableCode, List<CalculatedLine> lines,
            BigDecimal subtotal, BigDecimal discountTotal, BigDecimal taxTotal,
            BigDecimal grandTotal, Instant paidAt) {
        try {
            String receiptId = ids.nextOrderItemId(orderId).replace("OI", "RCP");
            Map<String, Object> snapshot = new LinkedHashMap<>();
            snapshot.put("hotelName", hotel.getName());
            snapshot.put("currency", hotel.getCurrencyCode());
            snapshot.put("receiptDetails", hotel.getReceiptDetails());
            snapshot.put("orderNumber", orderNumber);
            snapshot.put("billNumber", "BILL-" + orderNumber.replaceFirst("^ORD-", ""));
            snapshot.put("orderType", (chairCode != null || tableCode != null) ? "DINE_IN" : "TAKEAWAY");
            if (chairCode != null) snapshot.put("chairCode", chairCode);
            snapshot.put("items", lines.stream().map(line -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("name", line.item().name());
                m.put("price", line.unitPriceSnapshot() != null ? line.unitPriceSnapshot() : line.item().price());
                m.put("quantity", line.quantity());
                m.put("discount", line.discount());
                m.put("cgst", line.cgst());
                m.put("sgst", line.sgst());
                m.put("vat", line.vat());
                m.put("lineTotal", line.total());
                if (line.addons() != null && !line.addons().isEmpty()) m.put("addons", line.addons());
                return m;
            }).toList());
            snapshot.put("subtotal", subtotal);
            snapshot.put("discountTotal", discountTotal);
            snapshot.put("taxTotal", taxTotal);
            snapshot.put("grandTotal", grandTotal);
            snapshot.put("paymentMethod", "PROMO");
            snapshot.put("paidAt", paidAt.toString());
            jdbc.update("""
                    INSERT INTO receipt (id, hotel_id, order_id, receipt_number, snapshot, created_at)
                    VALUES (?, ?, ?, ?, ?::jsonb, clock_timestamp())
                    ON CONFLICT DO NOTHING
                    """, receiptId, hotel.getId(), orderId, receiptId, objectMapper.writeValueAsString(snapshot));
        } catch (Exception ignored) { }
    }

    private void enqueue(String hotelId, String orderId, String eventType, Map<String, ?> payload) {
        try {
            jdbc.update("""
                    INSERT INTO outbox_events
                      (event_id, hotel_id, aggregate_type, aggregate_id, event_type, payload,
                       state, attempts, next_attempt_at, created_at, updated_at)
                    VALUES (?, ?, 'Order', ?, ?, ?::jsonb, 'PENDING', 0,
                            clock_timestamp(), clock_timestamp(), clock_timestamp())
                    """, java.util.UUID.randomUUID(), hotelId, orderId, eventType,
                    objectMapper.writeValueAsString(payload));
        } catch (JsonProcessingException exception) {
            throw new IllegalArgumentException("Customer order event could not be serialized", exception);
        }
    }

    private static CalculatedLine calculate(MenuItem item, int quantity, String notes,
            List<AddonSelection> addons) {
        List<AddonSelection> selected = addons == null ? List.of() : List.copyOf(addons);
        BigDecimal addonUnitTotal = selected.stream().map(AddonSelection::priceDelta)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal unitSnapshot = money(item.price().add(addonUnitTotal));
        BigDecimal baseGross = money(item.price().multiply(BigDecimal.valueOf(quantity)));
        BigDecimal addonGross = money(addonUnitTotal.multiply(BigDecimal.valueOf(quantity)));
        BigDecimal gross = baseGross.add(addonGross);
        BigDecimal discount = percent(baseGross, item.discountPercent());
        BigDecimal taxable = gross.subtract(discount).max(BigDecimal.ZERO.setScale(2));
        BigDecimal cgst = percent(taxable, item.cgstRate());
        BigDecimal sgst = percent(taxable, item.sgstRate());
        BigDecimal vat = percent(taxable, item.vatRate());
        BigDecimal total = money(taxable.add(cgst).add(sgst).add(vat));
        return new CalculatedLine(item, quantity, clean(notes),
                selected.stream().map(AddonSelection::name).toList(), selected, unitSnapshot,
                gross, discount, cgst, sgst, vat, cgst.add(sgst).add(vat), total);
    }

    private static BigDecimal percent(BigDecimal amount, BigDecimal rate) {
        return amount.multiply(rate).divide(ONE_HUNDRED, 2, RoundingMode.HALF_UP);
    }

    private static BigDecimal money(BigDecimal amount) {
        return amount.setScale(2, RoundingMode.HALF_UP);
    }

    private void validateCreateRequest(String key, CreateOrderRequest request) {
        if (key == null || key.isBlank() || key.length() > 255
                || key.chars().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A valid Idempotency-Key header is required");
        }
        if (request == null || request.items() == null || request.items().isEmpty() || request.items().size() > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Order must contain between 1 and 100 item lines");
        }
        for (OrderLineRequest item : request.items()) {
            if (item == null || item.menuItemId() == null || item.menuItemId().isBlank()
                    || item.menuItemId().length() > 96 || item.quantity() < 1 || item.quantity() > 999
                    || item.notes() != null && item.notes().length() > 500
                    || item.addons() != null && item.addons().size() > 20
                    || item.addons() != null && item.addons().stream()
                            .anyMatch(addon -> addon == null || addon.isBlank() || addon.length() > 80)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid customer order item");
            }
        }
        if (request.customerName() != null && request.customerName().length() > 120
                || request.customerPhone() != null && request.customerPhone().length() > 32) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Customer details exceed supported length");
        }
    }

    private String hashRequest(CreateOrderRequest request) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(objectMapper.writeValueAsBytes(request)));
        } catch (JsonProcessingException | NoSuchAlgorithmException exception) {
            throw new IllegalStateException("Customer order request could not be fingerprinted", exception);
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

    private static long toPaise(BigDecimal amount) {
        return amount.movePointRight(2).setScale(0, RoundingMode.UNNECESSARY).longValueExact();
    }

    private static String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private List<String> readAddons(String raw) throws SQLException {
        if (raw == null || raw.isBlank() || "null".equals(raw)) return List.of();
        try {
            List<String> addons = objectMapper.readValue(raw, new TypeReference<>() { });
            return addons == null ? List.of() : List.copyOf(addons);
        } catch (JsonProcessingException | RuntimeException exception) {
            throw new SQLException("Stored customer order add-ons are invalid", exception);
        }
    }

    private static String customerVisibleStatus(String orderStatus, String kitchenStatus) {
        if ("CANCELLED".equals(orderStatus)) return "CANCELLED";
        return switch (kitchenStatus == null ? "" : kitchenStatus) {
            case "QUEUED", "PREPARING", "READY", "SERVED", "CANCELLED" -> kitchenStatus;
            default -> "QUEUED";
        };
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer QR resource not found");
    }

    private record MenuCategory(String id, String name) { }
    private record MenuItem(String id, String categoryId, String name, BigDecimal price, boolean available,
            boolean vegetarian, String description, BigDecimal cgstRate, BigDecimal sgstRate,
            BigDecimal vatRate, BigDecimal discountPercent) {
        private MenuItem(String id, String categoryId, String name, BigDecimal price, boolean available,
                boolean vegetarian, String description, BigDecimal cgstRate, BigDecimal sgstRate) {
            this(id, categoryId, name, price, available, vegetarian, description, cgstRate, sgstRate,
                    BigDecimal.ZERO, BigDecimal.ZERO);
        }
    }
    private record ConfiguredAddon(UUID id, String name, BigDecimal priceDelta, boolean active, boolean available) { }
    private record AddonSelection(UUID id, String name, BigDecimal priceDelta) { }
    private record CalculatedLine(MenuItem item, int quantity, String notes, List<String> addons,
            List<AddonSelection> addonSelections, BigDecimal unitPriceSnapshot,
            BigDecimal gross, BigDecimal discount, BigDecimal cgst,
            BigDecimal sgst, BigDecimal vat, BigDecimal tax, BigDecimal total) { }
    private record ExistingOrder(String id, String orderNumber, Instant createdAt, BigDecimal subtotal,
            BigDecimal taxTotal, BigDecimal total, String trackingTokenHash, String requestHash) { }
    private record OrderFeedbackRow(int rating, List<String> tags, Instant createdAt) { }
    private record CustomerOrder(String id, String orderNumber, String orderStatus, String kitchenStatus,
            BigDecimal subtotal, BigDecimal taxTotal, BigDecimal total, String trackingTokenHash,
            Instant createdAt, Instant updatedAt, String tableCode, String tableLabel, String chairCode,
            String orderType) { }

    public record ActiveChairOrderSummary(String orderId, String orderNumber, String orderSource, String status,
            String kitchenStatus, String paymentStatus, Instant createdAt, String trackingToken) { }
    public record ActiveChairOrdersResponse(String hotelCode, String chairCode,
            List<ActiveChairOrderSummary> orders) { }
    private record ChairActiveOrderRow(String orderId, String orderNumber, String orderSource, String status,
            String kitchenStatus, String paymentStatus, Instant createdAt, String trackingTokenHash) { }

    public record MenuResponse(String hotelName, String hotelCode, String tableCode, String tableLabel,
            List<CategoryResponse> categories, List<MenuItemResponse> items, String chairCode,
            Boolean liveEtaEnabled, Instant serverTime,
            Boolean combosHappyHourEnabled, List<PromoSchedulePricingService.CouponSummaryDto> coupons)
            implements java.io.Serializable {
        public MenuResponse(String hotelName, String hotelCode, String tableCode, String tableLabel,
                List<CategoryResponse> categories, List<MenuItemResponse> items, String chairCode,
                Boolean liveEtaEnabled, Instant serverTime) {
            this(hotelName, hotelCode, tableCode, tableLabel, categories, items, chairCode,
                    liveEtaEnabled, serverTime, Boolean.TRUE, List.of());
        }
        public MenuResponse(String hotelName, String hotelCode, String tableCode, String tableLabel,
                List<CategoryResponse> categories, List<MenuItemResponse> items) {
            this(hotelName, hotelCode, tableCode, tableLabel, categories, items, null,
                    Boolean.TRUE, null, Boolean.TRUE, List.of());
        }
        public MenuResponse(String hotelName, String hotelCode, String tableCode, String tableLabel,
                List<CategoryResponse> categories, List<MenuItemResponse> items, String chairCode) {
            this(hotelName, hotelCode, tableCode, tableLabel, categories, items, chairCode,
                    Boolean.TRUE, null, Boolean.TRUE, List.of());
        }
    }
    private void verifyChairSessionAccess(String hotelId, String chairId, String chairSessionToken) {
        rls.bindHotel(hotelId);
        List<String> hashes = jdbc.query("""
                SELECT active_session_token_hash FROM dining_chair
                 WHERE hotel_id = ? AND id = ?
                """, (rs, rowNum) -> rs.getString("active_session_token_hash"), hotelId, chairId);
        if (hashes.isEmpty()) return;
        String activeHash = hashes.get(0);
        if (activeHash != null && !matchesChairSessionToken(chairSessionToken, activeHash)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Chair is occupied, please move to another chair");
        }
    }

    private String acquireOrVerifyChairSessionLock(String hotelId, String chairId, String chairSessionToken) {
        rls.bindHotel(hotelId);
        List<String> hashes = jdbc.query("""
                SELECT active_session_token_hash FROM dining_chair
                 WHERE hotel_id = ? AND id = ?
                 FOR UPDATE
                """, (rs, rowNum) -> rs.getString("active_session_token_hash"), hotelId, chairId);
        if (hashes.isEmpty()) {
            throw notFound();
        }
        String activeHash = hashes.get(0);
        if (activeHash != null) {
            if (!matchesChairSessionToken(chairSessionToken, activeHash)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Chair is occupied, please move to another chair");
            }
            return chairSessionToken.trim();
        }
        String newSessionToken = newChairSessionToken();
        int updated = jdbc.update("""
                UPDATE dining_chair
                   SET active_session_token_hash = ?,
                       session_locked_at = NOW(),
                       updated_at = NOW()
                 WHERE hotel_id = ? AND id = ? AND active_session_token_hash IS NULL
                """, sha256(newSessionToken), hotelId, chairId);
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Chair is occupied, please move to another chair");
        }
        return newSessionToken;
    }

    private static boolean matchesChairSessionToken(String rawToken, String expectedHash) {
        if (rawToken == null || rawToken.isBlank() || expectedHash == null || expectedHash.isBlank()) {
            return false;
        }
        String providedHash = sha256(rawToken.trim());
        return MessageDigest.isEqual(
                providedHash.getBytes(StandardCharsets.US_ASCII),
                expectedHash.getBytes(StandardCharsets.US_ASCII));
    }

    private static String newChairSessionToken() {
        byte[] bytes = new byte[32];
        CHAIR_SESSION_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private boolean isChairAwaitingVacate(String hotelId, String chairId) {
        rls.bindHotel(hotelId);
        Integer count = jdbc.queryForObject("""
                SELECT COUNT(*) FROM pos_order
                 WHERE hotel_id = ? AND chair_id = ?
                   AND status <> 'CANCELLED' AND vacated_at IS NULL
                   AND payment_status = 'PAID' AND kitchen_status = 'SERVED'
                """, Integer.class, hotelId, chairId);
        return count != null && count > 0;
    }

    public record ChairMenuResponse(String hotelName, String hotelCode, String chairCode,
            List<CategoryResponse> categories, List<MenuItemResponse> items, boolean vacatePending,
            Boolean liveEtaEnabled, Instant serverTime,
            Boolean combosHappyHourEnabled, List<PromoSchedulePricingService.CouponSummaryDto> coupons)
            implements java.io.Serializable {
        public ChairMenuResponse(String hotelName, String hotelCode, String chairCode,
                List<CategoryResponse> categories, List<MenuItemResponse> items, boolean vacatePending,
                Boolean liveEtaEnabled, Instant serverTime) {
            this(hotelName, hotelCode, chairCode, categories, items, vacatePending,
                    liveEtaEnabled, serverTime, Boolean.TRUE, List.of());
        }
        public ChairMenuResponse(String hotelName, String hotelCode, String chairCode,
                List<CategoryResponse> categories, List<MenuItemResponse> items) {
            this(hotelName, hotelCode, chairCode, categories, items, false,
                    Boolean.TRUE, null, Boolean.TRUE, List.of());
        }
        public ChairMenuResponse(String hotelName, String hotelCode, String chairCode,
                List<CategoryResponse> categories, List<MenuItemResponse> items, boolean vacatePending) {
            this(hotelName, hotelCode, chairCode, categories, items, vacatePending,
                    Boolean.TRUE, null, Boolean.TRUE, List.of());
        }
    }
    public record CategoryResponse(String id, String name) implements java.io.Serializable { }
    public record MenuItemResponse(String id, String categoryId, String name, long pricePaise,
            BigDecimal cgstRate, BigDecimal sgstRate, boolean available, boolean veg, String description,
            String imageUrl, List<MenuAddonResponse> addons, String dietaryType,
            String kitchenStation, String stationLabel, Integer prepTimeMinutes,
            Integer etaMinMinutes, Integer etaMaxMinutes,
            PromoSchedulePricingService.ItemPromoEvaluation promo) implements java.io.Serializable {
        public MenuItemResponse(String id, String categoryId, String name, long pricePaise,
                BigDecimal cgstRate, BigDecimal sgstRate, boolean available, boolean veg, String description,
                String imageUrl, List<MenuAddonResponse> addons, String dietaryType,
                String kitchenStation, String stationLabel, Integer prepTimeMinutes,
                Integer etaMinMinutes, Integer etaMaxMinutes) {
            this(id, categoryId, name, pricePaise, cgstRate, sgstRate, available, veg, description,
                    imageUrl, addons, dietaryType, kitchenStation, stationLabel, prepTimeMinutes,
                    etaMinMinutes, etaMaxMinutes, null);
        }
        public MenuItemResponse(String id, String categoryId, String name, long pricePaise,
                BigDecimal cgstRate, BigDecimal sgstRate, boolean available, boolean veg, String description) {
            this(id, categoryId, name, pricePaise, cgstRate, sgstRate, available, veg, description, null, List.of(),
                    veg ? "VEG" : "NON_VEG", null, null, null, null, null, null);
        }
        public MenuItemResponse(String id, String categoryId, String name, long pricePaise,
                BigDecimal cgstRate, BigDecimal sgstRate, boolean available, boolean veg, String description,
                String imageUrl, List<MenuAddonResponse> addons) {
            this(id, categoryId, name, pricePaise, cgstRate, sgstRate, available, veg, description, imageUrl, addons,
                    veg ? "VEG" : "NON_VEG", null, null, null, null, null, null);
        }
        public MenuItemResponse(String id, String categoryId, String name, long pricePaise,
                BigDecimal cgstRate, BigDecimal sgstRate, boolean available, boolean veg, String description,
                String imageUrl, List<MenuAddonResponse> addons, String dietaryType) {
            this(id, categoryId, name, pricePaise, cgstRate, sgstRate, available, veg, description, imageUrl, addons,
                    dietaryType, null, null, null, null, null, null);
        }
    }
    public record MenuAddonResponse(String id, String name, long priceDeltaPaise, boolean available, int sortOrder)
            implements java.io.Serializable { }
    public record CreateOrderRequest(
            @NotEmpty @Size(max = 100) List<@NotNull @Valid OrderLineRequest> items,
            @Size(max = 120) String customerName,
            @Size(max = 32) @Pattern(regexp = "[0-9+(). -]{5,32}") String customerPhone,
            @Size(max = 24) String couponCode) {
        public CreateOrderRequest(List<OrderLineRequest> items, String customerName, String customerPhone) {
            this(items, customerName, customerPhone, null);
        }
    }
    public record OrderLineRequest(
            @NotBlank @Size(max = 96) @Pattern(regexp = "[A-Za-z0-9_-]+") String menuItemId,
            @Min(1) @Max(999) int quantity,
            @Size(max = 500) String notes,
            @Size(max = 20) List<@NotBlank @Size(max = 80) String> addons,
            Map<String, String> comboSelections,
            Long expectedUnitPricePaise) {
        public OrderLineRequest(String menuItemId, int quantity, String notes, List<String> addons) {
            this(menuItemId, quantity, notes, addons, null, null);
        }
    }
    public record OrderCreatedResponse(String orderId, String orderNumber, String trackingToken,
            String kitchenStatus, long subtotalPaise, long taxPaise, long totalPaise, Instant createdAt,
            String chairCode, String chairSessionToken) {
        public OrderCreatedResponse(String orderId, String orderNumber, String trackingToken,
                String kitchenStatus, long subtotalPaise, long taxPaise, long totalPaise, Instant createdAt,
                String chairCode) {
            this(orderId, orderNumber, trackingToken, kitchenStatus,
                    subtotalPaise, taxPaise, totalPaise, createdAt, chairCode, null);
        }

        public OrderCreatedResponse(String orderId, String orderNumber, String trackingToken,
                String kitchenStatus, long subtotalPaise, long taxPaise, long totalPaise, Instant createdAt) {
            this(orderId, orderNumber, trackingToken, kitchenStatus,
                    subtotalPaise, taxPaise, totalPaise, createdAt, null, null);
        }
    }
    public record OrderItemResponse(String id, String menuItemId, String name, int quantity,
            long unitPricePaise, long lineTotalPaise, String notes, List<String> addons, String kitchenStatus,
            Instant kitchenUpdatedAt, Long preTaxTotalPaise, Long discountPaise, Long cgstPaise,
            Long sgstPaise, Long vatPaise, String imageUrl,
            String kitchenStation, String stationLabel, Integer basePrepMinutes,
            String etaStatus, Integer etaMinMinutes, Integer etaMaxMinutes, String etaLabel,
            Boolean overdue) {
        public OrderItemResponse(String id, String menuItemId, String name, int quantity,
                long unitPricePaise, long lineTotalPaise, String notes, List<String> addons) {
            this(id, menuItemId, name, quantity, unitPricePaise, lineTotalPaise, notes, addons,
                    "QUEUED", null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null);
        }

        public OrderItemResponse(String id, String menuItemId, String name, int quantity,
                long unitPricePaise, long lineTotalPaise, String notes, List<String> addons, String kitchenStatus) {
            this(id, menuItemId, name, quantity, unitPricePaise, lineTotalPaise, notes, addons,
                    kitchenStatus, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null);
        }

        public OrderItemResponse(String id, String menuItemId, String name, int quantity,
                long unitPricePaise, long lineTotalPaise, String notes, List<String> addons, String kitchenStatus,
                Instant kitchenUpdatedAt) {
            this(id, menuItemId, name, quantity, unitPricePaise, lineTotalPaise, notes, addons,
                    kitchenStatus, kitchenUpdatedAt, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null);
        }

        public OrderItemResponse(String id, String menuItemId, String name, int quantity,
                long unitPricePaise, long lineTotalPaise, String notes, List<String> addons, String kitchenStatus,
                Instant kitchenUpdatedAt, Long preTaxTotalPaise, Long discountPaise, Long cgstPaise,
                Long sgstPaise, Long vatPaise, String imageUrl) {
            this(id, menuItemId, name, quantity, unitPricePaise, lineTotalPaise, notes, addons,
                    kitchenStatus, kitchenUpdatedAt, preTaxTotalPaise, discountPaise, cgstPaise,
                    sgstPaise, vatPaise, imageUrl, null, null, null, null, null, null, null, null);
        }
    }
    public record OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
            List<OrderItemResponse> items, long subtotalPaise, long taxPaise, long totalPaise,
            Instant createdAt, Instant updatedAt, String hotelName, String tableCode, String tableLabel,
            Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
            String hotelGstin, String hotelAddress, String hotelPhone, String chairCode,
            Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt,
            String receiptHeader, String receiptFooter, Boolean selfCheckoutEnabled,
            Boolean payAtCounterEnabled,
            Boolean liveEtaEnabled, Instant serverTime, String etaStatus, Integer etaMinMinutes,
            Integer etaMaxMinutes, String etaLabel, Boolean etaOverdue,
            List<LiveOrderEtaService.StationProgressSummary> stationProgress) {
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<OrderItemResponse> items, long subtotalPaise, long taxPaise, long totalPaise,
                Instant createdAt, Instant updatedAt, String hotelName, String tableCode, String tableLabel,
                Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode,
                Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt,
                String receiptHeader, String receiptFooter, Boolean selfCheckoutEnabled,
                Boolean payAtCounterEnabled) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise,
                    totalPaise, createdAt, updatedAt, hotelName, tableCode, tableLabel,
                    cgstPaise, sgstPaise, vatPaise, discountPaise, hotelGstin, hotelAddress,
                    hotelPhone, chairCode, feedbackRating, feedbackTags, feedbackCreatedAt,
                    receiptHeader, receiptFooter, selfCheckoutEnabled, payAtCounterEnabled,
                    Boolean.TRUE, null, null, null, null, null, Boolean.FALSE, List.of());
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<OrderItemResponse> items, long subtotalPaise, long taxPaise, long totalPaise,
                Instant createdAt, Instant updatedAt, String hotelName, String tableCode, String tableLabel,
                Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode,
                Integer feedbackRating, List<String> feedbackTags, Instant feedbackCreatedAt) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise,
                    totalPaise, createdAt, updatedAt, hotelName, tableCode, tableLabel,
                    cgstPaise, sgstPaise, vatPaise, discountPaise, hotelGstin, hotelAddress,
                    hotelPhone, chairCode, feedbackRating, feedbackTags, feedbackCreatedAt,
                    null, null, null, null);
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<OrderItemResponse> items, long subtotalPaise, long taxPaise, long totalPaise,
                Instant createdAt, Instant updatedAt, String hotelName, String tableCode, String tableLabel,
                Long cgstPaise, Long sgstPaise, Long vatPaise, Long discountPaise,
                String hotelGstin, String hotelAddress, String hotelPhone, String chairCode) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise,
                    totalPaise, createdAt, updatedAt, hotelName, tableCode, tableLabel,
                    cgstPaise, sgstPaise, vatPaise, discountPaise, hotelGstin, hotelAddress,
                    hotelPhone, chairCode, null, List.of(), null);
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<OrderItemResponse> items, long subtotalPaise, long taxPaise, long totalPaise,
                Instant createdAt, Instant updatedAt, String hotelName, String tableCode, String tableLabel) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise,
                    totalPaise, createdAt, updatedAt, hotelName, tableCode, tableLabel,
                    null, null, null, null, null, null, null, null);
        }
        public OrderStatusResponse(String orderId, String orderNumber, String status, String kitchenStatus,
                List<OrderItemResponse> items, long subtotalPaise, long taxPaise, long totalPaise,
                Instant createdAt, Instant updatedAt) {
            this(orderId, orderNumber, status, kitchenStatus, items, subtotalPaise, taxPaise,
                    totalPaise, createdAt, updatedAt, null, null, null);
        }
    }
}
