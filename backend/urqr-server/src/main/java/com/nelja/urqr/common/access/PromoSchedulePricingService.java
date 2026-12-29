package com.nelja.urqr.common.access;

import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Shared server-authoritative engine for Feature 3:
 * Combos, Happy Hours, Scheduled Menus, and Post-Promo Coupons.
 *
 * All rules are stored in {@code hotel.receipt_details} JSONB (zero Flyway migrations),
 * isolated per {@code hotel_id}, evaluated live on the server clock in {@code hotel.timezone},
 * and enforce {@code BASE_ITEM_ONLY} discounting with {@code Combo > Happy Hour > Item Discount > Coupon} priority.
 */
@Service
public class PromoSchedulePricingService {

    public static final String DISCOUNT_SCOPE_BASE_ITEM_ONLY = "BASE_ITEM_ONLY";
    private static final BigDecimal ONE_HUNDRED = new BigDecimal("100");
    private static final DateTimeFormatter TIME_24H = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter TIME_12H = DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH);

    private final HotelRepository hotels;
    private final JdbcTemplate jdbc;
    private final LiveOrderEtaService liveOrderEta;
    private final Map<String, CachedHotelRules> hotelRulesCache = new ConcurrentHashMap<>();

    private record CachedHotelRules(PromoScheduleConfig config, ZoneId zoneId, Instant cachedAt) { }

    @Autowired
    public PromoSchedulePricingService(HotelRepository hotels, JdbcTemplate jdbc,
            @Autowired(required = false) LiveOrderEtaService liveOrderEta) {
        this.hotels = hotels;
        this.jdbc = jdbc;
        this.liveOrderEta = liveOrderEta;
    }

    public void evictHotelConfig(String hotelId) {
        if (hotelId != null) {
            hotelRulesCache.remove(hotelId);
        }
    }

    public PromoScheduleConfig extractConfig(Map<String, Object> receiptDetails) {
        if (receiptDetails == null || receiptDetails.isEmpty()) {
            return PromoScheduleConfig.empty();
        }
        boolean enabled = bool(receiptDetails.get("combosHappyHourEnabled"), true);
        List<HappyHourRule> happyHours = parseHappyHours(receiptDetails.get("happyHours"));
        List<ScheduledMenuRule> scheduledMenus = parseScheduledMenus(receiptDetails.get("scheduledMenus"));
        List<ComboBundleRule> combos = parseCombos(receiptDetails.get("combos"));
        List<CouponRule> coupons = parseCoupons(receiptDetails.get("coupons"));
        return new PromoScheduleConfig(enabled, happyHours, scheduledMenus, combos, coupons);
    }

    public void writeConfigIntoDetails(Map<String, Object> target, Boolean enabledPatch,
            PromoScheduleConfigPatch rulesPatch) {
        if (enabledPatch != null) {
            target.put("combosHappyHourEnabled", enabledPatch);
        }
        if (rulesPatch == null) return;
        if (rulesPatch.happyHours() != null) {
            List<HappyHourRule> clean = validateAndNormalizeHappyHours(rulesPatch.happyHours());
            target.put("happyHours", serializeHappyHours(clean));
        }
        if (rulesPatch.scheduledMenus() != null) {
            List<ScheduledMenuRule> clean = validateAndNormalizeScheduledMenus(rulesPatch.scheduledMenus());
            target.put("scheduledMenus", serializeScheduledMenus(clean));
        }
        if (rulesPatch.combos() != null) {
            List<ComboBundleRule> clean = validateAndNormalizeCombos(rulesPatch.combos());
            target.put("combos", serializeCombos(clean));
        }
        if (rulesPatch.coupons() != null) {
            List<CouponRule> clean = validateAndNormalizeCoupons(rulesPatch.coupons());
            target.put("coupons", serializeCoupons(clean));
        }
    }

    public PromoScheduleConfig getHotelConfig(String hotelId) {
        return getHotelRules(hotelId).config();
    }

    public List<CouponSummaryDto> listActiveCoupons(String hotelId) {
        HotelRulesSnapshot rules = getHotelRules(hotelId);
        if (!rules.config().combosHappyHourEnabled()) return List.of();
        return rules.config().coupons().stream()
                .filter(CouponRule::active)
                .map(c -> new CouponSummaryDto(
                        c.code(),
                        c.discountType(),
                        c.discountValue(),
                        toPaise(c.minSpendAmount()),
                        c.maxDiscountAmount() == null ? null : toPaise(c.maxDiscountAmount())))
                .toList();
    }

    public List<CatalogItemInput> loadActiveHotelItems(String hotelId) {
        if (jdbc == null || hotelId == null || hotelId.isBlank()) return List.of();
        return jdbc.query("""
                SELECT i.id, i.category_id, i.name, i.price, i.available, i.discount_percent,
                       i.cgst_rate, i.sgst_rate, i.vat_rate, i.kitchen_station
                  FROM menu_item i
                  JOIN menu_category c ON c.hotel_id = i.hotel_id AND c.id = i.category_id
                 WHERE i.hotel_id = ? AND i.active = TRUE AND c.active = TRUE
                 ORDER BY i.id
                """, (rs, rowNum) -> new CatalogItemInput(
                rs.getString("id"),
                rs.getString("category_id"),
                rs.getString("name"),
                rs.getBigDecimal("price"),
                rs.getBoolean("available"),
                rs.getBigDecimal("discount_percent"),
                rs.getBigDecimal("cgst_rate"),
                rs.getBigDecimal("sgst_rate"),
                rs.getBigDecimal("vat_rate"),
                rs.getString("kitchen_station")), hotelId);
    }

    /** Evaluates live promo, schedule, and combo state for every item in a hotel's menu. */
    public Map<String, ItemPromoEvaluation> evaluateCatalog(String hotelId, List<CatalogItemInput> items) {
        if (items == null || items.isEmpty()) return Map.of();
        HotelRulesSnapshot rules = getHotelRules(hotelId);
        PromoScheduleConfig config = rules.config();
        ZonedDateTime now = ZonedDateTime.now(rules.zoneId());

        Map<String, CatalogItemInput> itemMap = new LinkedHashMap<>();
        for (CatalogItemInput item : items) {
            if (item != null && item.id() != null) {
                itemMap.put(item.id(), item);
            }
        }
        Map<String, Integer> prepTimes = liveOrderEta != null
                ? liveOrderEta.getAllItemPrepTimeMinutes(hotelId)
                : Map.of();

        Map<String, ItemPromoEvaluation> out = new LinkedHashMap<>();
        for (CatalogItemInput item : items) {
            if (item == null || item.id() == null) continue;
            out.put(item.id(), evaluateSingleItem(hotelId, item, itemMap, prepTimes, config, now));
        }
        return out;
    }

    /**
     * Authoritative per-line & per-order pricing check shared across Guest Web, Waiter Floor, and POS Billing.
     * Enforces: scheduled menu windows, sold-out combo child guards, choice validation,
     * Priority (Combo > Happy Hour > Item Discount > Coupon), BASE_ITEM_ONLY,
     * maxQtyPerOrder caps, 409 PRICE_CHANGED detection, and multi-slab tax math.
     */
    public OrderPricingResult priceOrder(
            String hotelId,
            List<OrderLinePricingRequest> lines,
            List<CatalogItemInput> allHotelItems,
            String couponCode,
            boolean enforcePriceLock) {
        if (lines == null || lines.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Order must contain at least one item");
        }
        HotelRulesSnapshot rules = getHotelRules(hotelId);
        PromoScheduleConfig config = rules.config();
        ZonedDateTime now = ZonedDateTime.now(rules.zoneId());

        Map<String, CatalogItemInput> itemMap = new LinkedHashMap<>();
        for (CatalogItemInput item : allHotelItems) {
            if (item != null && item.id() != null) {
                itemMap.put(item.id(), item);
            }
        }
        Map<String, Integer> prepTimes = liveOrderEta != null
                ? liveOrderEta.getAllItemPrepTimeMinutes(hotelId)
                : Map.of();

        List<PriceMismatch> priceMismatches = new ArrayList<>();
        List<EvaluatedOrderLine> evaluated = new ArrayList<>();

        for (OrderLinePricingRequest req : lines) {
            CatalogItemInput item = itemMap.get(req.menuItemId());
            if (item == null) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "One or more menu items are no longer available");
            }
            ItemPromoEvaluation eval = evaluateSingleItem(hotelId, item, itemMap, prepTimes, config, now);

            if (!eval.orderable()) {
                String msg = eval.unavailableReason() != null && !eval.unavailableReason().isBlank()
                        ? item.name() + ": " + eval.unavailableReason()
                        : item.name() + " is currently unavailable";
                throw new ResponseStatusException(HttpStatus.CONFLICT, msg);
            }

            // Validate & price chosen combo options
            List<ResolvedComboComponent> chosenComponents = new ArrayList<>();
            long comboUpgradeDeltaPaise = 0L;
            if (eval.isCombo() && config.combosHappyHourEnabled()) {
                ComboBundleRule comboRule = findComboRule(config, item.id());
                if (comboRule != null) {
                    // Add required base components for kitchen/KOT/ETA expansion
                    for (String reqId : comboRule.requiredItemIds()) {
                        CatalogItemInput child = itemMap.get(reqId);
                        if (child == null || !child.available()) {
                            throw new ResponseStatusException(HttpStatus.CONFLICT,
                                    item.name() + " is unavailable because an included item sold out");
                        }
                        chosenComponents.add(new ResolvedComboComponent(
                                child.id(), child.name(), child.kitchenStation(), 0L, true));
                    }
                    // Resolve choice groups
                    Map<String, String> selectionsByGroup = req.comboSelections() == null
                            ? Map.of()
                            : req.comboSelections();
                    for (ComboChoiceGroup group : comboRule.choiceGroups()) {
                        String chosenOptionId = selectionsByGroup.get(group.id());
                        if ((chosenOptionId == null || chosenOptionId.isBlank()) && !group.options().isEmpty()) {
                            if (group.required()) {
                                // Default to first available option if caller didn't send an explicit choice
                                Optional<ComboChoiceOption> firstAvail = group.options().stream()
                                        .filter(opt -> {
                                            CatalogItemInput child = itemMap.get(opt.menuItemId());
                                            return child != null && child.available();
                                        })
                                        .findFirst();
                                if (firstAvail.isEmpty()) {
                                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                                            item.name() + ": no options available for " + group.label());
                                }
                                ComboChoiceOption chosen = firstAvail.get();
                                CatalogItemInput child = itemMap.get(chosen.menuItemId());
                                comboUpgradeDeltaPaise += Math.max(0L, chosen.priceDeltaPaise());
                                chosenComponents.add(new ResolvedComboComponent(
                                        chosen.menuItemId(),
                                        chosen.label() != null && !chosen.label().isBlank()
                                                ? chosen.label() : child.name(),
                                        child.kitchenStation(),
                                        Math.max(0L, chosen.priceDeltaPaise()),
                                        false));
                            }
                            continue;
                        }
                        if (chosenOptionId != null && !chosenOptionId.isBlank()) {
                            ComboChoiceOption matched = group.options().stream()
                                    .filter(opt -> opt.menuItemId().equals(chosenOptionId))
                                    .findFirst()
                                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                            "Invalid combo selection for " + group.label()));
                            CatalogItemInput child = itemMap.get(matched.menuItemId());
                            if (child == null || !child.available()) {
                                throw new ResponseStatusException(HttpStatus.CONFLICT,
                                        "Selected combo option " + matched.label() + " is sold out");
                            }
                            comboUpgradeDeltaPaise += Math.max(0L, matched.priceDeltaPaise());
                            chosenComponents.add(new ResolvedComboComponent(
                                    matched.menuItemId(),
                                    matched.label() != null && !matched.label().isBlank()
                                            ? matched.label() : child.name(),
                                    child.kitchenStation(),
                                    Math.max(0L, matched.priceDeltaPaise()),
                                    false));
                        }
                    }
                }
            }

            long expectedBase = req.expectedUnitPricePaise() != null ? req.expectedUnitPricePaise() : -1L;
            if (enforcePriceLock && expectedBase >= 0L && expectedBase != eval.effectiveUnitPricePaise()) {
                String currentPriceDesc = eval.promoLabel() != null ? eval.promoLabel()
                        : (eval.promoBadge() != null ? eval.promoBadge() : "Regular Menu Price");
                priceMismatches.add(new PriceMismatch(
                        item.id(),
                        item.name(),
                        expectedBase,
                        eval.effectiveUnitPricePaise(),
                        currentPriceDesc));
            }

            // Compute base discount across promoQty (respecting maxQtyPerOrder cap; Scenario 3.18)
            int qty = Math.max(1, req.quantity());
            int promoUnits = eval.maxPromoQtyPerOrder() != null
                    ? Math.min(qty, Math.max(1, eval.maxPromoQtyPerOrder()))
                    : qty;
            long baseUnitPaise = toPaise(item.price());
            long promoDiscountTotalPaise = Math.max(0L, eval.promoSavingsPaise()) * promoUnits;

            // Total gross pre-discount (base * qty + addonDelta * qty + comboUpgradeDelta * qty)
            long addonUnitDeltaPaise = Math.max(0L, req.addonUnitDeltaPaise());
            long unitGrossPaise = baseUnitPaise + addonUnitDeltaPaise + comboUpgradeDeltaPaise;
            long grossPaise = unitGrossPaise * qty;
            long netBeforeCouponPaise = Math.max(0L, grossPaise - promoDiscountTotalPaise);

            // Base portion eligible for coupon only if line has no Combo and no Happy Hour promo on those units
            boolean couponEligible = !"COMBO".equals(eval.promoSource()) && !"HAPPY_HOUR".equals(eval.promoSource());
            long couponEligibleBasePaise = couponEligible ? Math.max(0L, (baseUnitPaise * qty) - promoDiscountTotalPaise) : 0L;

            evaluated.add(new EvaluatedOrderLine(
                    req,
                    item,
                    eval,
                    qty,
                    promoUnits,
                    unitGrossPaise,
                    grossPaise,
                    promoDiscountTotalPaise,
                    0L,
                    netBeforeCouponPaise,
                    couponEligibleBasePaise,
                    chosenComponents,
                    comboUpgradeDeltaPaise));
        }

        if (!priceMismatches.isEmpty()) {
            PriceMismatch first = priceMismatches.getFirst();
            throw new PriceChangedConflictException(
                    "Offer price updated for " + first.name() + " from ₹"
                            + BigDecimal.valueOf(first.expectedUnitPricePaise(), 2).toPlainString()
                            + " to ₹" + BigDecimal.valueOf(first.currentUnitPricePaise(), 2).toPlainString()
                            + ". Confirm updated price before placing order.",
                    priceMismatches);
        }

        // Apply optional Coupon strictly post-Combo / post-HappyHour (Scenarios 3.5 & 3.19)
        String normalizedCoupon = couponCode == null ? "" : couponCode.trim().toUpperCase(Locale.ROOT);
        long couponDiscountTotalPaise = 0L;
        String appliedCouponCode = null;
        if (!normalizedCoupon.isEmpty()) {
            if (!config.combosHappyHourEnabled()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Promo coupons are disabled for this hotel");
            }
            CouponRule coupon = config.coupons().stream()
                    .filter(c -> c.active() && c.code().equalsIgnoreCase(normalizedCoupon))
                    .findFirst()
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "Coupon code '" + normalizedCoupon + "' is invalid or inactive"));
            long netPostPromoSubtotalPaise = evaluated.stream()
                    .mapToLong(EvaluatedOrderLine::netBeforeCouponPaise)
                    .sum();
            long minSpendPaise = toPaise(coupon.minSpendAmount());
            if (netPostPromoSubtotalPaise < minSpendPaise) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Coupon " + coupon.code() + " requires a minimum post-offer bill of ₹"
                                + coupon.minSpendAmount().toPlainString());
            }
            long eligibleBaseSumPaise = evaluated.stream()
                    .mapToLong(EvaluatedOrderLine::couponEligibleBasePaise)
                    .sum();
            if (eligibleBaseSumPaise <= 0L) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Coupon " + coupon.code() + " cannot stack with Combo or Happy Hour items");
            }
            long rawCouponPaise;
            if ("PERCENT".equalsIgnoreCase(coupon.discountType())) {
                rawCouponPaise = Math.round(eligibleBaseSumPaise * coupon.discountValue().doubleValue() / 100.0);
            } else {
                rawCouponPaise = toPaise(coupon.discountValue());
            }
            if (coupon.maxDiscountAmount() != null && coupon.maxDiscountAmount().signum() > 0) {
                rawCouponPaise = Math.min(rawCouponPaise, toPaise(coupon.maxDiscountAmount()));
            }
            couponDiscountTotalPaise = Math.min(rawCouponPaise, eligibleBaseSumPaise);
            if (couponDiscountTotalPaise > 0L) {
                appliedCouponCode = coupon.code();
                distributeCouponAcrossEligibleLines(evaluated, eligibleBaseSumPaise, couponDiscountTotalPaise);
            }
        }

        // Compute per-line tax & final line totals strictly on discounted taxable amount (Scenario 3.20)
        List<FinalLineResult> finalLines = new ArrayList<>(evaluated.size());
        BigDecimal totalGross = BigDecimal.ZERO.setScale(2);
        BigDecimal totalDiscount = BigDecimal.ZERO.setScale(2);
        BigDecimal totalTax = BigDecimal.ZERO.setScale(2);
        BigDecimal totalGrand = BigDecimal.ZERO.setScale(2);
        for (EvaluatedOrderLine line : evaluated) {
            BigDecimal unitPriceSnapshot = BigDecimal.valueOf(line.unitGrossPaise(), 2);
            BigDecimal gross = BigDecimal.valueOf(line.grossPaise(), 2);
            BigDecimal discount = BigDecimal.valueOf(line.promoDiscountPaise() + line.couponDiscountPaise(), 2);
            BigDecimal taxable = gross.subtract(discount).max(BigDecimal.ZERO.setScale(2));
            BigDecimal cgst = percent(taxable, line.item().cgstRate());
            BigDecimal sgst = percent(taxable, line.item().sgstRate());
            BigDecimal vat = percent(taxable, line.item().vatRate());
            BigDecimal total = taxable.add(cgst).add(sgst).add(vat).setScale(2, RoundingMode.HALF_UP);

            totalGross = totalGross.add(gross);
            totalDiscount = totalDiscount.add(discount);
            totalTax = totalTax.add(cgst).add(sgst).add(vat);
            totalGrand = totalGrand.add(total);

            finalLines.add(new FinalLineResult(
                    line.req(),
                    line.item(),
                    line.eval(),
                    line.quantity(),
                    line.promoUnits(),
                    unitPriceSnapshot,
                    gross,
                    discount,
                    BigDecimal.valueOf(line.promoDiscountPaise(), 2),
                    BigDecimal.valueOf(line.couponDiscountPaise(), 2),
                    cgst,
                    sgst,
                    vat,
                    total,
                    line.chosenComponents(),
                    line.comboUpgradeDeltaPaise()));
        }

        return new OrderPricingResult(
                finalLines,
                totalGross,
                totalDiscount,
                totalTax,
                totalGrand,
                appliedCouponCode,
                BigDecimal.valueOf(couponDiscountTotalPaise, 2));
    }

    private void distributeCouponAcrossEligibleLines(List<EvaluatedOrderLine> lines,
            long eligibleBaseSumPaise, long couponDiscountTotalPaise) {
        long distributed = 0L;
        int lastEligibleIdx = -1;
        for (int i = 0; i < lines.size(); i++) {
            if (lines.get(i).couponEligibleBasePaise() > 0L) {
                lastEligibleIdx = i;
            }
        }
        for (int i = 0; i < lines.size(); i++) {
            EvaluatedOrderLine line = lines.get(i);
            long eligible = line.couponEligibleBasePaise();
            if (eligible <= 0L) continue;
            long share = (i == lastEligibleIdx)
                    ? (couponDiscountTotalPaise - distributed)
                    : Math.round((double) couponDiscountTotalPaise * (double) eligible / (double) eligibleBaseSumPaise);
            share = Math.max(0L, Math.min(eligible, share));
            distributed += share;
            lines.set(i, line.withCouponDiscount(share));
        }
    }

    private ItemPromoEvaluation evaluateSingleItem(
            String hotelId,
            CatalogItemInput item,
            Map<String, CatalogItemInput> itemMap,
            Map<String, Integer> prepTimes,
            PromoScheduleConfig config,
            ZonedDateTime now) {

        long basePricePaise = toPaise(item.price());
        if (!config.combosHappyHourEnabled()) {
            long effective = applyPercentDiscount(basePricePaise, item.discountPercent());
            long savings = Math.max(0L, basePricePaise - effective);
            return new ItemPromoEvaluation(
                    item.id(),
                    savings > 0,
                    savings > 0 ? "ITEM_DISCOUNT" : "NONE",
                    savings > 0 ? formatPercentBadge(item.discountPercent()) : null,
                    DISCOUNT_SCOPE_BASE_ITEM_ONLY,
                    basePricePaise,
                    effective,
                    savings,
                    null,
                    null,
                    "ACTIVE",
                    null,
                    item.available(),
                    item.available() ? null : "Sold out",
                    false,
                    List.of(),
                    List.of(),
                    null);
        }

        // 1. Scheduled Menu window check (Scenario 3.2, 3.9, 3.16, 3.23)
        ScheduleEvaluation scheduleEval = evaluateSchedules(item, config.scheduledMenus(), now);
        boolean orderable = item.available() && scheduleEval.active();
        String unavailableReason = !item.available() ? "Sold out" : scheduleEval.blockReason();

        // 2. Combo bundle check (Scenario 3.4, 3.8, 3.15, 3.21, 3.22)
        ComboBundleRule combo = findComboRule(config, item.id());
        boolean isCombo = combo != null && combo.active();
        List<ComboComponentPreview> requiredComponents = List.of();
        List<ComboChoiceGroupView> choiceGroupViews = List.of();
        Integer comboMaxQty = null;

        if (isCombo) {
            List<ComboComponentPreview> reqList = new ArrayList<>();
            boolean missingOrSoldOutChild = false;
            String childFailReason = null;
            for (String childId : combo.requiredItemIds()) {
                CatalogItemInput child = itemMap.get(childId);
                if (child == null) {
                    missingOrSoldOutChild = true;
                    childFailReason = "Included combo dish unavailable";
                    reqList.add(new ComboComponentPreview(childId, "Unavailable Item", "ALL", null, false));
                } else {
                    if (!child.available()) {
                        missingOrSoldOutChild = true;
                        childFailReason = child.name() + " sold out";
                    }
                    Integer childPrep = prepTimes.get(child.id());
                    reqList.add(new ComboComponentPreview(
                            child.id(), child.name(), child.kitchenStation(), childPrep, child.available()));
                }
            }
            requiredComponents = List.copyOf(reqList);

            List<ComboChoiceGroupView> groupsOut = new ArrayList<>();
            for (ComboChoiceGroup group : combo.choiceGroups()) {
                List<ComboChoiceOptionView> optsOut = new ArrayList<>();
                boolean hasAvailableOpt = false;
                for (ComboChoiceOption opt : group.options()) {
                    CatalogItemInput child = itemMap.get(opt.menuItemId());
                    boolean optAvail = child != null && child.available();
                    if (optAvail) hasAvailableOpt = true;
                    String label = (opt.label() != null && !opt.label().isBlank())
                            ? opt.label()
                            : (child != null ? child.name() : "Option");
                    optsOut.add(new ComboChoiceOptionView(
                            opt.menuItemId(),
                            label,
                            Math.max(0L, opt.priceDeltaPaise()),
                            optAvail,
                            child == null ? "ALL" : child.kitchenStation(),
                            child == null ? null : prepTimes.get(child.id())));
                }
                if (group.required() && !hasAvailableOpt) {
                    missingOrSoldOutChild = true;
                    if (childFailReason == null) {
                        childFailReason = "No available choices for " + group.label();
                    }
                }
                groupsOut.add(new ComboChoiceGroupView(
                        group.id(), group.label(), group.required(), List.copyOf(optsOut)));
            }
            choiceGroupViews = List.copyOf(groupsOut);
            comboMaxQty = combo.maxQtyPerOrder();

            if (missingOrSoldOutChild) {
                orderable = false;
                unavailableReason = childFailReason;
            }

            long comboEffectivePaise = computeRulePrice(basePricePaise, combo.discountType(), combo.discountValue());
            long comboSavings = Math.max(0L, basePricePaise - comboEffectivePaise);
            String comboBadge = comboSavings > 0
                    ? ("Combo · Save ₹" + BigDecimal.valueOf(comboSavings, 2).stripTrailingZeros().toPlainString())
                    : "Combo Meal";
            return new ItemPromoEvaluation(
                    item.id(),
                    true,
                    "COMBO",
                    comboBadge,
                    DISCOUNT_SCOPE_BASE_ITEM_ONLY,
                    basePricePaise,
                    comboEffectivePaise,
                    comboSavings,
                    null,
                    comboMaxQty,
                    scheduleEval.status(),
                    scheduleEval.label(),
                    orderable,
                    unavailableReason,
                    true,
                    requiredComponents,
                    choiceGroupViews,
                    null);
        }

        // 3. Happy Hour check (Scenario 3.1, 3.2, 3.5, 3.17, 3.18)
        HappyHourMatch hhMatch = findBestActiveHappyHour(item, config.happyHours(), basePricePaise, now);
        if (hhMatch != null && hhMatch.savingsPaise() > 0L) {
            return new ItemPromoEvaluation(
                    item.id(),
                    true,
                    "HAPPY_HOUR",
                    hhMatch.label(),
                    DISCOUNT_SCOPE_BASE_ITEM_ONLY,
                    basePricePaise,
                    hhMatch.effectivePricePaise(),
                    hhMatch.savingsPaise(),
                    hhMatch.endsAt(),
                    hhMatch.rule().maxQtyPerOrder(),
                    scheduleEval.status(),
                    scheduleEval.label(),
                    orderable,
                    unavailableReason,
                    false,
                    List.of(),
                    List.of(),
                    null);
        }

        // Check if there is an upcoming Happy Hour later today so UI can show "Happy Hour starts ..." (Scenario 3.23)
        String upcomingHappyHourLabel = findUpcomingHappyHourLabel(item, config.happyHours(), now);
        String finalScheduleLabel = scheduleEval.label() != null ? scheduleEval.label() : upcomingHappyHourLabel;

        // 4. Fallback to item.discountPercent
        long effective = applyPercentDiscount(basePricePaise, item.discountPercent());
        long savings = Math.max(0L, basePricePaise - effective);
        return new ItemPromoEvaluation(
                item.id(),
                savings > 0,
                savings > 0 ? "ITEM_DISCOUNT" : "NONE",
                savings > 0 ? formatPercentBadge(item.discountPercent()) : null,
                DISCOUNT_SCOPE_BASE_ITEM_ONLY,
                basePricePaise,
                effective,
                savings,
                null,
                null,
                scheduleEval.status(),
                finalScheduleLabel,
                orderable,
                unavailableReason,
                false,
                List.of(),
                List.of(),
                upcomingHappyHourLabel);
    }

    private ScheduleEvaluation evaluateSchedules(CatalogItemInput item,
            List<ScheduledMenuRule> rules, ZonedDateTime now) {
        if (rules == null || rules.isEmpty()) {
            return new ScheduleEvaluation(true, "ACTIVE", null, null);
        }
        List<ScheduledMenuRule> matching = rules.stream()
                .filter(r -> r.active() && matchesTarget(r.targetType(), r.targetIds(), item))
                .toList();
        if (matching.isEmpty()) {
            return new ScheduleEvaluation(true, "ACTIVE", null, null);
        }
        for (ScheduledMenuRule rule : matching) {
            if (isWindowActive(now, rule.startTime(), rule.endTime(), rule.daysOfWeek())) {
                return new ScheduleEvaluation(true, "ACTIVE",
                        rule.name() + " · " + formatTimeRange(rule.startTime(), rule.endTime()), null);
            }
        }
        // Not currently active; distinguish UPCOMING today vs ENDED
        LocalTime currentTime = now.toLocalTime();
        String todayDay = now.getDayOfWeek().name().substring(0, 3);
        for (ScheduledMenuRule rule : matching) {
            LocalTime start = parseTime(rule.startTime());
            boolean runsToday = rule.daysOfWeek().isEmpty() || rule.daysOfWeek().contains(todayDay);
            if (runsToday && start != null && currentTime.isBefore(start)) {
                return new ScheduleEvaluation(false, "UPCOMING",
                        rule.name() + " starts " + format12h(start),
                        rule.name() + " starts at " + format12h(start));
            }
        }
        ScheduledMenuRule first = matching.getFirst();
        LocalTime end = parseTime(first.endTime());
        String endLabel = end != null ? format12h(end) : first.endTime();
        return new ScheduleEvaluation(false, "ENDED",
                first.name() + " ended at " + endLabel,
                first.name() + " ended at " + endLabel);
    }

    private HappyHourMatch findBestActiveHappyHour(CatalogItemInput item, List<HappyHourRule> rules,
            long basePricePaise, ZonedDateTime now) {
        if (rules == null || rules.isEmpty()) return null;
        HappyHourMatch best = null;
        for (HappyHourRule rule : rules) {
            if (!rule.active()) continue;
            if (!matchesTarget(rule.targetType(), rule.targetIds(), item)) continue;
            if (!isWindowActive(now, rule.startTime(), rule.endTime(), rule.daysOfWeek())) continue;
            long candidatePrice = computeRulePrice(basePricePaise, rule.discountType(), rule.discountValue());
            long savings = Math.max(0L, basePricePaise - candidatePrice);
            if (savings <= 0L) continue;
            if (best == null || savings > best.savingsPaise()) {
                Instant endsAt = resolveWindowEndInstant(now, rule.startTime(), rule.endTime());
                String pctOrFlat = switch (rule.discountType()) {
                    case "PERCENT" -> rule.discountValue().stripTrailingZeros().toPlainString() + "% Off";
                    case "FLAT_AMOUNT", "FIXED_AMOUNT" -> "₹" + rule.discountValue().stripTrailingZeros().toPlainString() + " Off";
                    case "FIXED_PRICE" -> "₹" + rule.discountValue().stripTrailingZeros().toPlainString();
                    default -> "Offer";
                };
                best = new HappyHourMatch(rule, candidatePrice, savings, endsAt,
                        rule.name() + " · " + pctOrFlat);
            }
        }
        return best;
    }

    private String findUpcomingHappyHourLabel(CatalogItemInput item, List<HappyHourRule> rules, ZonedDateTime now) {
        if (rules == null || rules.isEmpty()) return null;
        LocalTime current = now.toLocalTime();
        String todayDay = now.getDayOfWeek().name().substring(0, 3);
        for (HappyHourRule rule : rules) {
            if (!rule.active()) continue;
            if (!matchesTarget(rule.targetType(), rule.targetIds(), item)) continue;
            boolean runsToday = rule.daysOfWeek().isEmpty() || rule.daysOfWeek().contains(todayDay);
            LocalTime start = parseTime(rule.startTime());
            if (runsToday && start != null && current.isBefore(start)) {
                return rule.name() + " starts " + format12h(start);
            }
        }
        return null;
    }

    public static boolean isWindowActive(ZonedDateTime now, String startStr, String endStr, List<String> days) {
        LocalTime start = parseTime(startStr);
        LocalTime end = parseTime(endStr);
        if (start == null || end == null || start.equals(end)) return false;
        LocalTime time = now.toLocalTime();
        String today = shortDay(now.getDayOfWeek());
        String yesterday = shortDay(now.minusDays(1).getDayOfWeek());
        if (start.isBefore(end)) {
            boolean dayOk = days == null || days.isEmpty() || days.contains(today);
            return dayOk && !time.isBefore(start) && time.isBefore(end);
        }
        // Overnight window wrapping past midnight (e.g., 22:00 - 01:00)
        boolean todayStartOk = (days == null || days.isEmpty() || days.contains(today)) && !time.isBefore(start);
        boolean yesterdayEndOk = (days == null || days.isEmpty() || days.contains(yesterday)) && time.isBefore(end);
        return todayStartOk || yesterdayEndOk;
    }

    private static Instant resolveWindowEndInstant(ZonedDateTime now, String startStr, String endStr) {
        LocalTime start = parseTime(startStr);
        LocalTime end = parseTime(endStr);
        if (start == null || end == null) return null;
        LocalDate endDate = now.toLocalDate();
        if (!start.isBefore(end) && !now.toLocalTime().isBefore(start)) {
            endDate = endDate.plusDays(1);
        }
        return ZonedDateTime.of(endDate, end, now.getZone()).toInstant();
    }

    private static boolean matchesTarget(String targetType, List<String> targetIds, CatalogItemInput item) {
        String type = targetType == null ? "ALL" : targetType.trim().toUpperCase(Locale.ROOT);
        if ("ALL".equals(type)) return true;
        if (targetIds == null || targetIds.isEmpty()) return false;
        if ("CATEGORY".equals(type)) {
            return item.categoryId() != null && targetIds.contains(item.categoryId());
        }
        if ("ITEM".equals(type)) {
            return targetIds.contains(item.id());
        }
        return false;
    }

    private static ComboBundleRule findComboRule(PromoScheduleConfig config, String itemId) {
        if (config == null || config.combos() == null) return null;
        for (ComboBundleRule rule : config.combos()) {
            if (rule.comboItemId().equals(itemId)) return rule;
        }
        return null;
    }

    private static long computeRulePrice(long basePaise, String discountType, BigDecimal value) {
        if (value == null || value.signum() < 0) return basePaise;
        String mode = discountType == null ? "PERCENT" : discountType.trim().toUpperCase(Locale.ROOT);
        return switch (mode) {
            case "PERCENT" -> applyPercentDiscount(basePaise, value);
            case "FLAT_AMOUNT", "FIXED_AMOUNT" -> Math.max(0L, basePaise - toPaise(value));
            case "FIXED_PRICE" -> Math.min(basePaise, toPaise(value));
            default -> basePaise;
        };
    }

    private static long applyPercentDiscount(long basePaise, BigDecimal percentVal) {
        if (percentVal == null || percentVal.signum() <= 0) return basePaise;
        BigDecimal clamped = percentVal.min(ONE_HUNDRED).max(BigDecimal.ZERO);
        BigDecimal gross = BigDecimal.valueOf(basePaise, 2);
        BigDecimal disc = gross.multiply(clamped).divide(ONE_HUNDRED, 2, RoundingMode.HALF_UP);
        return Math.max(0L, toPaise(gross.subtract(disc)));
    }

    private HotelRulesSnapshot getHotelRules(String hotelId) {
        CachedHotelRules cached = hotelRulesCache.get(hotelId);
        if (cached != null && cached.cachedAt().isAfter(Instant.now().minusSeconds(10))) {
            return new HotelRulesSnapshot(cached.config(), cached.zoneId());
        }
        Hotel hotel = hotels.findById(hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
        PromoScheduleConfig config = extractConfig(hotel.getReceiptDetails());
        ZoneId zoneId;
        try {
            zoneId = ZoneId.of(hotel.getTimezone());
        } catch (Exception ex) {
            zoneId = ZoneId.of("Asia/Kolkata");
        }
        hotelRulesCache.put(hotelId, new CachedHotelRules(config, zoneId, Instant.now()));
        return new HotelRulesSnapshot(config, zoneId);
    }

    private record HotelRulesSnapshot(PromoScheduleConfig config, ZoneId zoneId) { }

    private record ScheduleEvaluation(boolean active, String status, String label, String blockReason) { }

    private record HappyHourMatch(HappyHourRule rule, long effectivePricePaise, long savingsPaise,
            Instant endsAt, String label) { }

    // --- Validation & JSONB serialization helpers ---

    private List<HappyHourRule> validateAndNormalizeHappyHours(List<HappyHourRule> input) {
        List<HappyHourRule> out = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (HappyHourRule rule : input) {
            if (rule == null) continue;
            String name = cleanRequired(rule.name(), "Happy Hour name is required", 80);
            String id = cleanId(rule.id(), "hh-" + (out.size() + 1));
            if (!ids.add(id)) id = id + "-" + (out.size() + 1);
            String start = validateTime(rule.startTime(), "Happy Hour start time");
            String end = validateTime(rule.endTime(), "Happy Hour end time");
            if (start.equals(end)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Happy Hour start and end times cannot be identical");
            }
            String type = normalizeDiscountType(rule.discountType(), Set.of("PERCENT", "FLAT_AMOUNT", "FIXED_PRICE"));
            BigDecimal val = validateDiscountValue(type, rule.discountValue());
            String targetType = normalizeTargetType(rule.targetType());
            List<String> targetIds = cleanStringList(rule.targetIds(), 100);
            if (!"ALL".equals(targetType) && targetIds.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Select at least one item or category for Happy Hour '" + name + "'");
            }
            List<String> days = cleanDays(rule.daysOfWeek());
            Integer maxQty = rule.maxQtyPerOrder() != null && rule.maxQtyPerOrder() > 0
                    ? Math.min(rule.maxQtyPerOrder(), 50)
                    : null;
            out.add(new HappyHourRule(id, name, type, val, start, end, days, targetType, targetIds, maxQty, rule.active()));
        }
        return out;
    }

    private List<ScheduledMenuRule> validateAndNormalizeScheduledMenus(List<ScheduledMenuRule> input) {
        List<ScheduledMenuRule> out = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (ScheduledMenuRule rule : input) {
            if (rule == null) continue;
            String name = cleanRequired(rule.name(), "Schedule name is required", 80);
            String id = cleanId(rule.id(), "sch-" + (out.size() + 1));
            if (!ids.add(id)) id = id + "-" + (out.size() + 1);
            String start = validateTime(rule.startTime(), "Schedule start time");
            String end = validateTime(rule.endTime(), "Schedule end time");
            if (start.equals(end)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Schedule start and end times cannot be identical");
            }
            String targetType = normalizeTargetType(rule.targetType());
            if ("ALL".equals(targetType)) targetType = "CATEGORY";
            List<String> targetIds = cleanStringList(rule.targetIds(), 100);
            if (targetIds.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Select at least one category or item for schedule '" + name + "'");
            }
            out.add(new ScheduledMenuRule(id, name, start, end, cleanDays(rule.daysOfWeek()),
                    targetType, targetIds, rule.active()));
        }
        return out;
    }

    private List<ComboBundleRule> validateAndNormalizeCombos(List<ComboBundleRule> input) {
        List<ComboBundleRule> out = new ArrayList<>();
        Set<String> seenComboIds = new HashSet<>();
        for (ComboBundleRule rule : input) {
            if (rule == null || rule.comboItemId() == null || rule.comboItemId().isBlank()) continue;
            String comboItemId = rule.comboItemId().trim();
            if (!seenComboIds.add(comboItemId)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Duplicate combo configuration for item " + comboItemId);
            }
            List<String> reqIds = cleanStringList(rule.requiredItemIds(), 25).stream()
                    .filter(id -> !id.equals(comboItemId))
                    .toList();
            List<ComboChoiceGroup> groups = new ArrayList<>();
            if (rule.choiceGroups() != null) {
                for (ComboChoiceGroup group : rule.choiceGroups()) {
                    if (group == null) continue;
                    String gLabel = cleanRequired(group.label(), "Combo choice group label is required", 60);
                    String gId = cleanId(group.id(), "grp-" + (groups.size() + 1));
                    List<ComboChoiceOption> opts = new ArrayList<>();
                    if (group.options() != null) {
                        for (ComboChoiceOption opt : group.options()) {
                            if (opt == null || opt.menuItemId() == null || opt.menuItemId().isBlank()) continue;
                            if (opt.menuItemId().trim().equals(comboItemId)) continue;
                            long delta = Math.max(0L, opt.priceDeltaPaise());
                            String label = opt.label() == null ? "" : opt.label().trim();
                            opts.add(new ComboChoiceOption(opt.menuItemId().trim(), label, delta));
                        }
                    }
                    if (opts.isEmpty()) {
                        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                                "Combo group '" + gLabel + "' must contain at least one choice item");
                    }
                    groups.add(new ComboChoiceGroup(gId, gLabel, group.required(), opts));
                }
            }
            if (reqIds.isEmpty() && groups.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Combo must include at least one dish or choice group");
            }
            String dType = normalizeDiscountType(rule.discountType(),
                    Set.of("NONE", "PERCENT", "FLAT_AMOUNT", "FIXED_PRICE"));
            BigDecimal dVal = "NONE".equals(dType)
                    ? BigDecimal.ZERO
                    : validateDiscountValue(dType, rule.discountValue());
            Integer maxQty = rule.maxQtyPerOrder() != null && rule.maxQtyPerOrder() > 0
                    ? Math.min(rule.maxQtyPerOrder(), 50)
                    : null;
            out.add(new ComboBundleRule(comboItemId, reqIds, groups, dType, dVal, maxQty, rule.active()));
        }
        return out;
    }

    private List<CouponRule> validateAndNormalizeCoupons(List<CouponRule> input) {
        List<CouponRule> out = new ArrayList<>();
        Set<String> seenCodes = new HashSet<>();
        for (CouponRule rule : input) {
            if (rule == null) continue;
            String code = cleanRequired(rule.code(), "Coupon code is required", 24)
                    .toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9_-]", "");
            if (code.length() < 3) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Coupon code must be at least 3 alphanumeric characters");
            }
            if (!seenCodes.add(code)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Duplicate coupon code: " + code);
            }
            String dType = normalizeDiscountType(rule.discountType(), Set.of("PERCENT", "FLAT_AMOUNT"));
            BigDecimal dVal = validateDiscountValue(dType, rule.discountValue());
            BigDecimal minSpend = rule.minSpendAmount() == null
                    ? BigDecimal.ZERO.setScale(2)
                    : rule.minSpendAmount().max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP);
            BigDecimal maxDisc = rule.maxDiscountAmount() != null && rule.maxDiscountAmount().signum() > 0
                    ? rule.maxDiscountAmount().setScale(2, RoundingMode.HALF_UP)
                    : null;
            out.add(new CouponRule(code, dType, dVal, minSpend, maxDisc, rule.active()));
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private List<HappyHourRule> parseHappyHours(Object raw) {
        if (!(raw instanceof List<?> list)) return List.of();
        List<HappyHourRule> out = new ArrayList<>();
        for (Object entry : list) {
            if (!(entry instanceof Map<?, ?> map)) continue;
            out.add(new HappyHourRule(
                    str(map.get("id"), "hh-" + (out.size() + 1)),
                    str(map.get("name"), "Happy Hour"),
                    str(map.get("discountType"), "PERCENT"),
                    dec(map.get("discountValue"), BigDecimal.ZERO),
                    str(map.get("startTime"), "16:00"),
                    str(map.get("endTime"), "19:00"),
                    strList(map.get("daysOfWeek")),
                    str(map.get("targetType"), "ALL"),
                    strList(map.get("targetIds")),
                    intOrNull(map.get("maxQtyPerOrder")),
                    bool(map.get("active"), true)));
        }
        return List.copyOf(out);
    }

    @SuppressWarnings("unchecked")
    private List<ScheduledMenuRule> parseScheduledMenus(Object raw) {
        if (!(raw instanceof List<?> list)) return List.of();
        List<ScheduledMenuRule> out = new ArrayList<>();
        for (Object entry : list) {
            if (!(entry instanceof Map<?, ?> map)) continue;
            out.add(new ScheduledMenuRule(
                    str(map.get("id"), "sch-" + (out.size() + 1)),
                    str(map.get("name"), "Scheduled Menu"),
                    str(map.get("startTime"), "07:00"),
                    str(map.get("endTime"), "11:00"),
                    strList(map.get("daysOfWeek")),
                    str(map.get("targetType"), "CATEGORY"),
                    strList(map.get("targetIds")),
                    bool(map.get("active"), true)));
        }
        return List.copyOf(out);
    }

    @SuppressWarnings("unchecked")
    private List<ComboBundleRule> parseCombos(Object raw) {
        if (!(raw instanceof List<?> list)) return List.of();
        List<ComboBundleRule> out = new ArrayList<>();
        for (Object entry : list) {
            if (!(entry instanceof Map<?, ?> map)) continue;
            String comboItemId = str(map.get("comboItemId"), "");
            if (comboItemId.isBlank()) continue;
            List<ComboChoiceGroup> groups = new ArrayList<>();
            if (map.get("choiceGroups") instanceof List<?> rawGroups) {
                for (Object gObj : rawGroups) {
                    if (!(gObj instanceof Map<?, ?> gMap)) continue;
                    List<ComboChoiceOption> opts = new ArrayList<>();
                    if (gMap.get("options") instanceof List<?> rawOpts) {
                        for (Object oObj : rawOpts) {
                            if (!(oObj instanceof Map<?, ?> oMap)) continue;
                            String mId = str(oMap.get("menuItemId"), "");
                            if (mId.isBlank()) continue;
                            opts.add(new ComboChoiceOption(
                                    mId,
                                    str(oMap.get("label"), ""),
                                    longVal(oMap.get("priceDeltaPaise"), 0L)));
                        }
                    }
                    groups.add(new ComboChoiceGroup(
                            str(gMap.get("id"), "grp-" + (groups.size() + 1)),
                            str(gMap.get("label"), "Choose Option"),
                            bool(gMap.get("required"), true),
                            List.copyOf(opts)));
                }
            }
            out.add(new ComboBundleRule(
                    comboItemId,
                    strList(map.get("requiredItemIds")),
                    List.copyOf(groups),
                    str(map.get("discountType"), "NONE"),
                    dec(map.get("discountValue"), BigDecimal.ZERO),
                    intOrNull(map.get("maxQtyPerOrder")),
                    bool(map.get("active"), true)));
        }
        return List.copyOf(out);
    }

    @SuppressWarnings("unchecked")
    private List<CouponRule> parseCoupons(Object raw) {
        if (!(raw instanceof List<?> list)) return List.of();
        List<CouponRule> out = new ArrayList<>();
        for (Object entry : list) {
            if (!(entry instanceof Map<?, ?> map)) continue;
            String code = str(map.get("code"), "");
            if (code.isBlank()) continue;
            out.add(new CouponRule(
                    code.toUpperCase(Locale.ROOT),
                    str(map.get("discountType"), "FLAT_AMOUNT"),
                    dec(map.get("discountValue"), BigDecimal.ZERO),
                    dec(map.get("minSpendAmount"), BigDecimal.ZERO),
                    map.get("maxDiscountAmount") == null ? null : dec(map.get("maxDiscountAmount"), null),
                    bool(map.get("active"), true)));
        }
        return List.copyOf(out);
    }

    private List<Map<String, Object>> serializeHappyHours(List<HappyHourRule> rules) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (HappyHourRule r : rules) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.id());
            m.put("name", r.name());
            m.put("discountType", r.discountType());
            m.put("discountValue", r.discountValue());
            m.put("startTime", r.startTime());
            m.put("endTime", r.endTime());
            m.put("daysOfWeek", r.daysOfWeek());
            m.put("targetType", r.targetType());
            m.put("targetIds", r.targetIds());
            if (r.maxQtyPerOrder() != null) m.put("maxQtyPerOrder", r.maxQtyPerOrder());
            m.put("active", r.active());
            out.add(m);
        }
        return out;
    }

    private List<Map<String, Object>> serializeScheduledMenus(List<ScheduledMenuRule> rules) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (ScheduledMenuRule r : rules) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", r.id());
            m.put("name", r.name());
            m.put("startTime", r.startTime());
            m.put("endTime", r.endTime());
            m.put("daysOfWeek", r.daysOfWeek());
            m.put("targetType", r.targetType());
            m.put("targetIds", r.targetIds());
            m.put("active", r.active());
            out.add(m);
        }
        return out;
    }

    private List<Map<String, Object>> serializeCombos(List<ComboBundleRule> rules) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (ComboBundleRule r : rules) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("comboItemId", r.comboItemId());
            m.put("requiredItemIds", r.requiredItemIds());
            List<Map<String, Object>> groups = new ArrayList<>();
            for (ComboChoiceGroup g : r.choiceGroups()) {
                Map<String, Object> gm = new LinkedHashMap<>();
                gm.put("id", g.id());
                gm.put("label", g.label());
                gm.put("required", g.required());
                List<Map<String, Object>> opts = new ArrayList<>();
                for (ComboChoiceOption o : g.options()) {
                    Map<String, Object> om = new LinkedHashMap<>();
                    om.put("menuItemId", o.menuItemId());
                    om.put("label", o.label());
                    om.put("priceDeltaPaise", o.priceDeltaPaise());
                    opts.add(om);
                }
                gm.put("options", opts);
                groups.add(gm);
            }
            m.put("choiceGroups", groups);
            m.put("discountType", r.discountType());
            m.put("discountValue", r.discountValue());
            if (r.maxQtyPerOrder() != null) m.put("maxQtyPerOrder", r.maxQtyPerOrder());
            m.put("active", r.active());
            out.add(m);
        }
        return out;
    }

    private List<Map<String, Object>> serializeCoupons(List<CouponRule> rules) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (CouponRule r : rules) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", r.code());
            m.put("discountType", r.discountType());
            m.put("discountValue", r.discountValue());
            m.put("minSpendAmount", r.minSpendAmount());
            if (r.maxDiscountAmount() != null) m.put("maxDiscountAmount", r.maxDiscountAmount());
            m.put("active", r.active());
            out.add(m);
        }
        return out;
    }

    private static String shortDay(DayOfWeek dow) {
        return dow.name().substring(0, 3);
    }

    private static LocalTime parseTime(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return LocalTime.parse(raw.trim(), TIME_24H);
        } catch (Exception ex) {
            return null;
        }
    }

    private static String formatTimeRange(String startStr, String endStr) {
        LocalTime start = parseTime(startStr);
        LocalTime end = parseTime(endStr);
        if (start == null || end == null) return startStr + "–" + endStr;
        return format12h(start) + " – " + format12h(end);
    }

    private static String format12h(LocalTime time) {
        return time.format(TIME_12H);
    }

    private static String formatPercentBadge(BigDecimal pct) {
        if (pct == null || pct.signum() <= 0) return null;
        return pct.stripTrailingZeros().toPlainString() + "% Off";
    }

    private static BigDecimal percent(BigDecimal amount, BigDecimal rate) {
        return amount.multiply(rate).divide(ONE_HUNDRED, 2, RoundingMode.HALF_UP);
    }

    private static long toPaise(BigDecimal amount) {
        if (amount == null) return 0L;
        return amount.movePointRight(2).setScale(0, RoundingMode.HALF_UP).longValueExact();
    }

    private static String cleanRequired(String val, String message, int maxLen) {
        if (val == null || val.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
        }
        String clean = val.trim();
        return clean.length() > maxLen ? clean.substring(0, maxLen) : clean;
    }

    private static String cleanId(String val, String fallback) {
        if (val == null || val.isBlank()) return fallback;
        String clean = val.trim().replaceAll("[^A-Za-z0-9_-]", "");
        return clean.isEmpty() ? fallback : (clean.length() > 48 ? clean.substring(0, 48) : clean);
    }

    private static String validateTime(String raw, String label) {
        LocalTime t = parseTime(raw);
        if (t == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, label + " must be in HH:mm format");
        }
        return t.format(TIME_24H);
    }

    private static String normalizeDiscountType(String raw, Set<String> allowed) {
        String norm = raw == null ? "PERCENT" : raw.trim().toUpperCase(Locale.ROOT);
        if ("FIXED_AMOUNT".equals(norm)) norm = "FLAT_AMOUNT";
        if (!allowed.contains(norm)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported discount type: " + norm);
        }
        return norm;
    }

    private static BigDecimal validateDiscountValue(String type, BigDecimal value) {
        if (value == null || value.signum() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Discount value cannot be negative");
        }
        if ("PERCENT".equals(type)) {
            if (value.compareTo(BigDecimal.ZERO) <= 0 || value.compareTo(ONE_HUNDRED) > 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Percentage discount must be between 0.01 and 100");
            }
        } else if ("FLAT_AMOUNT".equals(type) && value.signum() <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Flat discount amount must be greater than zero");
        }
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private static String normalizeTargetType(String raw) {
        String norm = raw == null ? "ALL" : raw.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("ALL", "CATEGORY", "ITEM").contains(norm)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported target type: " + norm);
        }
        return norm;
    }

    private static List<String> cleanStringList(List<String> raw, int max) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<String> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String item : raw) {
            if (item == null || item.isBlank()) continue;
            String t = item.trim();
            if (seen.add(t)) {
                out.add(t);
                if (out.size() >= max) break;
            }
        }
        return List.copyOf(out);
    }

    private static List<String> cleanDays(List<String> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        Set<String> valid = Set.of("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN");
        List<String> out = new ArrayList<>();
        for (String d : raw) {
            if (d == null || d.isBlank()) continue;
            String u = d.trim().toUpperCase(Locale.ROOT);
            if (u.length() > 3) u = u.substring(0, 3);
            if (valid.contains(u) && !out.contains(u)) {
                out.add(u);
            }
        }
        return List.copyOf(out);
    }

    private static boolean bool(Object raw, boolean def) {
        return raw instanceof Boolean b ? b : def;
    }

    private static String str(Object raw, String def) {
        return raw instanceof String s && !s.isBlank() ? s.trim() : def;
    }

    private static List<String> strList(Object raw) {
        if (!(raw instanceof List<?> list)) return List.of();
        List<String> out = new ArrayList<>();
        for (Object item : list) {
            if (item instanceof String s && !s.isBlank()) {
                out.add(s.trim());
            }
        }
        return List.copyOf(out);
    }

    private static BigDecimal dec(Object raw, BigDecimal def) {
        if (raw == null) return def;
        if (raw instanceof Number n) return new BigDecimal(n.toString());
        if (raw instanceof String s) {
            try { return new BigDecimal(s.trim()); } catch (NumberFormatException ignored) { return def; }
        }
        return def;
    }

    private static Integer intOrNull(Object raw) {
        if (raw instanceof Number n) return n.intValue();
        if (raw instanceof String s) {
            try { return Integer.valueOf(s.trim()); } catch (NumberFormatException ignored) { return null; }
        }
        return null;
    }

    private static long longVal(Object raw, long def) {
        if (raw instanceof Number n) return n.longValue();
        if (raw instanceof String s) {
            try { return Long.parseLong(s.trim()); } catch (NumberFormatException ignored) { return def; }
        }
        return def;
    }

    // --- Public Contracts & Exceptions ---

    public record PromoScheduleConfig(
            boolean combosHappyHourEnabled,
            List<HappyHourRule> happyHours,
            List<ScheduledMenuRule> scheduledMenus,
            List<ComboBundleRule> combos,
            List<CouponRule> coupons) implements java.io.Serializable {
        public static PromoScheduleConfig empty() {
            return new PromoScheduleConfig(true, List.of(), List.of(), List.of(), List.of());
        }
    }

    public record PromoScheduleConfigPatch(
            List<HappyHourRule> happyHours,
            List<ScheduledMenuRule> scheduledMenus,
            List<ComboBundleRule> combos,
            List<CouponRule> coupons) { }

    public record HappyHourRule(
            String id,
            String name,
            String discountType,
            BigDecimal discountValue,
            String startTime,
            String endTime,
            List<String> daysOfWeek,
            String targetType,
            List<String> targetIds,
            Integer maxQtyPerOrder,
            boolean active) implements java.io.Serializable { }

    public record ScheduledMenuRule(
            String id,
            String name,
            String startTime,
            String endTime,
            List<String> daysOfWeek,
            String targetType,
            List<String> targetIds,
            boolean active) implements java.io.Serializable { }

    public record ComboBundleRule(
            String comboItemId,
            List<String> requiredItemIds,
            List<ComboChoiceGroup> choiceGroups,
            String discountType,
            BigDecimal discountValue,
            Integer maxQtyPerOrder,
            boolean active) implements java.io.Serializable { }

    public record ComboChoiceGroup(
            String id,
            String label,
            boolean required,
            List<ComboChoiceOption> options) implements java.io.Serializable { }

    public record ComboChoiceOption(
            String menuItemId,
            String label,
            long priceDeltaPaise) implements java.io.Serializable { }

    public record CouponRule(
            String code,
            String discountType,
            BigDecimal discountValue,
            BigDecimal minSpendAmount,
            BigDecimal maxDiscountAmount,
            boolean active) implements java.io.Serializable { }

    public record CouponSummaryDto(
            String code,
            String discountType,
            BigDecimal discountValue,
            long minSpendPaise,
            Long maxDiscountPaise) implements java.io.Serializable { }

    public record CatalogItemInput(
            String id,
            String categoryId,
            String name,
            BigDecimal price,
            boolean available,
            BigDecimal discountPercent,
            BigDecimal cgstRate,
            BigDecimal sgstRate,
            BigDecimal vatRate,
            String kitchenStation) { }

    public record ComboComponentPreview(
            String menuItemId,
            String name,
            String kitchenStation,
            Integer prepTimeMinutes,
            boolean available) implements java.io.Serializable { }

    public record ComboChoiceOptionView(
            String menuItemId,
            String label,
            long priceDeltaPaise,
            boolean available,
            String kitchenStation,
            Integer prepTimeMinutes) implements java.io.Serializable { }

    public record ComboChoiceGroupView(
            String id,
            String label,
            boolean required,
            List<ComboChoiceOptionView> options) implements java.io.Serializable { }

    public record ItemPromoEvaluation(
            String itemId,
            boolean promoApplied,
            String promoSource,
            String promoBadge,
            String discountScope,
            long basePricePaise,
            long effectiveUnitPricePaise,
            long promoSavingsPaise,
            Instant happyHourEndsAt,
            Integer maxPromoQtyPerOrder,
            String scheduleStatus,
            String scheduleLabel,
            boolean orderable,
            String unavailableReason,
            boolean isCombo,
            List<ComboComponentPreview> comboComponents,
            List<ComboChoiceGroupView> comboChoiceGroups,
            String promoLabel) implements java.io.Serializable { }

    public record OrderLinePricingRequest(
            String menuItemId,
            int quantity,
            long addonUnitDeltaPaise,
            List<String> addonNames,
            String notes,
            Map<String, String> comboSelections,
            Long expectedUnitPricePaise) { }

    public record ResolvedComboComponent(
            String menuItemId,
            String name,
            String kitchenStation,
            long priceDeltaPaise,
            boolean requiredComponent) implements java.io.Serializable { }

    public record PriceMismatch(
            String menuItemId,
            String name,
            long expectedUnitPricePaise,
            long currentUnitPricePaise,
            String reason) implements java.io.Serializable { }

    private record EvaluatedOrderLine(
            OrderLinePricingRequest req,
            CatalogItemInput item,
            ItemPromoEvaluation eval,
            int quantity,
            int promoUnits,
            long unitGrossPaise,
            long grossPaise,
            long promoDiscountPaise,
            long couponDiscountPaise,
            long netBeforeCouponPaise,
            long couponEligibleBasePaise,
            List<ResolvedComboComponent> chosenComponents,
            long comboUpgradeDeltaPaise) {
        EvaluatedOrderLine withCouponDiscount(long couponSharePaise) {
            return new EvaluatedOrderLine(req, item, eval, quantity, promoUnits, unitGrossPaise, grossPaise,
                    promoDiscountPaise, couponSharePaise, netBeforeCouponPaise, couponEligibleBasePaise,
                    chosenComponents, comboUpgradeDeltaPaise);
        }
    }

    public record FinalLineResult(
            OrderLinePricingRequest request,
            CatalogItemInput item,
            ItemPromoEvaluation evaluation,
            int quantity,
            int promoUnits,
            BigDecimal unitPriceSnapshot,
            BigDecimal gross,
            BigDecimal discount,
            BigDecimal promoDiscount,
            BigDecimal couponDiscount,
            BigDecimal cgst,
            BigDecimal sgst,
            BigDecimal vat,
            BigDecimal total,
            List<ResolvedComboComponent> comboComponents,
            long comboUpgradeDeltaPaise) {
        /** Builds the human-readable addon list stored on order_item.addons (for KDS, KOT & receipts). */
        public List<String> buildStoredAddons() {
            List<String> combined = new ArrayList<>();
            if (comboComponents != null) {
                for (ResolvedComboComponent comp : comboComponents) {
                    String stationSuffix = comp.kitchenStation() != null && !"ALL".equalsIgnoreCase(comp.kitchenStation())
                            ? " [" + comp.kitchenStation() + "]"
                            : "";
                    String upgradeSuffix = comp.priceDeltaPaise() > 0
                            ? " (+₹" + BigDecimal.valueOf(comp.priceDeltaPaise(), 2).stripTrailingZeros().toPlainString() + ")"
                            : "";
                    combined.add("Combo: " + comp.name() + upgradeSuffix + stationSuffix);
                }
            }
            if (request.addonNames() != null) {
                combined.addAll(request.addonNames());
            }
            return List.copyOf(combined);
        }
    }

    public record OrderPricingResult(
            List<FinalLineResult> lines,
            BigDecimal grossSubtotal,
            BigDecimal totalDiscount,
            BigDecimal totalTax,
            BigDecimal grandTotal,
            String appliedCouponCode,
            BigDecimal couponDiscount) { }

    public static final class PriceChangedConflictException extends ResponseStatusException {
        private final List<PriceMismatch> priceChanges;

        public PriceChangedConflictException(String reason, List<PriceMismatch> priceChanges) {
            super(HttpStatus.CONFLICT, reason);
            this.priceChanges = List.copyOf(priceChanges);
        }

        public List<PriceMismatch> priceChanges() {
            return priceChanges;
        }
    }
}
