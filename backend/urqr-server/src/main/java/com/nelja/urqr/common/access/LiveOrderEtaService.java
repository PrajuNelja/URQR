package com.nelja.urqr.common.access;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Computes and caches per-hotel Live Order ETA and Kitchen Station Progress without
 * adding database schema migrations. Stores per-hotel station/item settings inside
 * hotel.receipt_details JSONB and hot station queues in Redis (15-min TTL + 60s sync).
 */
@Service
public class LiveOrderEtaService {

    public static final int DEFAULT_GENERAL_PREP_MINUTES = 15;
    public static final int DEFAULT_CONCURRENCY = 2;
    private static final Duration REDIS_QUEUE_TTL = Duration.ofMinutes(15);
    private static final Duration REDIS_KDS_ONLINE_TTL = Duration.ofMinutes(15);
    private static final Duration REDIS_KDS_SEEN_TTL = Duration.ofHours(24);
    private static final Duration REDIS_ORDER_LOCK_TTL = Duration.ofHours(12);
    private static final long CONFIG_CACHE_TTL_MS = 15_000L;

    private static final String REDIS_STATION_PREFIX = "urqr:eta:stations:";
    private static final String REDIS_KDS_ONLINE_PREFIX = "urqr:eta:kds-online:";
    private static final String REDIS_KDS_SEEN_PREFIX = "urqr:eta:kds-seen:";
    private static final String REDIS_ORDER_LOCK_PREFIX = "urqr:eta:order-lock:";

    private static final Map<String, StationEtaSetting> BUILTIN_STATION_DEFAULTS = Map.of(
            "HOT_KITCHEN", new StationEtaSetting(15, 2),
            "GRILL", new StationEtaSetting(14, 2),
            "BEVERAGES", new StationEtaSetting(5, 2),
            "DESSERTS", new StationEtaSetting(8, 2),
            "ALL", new StationEtaSetting(DEFAULT_GENERAL_PREP_MINUTES, DEFAULT_CONCURRENCY));

    private static final Map<String, String> BUILTIN_STATION_LABELS = Map.of(
            "HOT_KITCHEN", "Hot Kitchen",
            "GRILL", "Grill",
            "BEVERAGES", "Beverages",
            "DESSERTS", "Desserts",
            "ALL", "Kitchen");

    private final JdbcTemplate jdbc;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final HotelKitchenStationService stationService;
    private final ConcurrentHashMap<String, CachedHotelConfig> configCache = new ConcurrentHashMap<>();

    @Autowired
    public LiveOrderEtaService(
            JdbcTemplate jdbc,
            ObjectMapper objectMapper,
            @Autowired(required = false) StringRedisTemplate redis,
            @Autowired(required = false) HotelKitchenStationService stationService) {
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
        this.redis = redis;
        this.stationService = stationService;
    }

    public record StationEtaSetting(int defaultPrepMinutes, int concurrency) {
        public StationEtaSetting {
            defaultPrepMinutes = clampInt(defaultPrepMinutes, 1, 180, DEFAULT_GENERAL_PREP_MINUTES);
            concurrency = clampInt(concurrency, 1, 32, DEFAULT_CONCURRENCY);
        }
    }

    public record HotelEtaConfig(
            boolean liveEtaEnabled,
            Map<String, StationEtaSetting> stationDefaults,
            Map<String, Integer> itemPrepMinutes,
            Map<String, String> activeStationLabels) {}

    public record MenuItemEtaInfo(
            String kitchenStation,
            String stationLabel,
            int prepTimeMinutes,
            Integer etaMinMinutes,
            Integer etaMaxMinutes) {}

    public record OrderItemEtaInput(
            String itemId,
            String menuItemId,
            String kitchenStation,
            String kitchenStatus,
            int quantity,
            Instant kitchenUpdatedAt) {}

    public record OrderItemEtaInfo(
            String itemId,
            String kitchenStation,
            String stationLabel,
            int basePrepMinutes,
            String etaStatus,
            Integer etaMinMinutes,
            Integer etaMaxMinutes,
            String etaLabel,
            boolean overdue,
            Integer overdueMinutes) {}

    public record StationProgressSummary(
            String stationCode,
            String stationLabel,
            String status,
            int itemCount,
            int completedCount,
            Integer etaMinMinutes,
            Integer etaMaxMinutes,
            String etaLabel,
            boolean overdue) {}

    public record OrderEtaSummary(
            boolean liveEtaEnabled,
            Instant serverTime,
            String etaStatus,
            Integer etaMinMinutes,
            Integer etaMaxMinutes,
            String etaLabel,
            boolean overdue,
            List<OrderItemEtaInfo> items,
            List<StationProgressSummary> stationProgress) {}

    public record KitchenTicketEtaSummary(
            Integer etaMinMinutes,
            Integer etaMaxMinutes,
            boolean overdue,
            Integer overdueMinutes,
            Instant serverTime,
            Map<String, OrderItemEtaInfo> itemsById) {}

    private record CachedHotelConfig(long expiresAtMs, HotelEtaConfig config) {}

    private record StationBacklogPayload(long updatedAtEpochMs, Map<String, Integer> stations) {}

    private record ActiveQueueRow(String stationCode, String menuItemId, int quantity, String kitchenStatus) {}

    public void evictHotelConfig(String hotelId) {
        if (hotelId != null) {
            configCache.remove(hotelId);
        }
    }

    public static Map<String, StationEtaSetting> builtinStationDefaults() {
        return BUILTIN_STATION_DEFAULTS;
    }

    public Map<String, StationEtaSetting> extractStationSettings(
            Map<String, Object> receiptDetails,
            List<HotelKitchenStationService.StationDto> configuredStations) {
        Map<String, StationEtaSetting> merged = new LinkedHashMap<>();
        merged.put("HOT_KITCHEN", BUILTIN_STATION_DEFAULTS.get("HOT_KITCHEN"));
        merged.put("GRILL", BUILTIN_STATION_DEFAULTS.get("GRILL"));
        merged.put("BEVERAGES", BUILTIN_STATION_DEFAULTS.get("BEVERAGES"));
        merged.put("DESSERTS", BUILTIN_STATION_DEFAULTS.get("DESSERTS"));
        merged.put("ALL", BUILTIN_STATION_DEFAULTS.get("ALL"));

        if (configuredStations != null) {
            for (var station : configuredStations) {
                if (!station.active()) continue;
                String code = normalizeStationCode(station.code());
                merged.putIfAbsent(code, BUILTIN_STATION_DEFAULTS.getOrDefault(
                        code, new StationEtaSetting(DEFAULT_GENERAL_PREP_MINUTES, DEFAULT_CONCURRENCY)));
            }
        }

        if (receiptDetails != null && receiptDetails.get("etaStationDefaults") instanceof Map<?, ?> rawMap) {
            for (Map.Entry<?, ?> entry : rawMap.entrySet()) {
                if (entry.getKey() == null) continue;
                String code = normalizeStationCode(entry.getKey().toString());
                if (entry.getValue() instanceof Map<?, ?> valueMap) {
                    int prep = intValue(valueMap.get("defaultPrepMinutes"),
                            merged.getOrDefault(code, BUILTIN_STATION_DEFAULTS.get("ALL")).defaultPrepMinutes());
                    int concurrency = intValue(valueMap.get("concurrency"),
                            merged.getOrDefault(code, BUILTIN_STATION_DEFAULTS.get("ALL")).concurrency());
                    merged.put(code, new StationEtaSetting(prep, concurrency));
                }
            }
        }
        return merged;
    }

    public Map<String, Integer> extractItemPrepMinutes(Map<String, Object> receiptDetails) {
        if (receiptDetails == null) return Map.of();
        Object raw = receiptDetails.get("etaItemPrepMinutes");
        if (!(raw instanceof Map<?, ?> rawMap)) return Map.of();
        Map<String, Integer> result = new LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : rawMap.entrySet()) {
            if (entry.getKey() == null || entry.getValue() == null) continue;
            String itemId = entry.getKey().toString().trim();
            if (itemId.isEmpty()) continue;
            int minutes = intValue(entry.getValue(), -1);
            if (minutes >= 1 && minutes <= 180) {
                result.put(itemId, minutes);
            }
        }
        return result;
    }

    public boolean isLiveEtaEnabled(Map<String, Object> receiptDetails) {
        if (receiptDetails == null) return true;
        Object raw = receiptDetails.get("liveEtaEnabled");
        return !(raw instanceof Boolean b) || b;
    }

    public Integer getItemPrepTimeMinutes(String hotelId, String menuItemId) {
        if (hotelId == null || menuItemId == null || menuItemId.isBlank()) return null;
        return getHotelEtaConfig(hotelId).itemPrepMinutes().get(menuItemId.trim());
    }

    public Map<String, Integer> getAllItemPrepTimeMinutes(String hotelId) {
        if (hotelId == null) return Map.of();
        return getHotelEtaConfig(hotelId).itemPrepMinutes();
    }

    public void updateItemPrepTime(String hotelId, String menuItemId, Integer prepTimeMinutes) {
        if (hotelId == null || menuItemId == null || menuItemId.isBlank()) return;
        String cleanItemId = menuItemId.trim();
        Map<String, Object> details = loadHotelReceiptDetails(hotelId);
        Map<String, Integer> itemMap = new LinkedHashMap<>(extractItemPrepMinutes(details));
        if (prepTimeMinutes == null) {
            itemMap.remove(cleanItemId);
        } else {
            itemMap.put(cleanItemId, clampInt(prepTimeMinutes, 1, 180, DEFAULT_GENERAL_PREP_MINUTES));
        }
        if (itemMap.isEmpty()) {
            details.remove("etaItemPrepMinutes");
        } else {
            details.put("etaItemPrepMinutes", itemMap);
        }
        saveHotelReceiptDetails(hotelId, details);
        evictHotelConfig(hotelId);
    }

    public HotelEtaConfig getHotelEtaConfig(String hotelId) {
        long now = System.currentTimeMillis();
        CachedHotelConfig cached = configCache.get(hotelId);
        if (cached != null && cached.expiresAtMs() > now) {
            return cached.config();
        }
        Map<String, Object> details = loadHotelReceiptDetails(hotelId);
        List<HotelKitchenStationService.StationDto> activeViews = loadActiveStations(hotelId);
        Map<String, String> activeLabels = new LinkedHashMap<>(BUILTIN_STATION_LABELS);
        if (!activeViews.isEmpty()) {
            activeLabels.clear();
            activeLabels.put("ALL", "Kitchen");
            for (var station : activeViews) {
                if (station.active()) {
                    activeLabels.put(normalizeStationCode(station.code()), station.label());
                }
            }
        }
        Map<String, StationEtaSetting> stationDefaults = extractStationSettings(details, activeViews);
        Map<String, Integer> itemPrepMinutes = extractItemPrepMinutes(details);
        HotelEtaConfig fresh = new HotelEtaConfig(
                isLiveEtaEnabled(details),
                Map.copyOf(stationDefaults),
                Map.copyOf(itemPrepMinutes),
                Map.copyOf(activeLabels));
        configCache.put(hotelId, new CachedHotelConfig(now + CONFIG_CACHE_TTL_MS, fresh));
        return fresh;
    }

    public void touchKdsActive(String hotelId) {
        if (hotelId == null || hotelId.isBlank() || redis == null) return;
        try {
            boolean wasOffline = isKdsDroppedOffline(hotelId);
            boolean missingStations = !Boolean.TRUE.equals(redis.hasKey(REDIS_STATION_PREFIX + hotelId));
            redis.opsForValue().set(REDIS_KDS_ONLINE_PREFIX + hotelId, "1", REDIS_KDS_ONLINE_TTL);
            redis.opsForValue().set(REDIS_KDS_SEEN_PREFIX + hotelId, "1", REDIS_KDS_SEEN_TTL);
            if (wasOffline || missingStations) {
                rebuildHotelStationQueue(hotelId);
            }
        } catch (RuntimeException ignored) {
            // Redis unavailability degrades gracefully to DB rebuild or base prep time.
        }
    }

    public void onOrderCreated(String hotelId, String orderId) {
        if (hotelId == null || hotelId.isBlank()) return;
        try {
            HotelEtaConfig config = getHotelEtaConfig(hotelId);
            Map<String, Integer> currentBacklog = rebuildHotelStationQueueInternal(hotelId, config);
            if (orderId != null && !orderId.isBlank()) {
                Map<String, Integer> selfWork = computeOrderWorkByStation(hotelId, orderId, config);
                Map<String, Integer> lockedAhead = new LinkedHashMap<>();
                for (String station : selfWork.keySet()) {
                    int total = currentBacklog.getOrDefault(station, 0);
                    int self = selfWork.getOrDefault(station, 0);
                    lockedAhead.put(station, Math.max(0, total - self));
                }
                writeOrderLock(hotelId, orderId, lockedAhead);
            }
        } catch (RuntimeException ignored) {
            // Do not fail order placement if ETA cache synchronization encounters transient Redis error.
        }
    }

    public void onOrderUpdated(String hotelId, String orderId) {
        if (hotelId == null || hotelId.isBlank()) return;
        try {
            HotelEtaConfig config = getHotelEtaConfig(hotelId);
            Map<String, Integer> currentBacklog = rebuildHotelStationQueueInternal(hotelId, config);
            if (orderId != null && !orderId.isBlank()) {
                Map<String, Integer> existingLock = readOrderLock(hotelId, orderId);
                Map<String, Integer> selfWork = computeOrderWorkByStation(hotelId, orderId, config);
                Map<String, Integer> mergedLock = new LinkedHashMap<>(existingLock);
                for (String station : selfWork.keySet()) {
                    if (!mergedLock.containsKey(station)) {
                        int total = currentBacklog.getOrDefault(station, 0);
                        int self = selfWork.getOrDefault(station, 0);
                        mergedLock.put(station, Math.max(0, total - self));
                    }
                }
                if (!mergedLock.isEmpty()) {
                    writeOrderLock(hotelId, orderId, mergedLock);
                }
            }
        } catch (RuntimeException ignored) {
        }
    }

    public void onOrderCancelled(String hotelId, String orderId) {
        if (hotelId == null || hotelId.isBlank()) return;
        try {
            if (redis != null && orderId != null && !orderId.isBlank()) {
                redis.delete(REDIS_ORDER_LOCK_PREFIX + hotelId + ":" + orderId);
            }
            rebuildHotelStationQueue(hotelId);
        } catch (RuntimeException ignored) {
        }
    }

    public void onKitchenUpdated(String hotelId, String orderId, boolean firedFromHeld) {
        if (hotelId == null || hotelId.isBlank()) return;
        try {
            if (redis != null) {
                redis.opsForValue().set(REDIS_KDS_ONLINE_PREFIX + hotelId, "1", REDIS_KDS_ONLINE_TTL);
                redis.opsForValue().set(REDIS_KDS_SEEN_PREFIX + hotelId, "1", REDIS_KDS_SEEN_TTL);
            }
            HotelEtaConfig config = getHotelEtaConfig(hotelId);
            Map<String, Integer> currentBacklog = rebuildHotelStationQueueInternal(hotelId, config);
            if (firedFromHeld && orderId != null && !orderId.isBlank()) {
                Map<String, Integer> selfWork = computeOrderWorkByStation(hotelId, orderId, config);
                Map<String, Integer> lockedAhead = new LinkedHashMap<>();
                for (String station : selfWork.keySet()) {
                    int total = currentBacklog.getOrDefault(station, 0);
                    int self = selfWork.getOrDefault(station, 0);
                    lockedAhead.put(station, Math.max(0, total - self));
                }
                writeOrderLock(hotelId, orderId, lockedAhead);
            }
        } catch (RuntimeException ignored) {
        }
    }

    /**
     * 60-second safety sync rebuilding Redis station queue counters from confirmed active kitchen
     * tickets across the past 12 hours, ignoring zombie tickets from prior shifts.
     */
    @Scheduled(fixedDelay = 60_000L)
    public void periodicSafetySync() {
        List<String> activeHotels;
        try {
            activeHotels = jdbc.queryForList("""
                    SELECT DISTINCT hotel_id
                      FROM pos_order
                     WHERE status <> 'CANCELLED'
                       AND vacated_at IS NULL
                       AND kitchen_status IN ('QUEUED', 'PREPARING')
                       AND created_at >= NOW() - INTERVAL '12 hours'
                    """, String.class);
        } catch (RuntimeException ignored) {
            return;
        }
        for (String hotelId : activeHotels) {
            if (isKdsDroppedOffline(hotelId)) {
                continue;
            }
            try {
                rebuildHotelStationQueue(hotelId);
            } catch (RuntimeException ignored) {
            }
        }
    }

    public Map<String, Integer> rebuildHotelStationQueue(String hotelId) {
        HotelEtaConfig config = getHotelEtaConfig(hotelId);
        return rebuildHotelStationQueueInternal(hotelId, config);
    }

    public MenuItemEtaInfo previewMenuItemEta(
            String hotelId,
            String menuItemId,
            String rawStation,
            int quantity) {
        HotelEtaConfig config = getHotelEtaConfig(hotelId);
        Map<String, Integer> backlog = readStationBacklog(hotelId, config);
        return computeMenuItemPreview(config, backlog, menuItemId, rawStation, quantity);
    }

    public Map<String, MenuItemEtaInfo> previewMenuItems(
            String hotelId,
            Collection<MenuItemPreviewRequest> items) {
        if (items == null || items.isEmpty()) return Map.of();
        HotelEtaConfig config = getHotelEtaConfig(hotelId);
        Map<String, Integer> backlog = readStationBacklog(hotelId, config);
        Map<String, MenuItemEtaInfo> result = new LinkedHashMap<>(items.size());
        for (MenuItemPreviewRequest req : items) {
            result.put(req.menuItemId(),
                    computeMenuItemPreview(config, backlog, req.menuItemId(), req.kitchenStation(), 1));
        }
        return result;
    }

    public record MenuItemPreviewRequest(String menuItemId, String kitchenStation) {}

    public OrderEtaSummary computeOrderEta(
            String hotelId,
            String orderId,
            String orderType,
            Instant orderCreatedAt,
            Instant serverNow,
            List<OrderItemEtaInput> items) {
        HotelEtaConfig config = getHotelEtaConfig(hotelId);
        Instant effectiveNow = serverNow != null ? serverNow : Instant.now();
        Instant roundCreated = orderCreatedAt != null ? orderCreatedAt : effectiveNow;
        Map<String, Integer> liveBacklog = config.liveEtaEnabled()
                ? readStationBacklog(hotelId, config)
                : Map.of();
        boolean hasQueuedItems = items != null && items.stream()
                .anyMatch(i -> i.kitchenStatus() == null || "QUEUED".equalsIgnoreCase(i.kitchenStatus()));
        Map<String, Integer> orderLock = (config.liveEtaEnabled() && orderId != null && hasQueuedItems)
                ? readOrRebuildOrderLock(hotelId, orderId, roundCreated, config)
                : Map.of();

        boolean takeaway = isTakeawayOrderType(orderType);
        List<OrderItemEtaInfo> itemInfos = new ArrayList<>(items == null ? 0 : items.size());
        Map<String, List<OrderItemEtaInfo>> byStation = new LinkedHashMap<>();

        if (items != null) {
            for (OrderItemEtaInput input : items) {
                OrderItemEtaInfo itemInfo = evaluateOrderItem(
                        config, liveBacklog, orderLock, roundCreated, effectiveNow, takeaway, input);
                itemInfos.add(itemInfo);
                if (!"CANCELLED".equals(itemInfo.etaStatus()) && !"HELD".equals(itemInfo.etaStatus())) {
                    byStation.computeIfAbsent(itemInfo.kitchenStation(), ignored -> new ArrayList<>())
                            .add(itemInfo);
                }
            }
        }

        List<StationProgressSummary> stationSummaries = new ArrayList<>(byStation.size());
        for (Map.Entry<String, List<OrderItemEtaInfo>> entry : byStation.entrySet()) {
            stationSummaries.add(summarizeStation(
                    entry.getKey(), entry.getValue(), config.activeStationLabels(), takeaway));
        }
        stationSummaries.sort(Comparator.comparing(StationProgressSummary::stationLabel));

        if (!config.liveEtaEnabled()) {
            return new OrderEtaSummary(
                    false,
                    effectiveNow,
                    null,
                    null,
                    null,
                    null,
                    false,
                    itemInfos,
                    List.of());
        }

        OverallRollup overall = rollupOverall(itemInfos, takeaway);
        return new OrderEtaSummary(
                true,
                effectiveNow,
                overall.etaStatus(),
                overall.etaMin(),
                overall.etaMax(),
                overall.etaLabel(),
                overall.overdue(),
                itemInfos,
                stationSummaries);
    }

    public KitchenTicketEtaSummary computeKitchenTicketEta(
            String hotelId,
            String orderId,
            String orderType,
            Instant ticketCreatedAt,
            Instant serverNow,
            List<OrderItemEtaInput> items) {
        HotelEtaConfig config = getHotelEtaConfig(hotelId);
        Instant effectiveNow = serverNow != null ? serverNow : Instant.now();
        Instant created = ticketCreatedAt != null ? ticketCreatedAt : effectiveNow;
        Map<String, Integer> liveBacklog = readStationBacklog(hotelId, config);
        boolean hasQueuedItems = items != null && items.stream()
                .anyMatch(i -> i.kitchenStatus() == null || "QUEUED".equalsIgnoreCase(i.kitchenStatus()));
        Map<String, Integer> orderLock = (orderId != null && hasQueuedItems)
                ? readOrRebuildOrderLock(hotelId, orderId, created, config)
                : Map.of();
        boolean takeaway = isTakeawayOrderType(orderType);

        Map<String, OrderItemEtaInfo> itemsById = new LinkedHashMap<>();
        int maxEtaMin = 0;
        int maxEtaMax = 0;
        boolean hasActiveNumeric = false;
        boolean anyOverdue = false;
        int maxOverdueMinutes = 0;

        if (items != null) {
            for (OrderItemEtaInput input : items) {
                OrderItemEtaInfo info = evaluateOrderItem(
                        config, liveBacklog, orderLock, created, effectiveNow, takeaway, input);
                if (input.itemId() != null) {
                    itemsById.put(input.itemId(), info);
                }
                if (info.overdue()) {
                    anyOverdue = true;
                    if (info.overdueMinutes() != null) {
                        maxOverdueMinutes = Math.max(maxOverdueMinutes, info.overdueMinutes());
                    }
                }
                if (("QUEUED".equals(info.etaStatus()) || "PREPARING".equals(info.etaStatus()))
                        && info.etaMinMinutes() != null && info.etaMaxMinutes() != null) {
                    hasActiveNumeric = true;
                    maxEtaMin = Math.max(maxEtaMin, info.etaMinMinutes());
                    maxEtaMax = Math.max(maxEtaMax, info.etaMaxMinutes());
                }
            }
        }

        return new KitchenTicketEtaSummary(
                hasActiveNumeric ? maxEtaMin : (anyOverdue ? 0 : null),
                hasActiveNumeric ? maxEtaMax : (anyOverdue ? 0 : null),
                anyOverdue,
                anyOverdue ? Math.max(1, maxOverdueMinutes) : null,
                effectiveNow,
                itemsById);
    }

    public static int scalePrepForQuantity(int basePrepMinutes, int quantity) {
        int safeBase = Math.max(1, basePrepMinutes);
        int safeQty = Math.max(1, quantity);
        if (safeQty == 1) return safeBase;
        double multiplier = Math.min(2.0d, 1.0d + 0.22d * Math.sqrt(safeQty - 1));
        return Math.max(safeBase, (int) Math.round(safeBase * multiplier));
    }

    private MenuItemEtaInfo computeMenuItemPreview(
            HotelEtaConfig config,
            Map<String, Integer> backlog,
            String menuItemId,
            String rawStation,
            int quantity) {
        String effectiveStation = resolveEffectiveStation(config, rawStation);
        String stationLabel = resolveStationLabel(config, effectiveStation);
        int basePrep = resolveBasePrepMinutes(config, menuItemId, rawStation, effectiveStation);
        int scaled = scalePrepForQuantity(basePrep, quantity);
        if (!config.liveEtaEnabled()) {
            return new MenuItemEtaInfo(effectiveStation, stationLabel, basePrep, null, null);
        }
        int concurrency = resolveConcurrency(config, effectiveStation);
        int backlogWork = backlog.getOrDefault(effectiveStation, 0);
        int aheadDelay = Math.max(0, Math.round((float) backlogWork / concurrency));
        int predictedMid = Math.max(1, scaled + aheadDelay);
        int[] range = buildRange(predictedMid, scaled);
        return new MenuItemEtaInfo(effectiveStation, stationLabel, basePrep, range[0], range[1]);
    }

    private OrderItemEtaInfo evaluateOrderItem(
            HotelEtaConfig config,
            Map<String, Integer> liveBacklog,
            Map<String, Integer> orderLock,
            Instant roundCreatedAt,
            Instant serverNow,
            boolean takeaway,
            OrderItemEtaInput input) {
        String effectiveStation = resolveEffectiveStation(config, input.kitchenStation());
        String stationLabel = resolveStationLabel(config, effectiveStation);
        int basePrep = resolveBasePrepMinutes(config, input.menuItemId(), input.kitchenStation(), effectiveStation);
        int scaledPrep = scalePrepForQuantity(basePrep, input.quantity());
        String rawStatus = input.kitchenStatus() == null
                ? "QUEUED"
                : input.kitchenStatus().trim().toUpperCase(Locale.ROOT);

        switch (rawStatus) {
            case "CANCELLED":
                return new OrderItemEtaInfo(input.itemId(), effectiveStation, stationLabel, basePrep,
                        "CANCELLED", null, null, "Cancelled · Removed from Bill", false, null);
            case "HELD":
                return new OrderItemEtaInfo(input.itemId(), effectiveStation, stationLabel, basePrep,
                        "HELD", null, null, "Held course · Waiting to fire", false, null);
            case "SERVED":
                return new OrderItemEtaInfo(input.itemId(), effectiveStation, stationLabel, basePrep,
                        "SERVED", 0, 0, takeaway ? "Picked Up" : "Served to Chair", false, null);
            case "READY":
                return new OrderItemEtaInfo(input.itemId(), effectiveStation, stationLabel, basePrep,
                        "READY", 0, 0, takeaway ? "Ready for Pickup" : "Ready · Coming to Chair", false, null);
            case "PREPARING": {
                Instant prepStart = input.kitchenUpdatedAt() != null ? input.kitchenUpdatedAt() : roundCreatedAt;
                Instant expectedFinish = prepStart.plusSeconds(scaledPrep * 60L);
                long remainingSec = Duration.between(serverNow, expectedFinish).getSeconds();
                if (remainingSec <= 0) {
                    int lateMins = (int) Math.max(1L, (-remainingSec + 59L) / 60L);
                    return new OrderItemEtaInfo(input.itemId(), effectiveStation, stationLabel, basePrep,
                            "FINISHING_UP", 0, 0, "Finishing Up Now", true, lateMins);
                }
                int remainingMin = (int) Math.max(1L, (remainingSec + 59L) / 60L);
                int[] range = buildRange(remainingMin, scaledPrep);
                return new OrderItemEtaInfo(input.itemId(), effectiveStation, stationLabel, basePrep,
                        "PREPARING", range[0], range[1], formatRangeLabel(range[0], range[1]), false, null);
            }
            default: { // QUEUED
                Instant anchorStart = (input.kitchenUpdatedAt() != null
                        && input.kitchenUpdatedAt().isAfter(roundCreatedAt.plusSeconds(2)))
                        ? input.kitchenUpdatedAt()
                        : roundCreatedAt;
                int liveWork = liveBacklog.getOrDefault(effectiveStation, 0);
                int lockedWork = orderLock.getOrDefault(effectiveStation, liveWork);
                int effectiveAheadWork = Math.max(0, Math.min(liveWork, lockedWork));
                int concurrency = resolveConcurrency(config, effectiveStation);
                int aheadDelayMin = Math.max(0, Math.round((float) effectiveAheadWork / concurrency));
                Instant expectedFinish = anchorStart.plusSeconds((aheadDelayMin + scaledPrep) * 60L);
                long remainingSec = Duration.between(serverNow, expectedFinish).getSeconds();
                if (remainingSec <= 0) {
                    int lateMins = (int) Math.max(1L, (-remainingSec + 59L) / 60L);
                    return new OrderItemEtaInfo(input.itemId(), effectiveStation, stationLabel, basePrep,
                            "FINISHING_UP", 0, 0, "Finishing Up Now", true, lateMins);
                }
                int remainingMin = (int) Math.max(1L, (remainingSec + 59L) / 60L);
                int[] range = buildRange(remainingMin, scaledPrep);
                return new OrderItemEtaInfo(input.itemId(), effectiveStation, stationLabel, basePrep,
                        "QUEUED", range[0], range[1], formatRangeLabel(range[0], range[1]), false, null);
            }
        }
    }

    private StationProgressSummary summarizeStation(
            String stationCode,
            List<OrderItemEtaInfo> items,
            Map<String, String> labels,
            boolean takeaway) {
        int totalCount = items.size();
        int completedCount = 0;
        boolean anyPreparing = false;
        boolean anyQueued = false;
        boolean anyReady = false;
        boolean anyOverdue = false;
        boolean anyFinishingUp = false;
        Integer maxMin = null;
        Integer maxMax = null;

        for (OrderItemEtaInfo item : items) {
            switch (item.etaStatus()) {
                case "SERVED" -> completedCount++;
                case "READY" -> {
                    completedCount++;
                    anyReady = true;
                }
                case "FINISHING_UP" -> {
                    anyPreparing = true;
                    anyFinishingUp = true;
                    anyOverdue = true;
                }
                case "PREPARING" -> {
                    anyPreparing = true;
                    if (item.etaMinMinutes() != null && item.etaMaxMinutes() != null
                            && (maxMax == null || item.etaMaxMinutes() > maxMax)) {
                        maxMin = item.etaMinMinutes();
                        maxMax = item.etaMaxMinutes();
                    }
                }
                case "QUEUED" -> {
                    anyQueued = true;
                    if (item.etaMinMinutes() != null && item.etaMaxMinutes() != null
                            && (maxMax == null || item.etaMaxMinutes() > maxMax)) {
                        maxMin = item.etaMinMinutes();
                        maxMax = item.etaMaxMinutes();
                    }
                }
                default -> {
                }
            }
        }

        String label = labels.getOrDefault(stationCode,
                BUILTIN_STATION_LABELS.getOrDefault(stationCode, "Kitchen"));
        String status;
        String etaLabel;
        if (completedCount == totalCount && totalCount > 0) {
            status = anyReady ? "READY" : "SERVED";
            maxMin = 0;
            maxMax = 0;
            etaLabel = anyReady
                    ? (takeaway ? "Ready for Pickup" : "Ready · Coming to Chair")
                    : (takeaway ? "Picked Up" : "Served");
        } else if (maxMax != null) {
            status = anyPreparing ? "PREPARING" : "QUEUED";
            etaLabel = formatRangeLabel(maxMin, maxMax);
        } else if (anyFinishingUp) {
            status = "FINISHING_UP";
            maxMin = 0;
            maxMax = 0;
            etaLabel = "Finishing Up Now";
        } else {
            status = anyQueued ? "QUEUED" : "PREPARING";
            etaLabel = null;
        }
        return new StationProgressSummary(
                stationCode,
                label,
                status,
                totalCount,
                completedCount,
                maxMin,
                maxMax,
                etaLabel,
                anyOverdue);
    }

    private record OverallRollup(String etaStatus, Integer etaMin, Integer etaMax, String etaLabel, boolean overdue) {}

    private OverallRollup rollupOverall(List<OrderItemEtaInfo> itemInfos, boolean takeaway) {
        if (itemInfos.isEmpty()) {
            return new OverallRollup("QUEUED", null, null, null, false);
        }
        List<OrderItemEtaInfo> nonCancelled = itemInfos.stream()
                .filter(i -> !"CANCELLED".equals(i.etaStatus()) && !"HELD".equals(i.etaStatus()))
                .toList();
        if (nonCancelled.isEmpty()) {
            boolean allCancelled = itemInfos.stream().allMatch(i -> "CANCELLED".equals(i.etaStatus()));
            if (allCancelled) {
                return new OverallRollup("CANCELLED", null, null, "Cancelled · Removed from Bill", false);
            }
            return new OverallRollup("HELD", null, null, "Held course · Waiting to fire", false);
        }

        OrderItemEtaInfo slowestNumeric = null;
        boolean anyFinishingUp = false;
        boolean anyPreparing = false;
        boolean anyReady = false;
        boolean anyOverdue = false;
        int activeCount = 0;

        for (OrderItemEtaInfo item : nonCancelled) {
            String s = item.etaStatus();
            if ("SERVED".equals(s)) continue;
            if ("READY".equals(s)) {
                anyReady = true;
                continue;
            }
            activeCount++;
            if (item.overdue()) anyOverdue = true;
            if ("FINISHING_UP".equals(s)) {
                anyFinishingUp = true;
                anyPreparing = true;
                continue;
            }
            if ("PREPARING".equals(s)) anyPreparing = true;
            if (item.etaMaxMinutes() != null && (slowestNumeric == null
                    || item.etaMaxMinutes() > slowestNumeric.etaMaxMinutes())) {
                slowestNumeric = item;
            }
        }

        if (activeCount == 0) {
            return anyReady
                    ? new OverallRollup("READY", 0, 0,
                            takeaway ? "Ready for Pickup" : "Ready · Coming to Chair", false)
                    : new OverallRollup("SERVED", 0, 0,
                            takeaway ? "Picked Up" : "Served to Chair", false);
        }
        if (slowestNumeric != null) {
            String overallStatus = anyPreparing ? "PREPARING" : "QUEUED";
            return new OverallRollup(
                    overallStatus,
                    slowestNumeric.etaMinMinutes(),
                    slowestNumeric.etaMaxMinutes(),
                    slowestNumeric.etaLabel(),
                    anyOverdue);
        }
        if (anyFinishingUp) {
            return new OverallRollup("FINISHING_UP", 0, 0, "Finishing Up Now", true);
        }
        return new OverallRollup("QUEUED", null, null, null, false);
    }

    private Map<String, Integer> rebuildHotelStationQueueInternal(String hotelId, HotelEtaConfig config) {
        List<ActiveQueueRow> rows = jdbc.query("""
                SELECT station_code, menu_item_id, quantity, kitchen_status
                  FROM (
                    SELECT COALESCE(m.kitchen_station, 'ALL') AS station_code,
                           i.menu_item_id AS menu_item_id,
                           i.quantity AS quantity,
                           i.kitchen_status AS kitchen_status
                      FROM order_item i
                      JOIN pos_order o ON o.hotel_id = i.hotel_id AND o.id = i.order_id
                      LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
                     WHERE o.hotel_id = ?
                       AND o.status <> 'CANCELLED'
                       AND o.vacated_at IS NULL
                       AND o.order_source IN ('QR_CUSTOMER', 'WAITER', 'POS')
                       AND o.created_at >= NOW() - INTERVAL '12 hours'
                       AND i.kitchen_status IN ('QUEUED', 'PREPARING')
                    UNION ALL
                    SELECT COALESCE(m.kitchen_station, 'ALL') AS station_code,
                           ti.menu_item_id AS menu_item_id,
                           ti.quantity AS quantity,
                           ti.kitchen_status AS kitchen_status
                      FROM kitchen_addon_ticket_item ti
                      JOIN kitchen_addon_ticket t ON t.hotel_id = ti.hotel_id AND t.id = ti.ticket_id
                      JOIN pos_order o ON o.hotel_id = t.hotel_id AND o.id = t.order_id
                      LEFT JOIN menu_item m ON m.hotel_id = ti.hotel_id AND m.id = ti.menu_item_id
                     WHERE o.hotel_id = ?
                       AND o.status <> 'CANCELLED'
                       AND o.vacated_at IS NULL
                       AND o.order_source IN ('QR_CUSTOMER', 'WAITER', 'POS')
                       AND o.created_at >= NOW() - INTERVAL '12 hours'
                       AND ti.kitchen_status IN ('QUEUED', 'PREPARING')
                  ) active_work
                """, (rs, rowNum) -> new ActiveQueueRow(
                rs.getString("station_code"),
                rs.getString("menu_item_id"),
                rs.getInt("quantity"),
                rs.getString("kitchen_status")),
                hotelId, hotelId);

        Map<String, Integer> backlogByStation = new LinkedHashMap<>();
        for (ActiveQueueRow row : rows) {
            String effectiveStation = resolveEffectiveStation(config, row.stationCode());
            int basePrep = resolveBasePrepMinutes(config, row.menuItemId(), row.stationCode(), effectiveStation);
            int work = scalePrepForQuantity(basePrep, row.quantity());
            if ("PREPARING".equalsIgnoreCase(row.kitchenStatus())) {
                work = Math.max(1, Math.round(work * 0.5f));
            }
            backlogByStation.merge(effectiveStation, work, Integer::sum);
        }
        writeStationBacklog(hotelId, backlogByStation);
        return backlogByStation;
    }

    private Map<String, Integer> computeOrderWorkByStation(
            String hotelId, String orderId, HotelEtaConfig config) {
        List<ActiveQueueRow> rows = jdbc.query("""
                SELECT station_code, menu_item_id, quantity, kitchen_status
                  FROM (
                    SELECT COALESCE(m.kitchen_station, 'ALL') AS station_code,
                           i.menu_item_id AS menu_item_id,
                           i.quantity AS quantity,
                           i.kitchen_status AS kitchen_status
                      FROM order_item i
                      LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
                     WHERE i.hotel_id = ? AND i.order_id = ?
                       AND i.kitchen_status IN ('QUEUED', 'PREPARING')
                    UNION ALL
                    SELECT COALESCE(m.kitchen_station, 'ALL') AS station_code,
                           ti.menu_item_id AS menu_item_id,
                           ti.quantity AS quantity,
                           ti.kitchen_status AS kitchen_status
                      FROM kitchen_addon_ticket_item ti
                      JOIN kitchen_addon_ticket t ON t.hotel_id = ti.hotel_id AND t.id = ti.ticket_id
                      LEFT JOIN menu_item m ON m.hotel_id = ti.hotel_id AND m.id = ti.menu_item_id
                     WHERE t.hotel_id = ? AND t.order_id = ?
                       AND ti.kitchen_status IN ('QUEUED', 'PREPARING')
                  ) order_work
                """, (rs, rowNum) -> new ActiveQueueRow(
                rs.getString("station_code"),
                rs.getString("menu_item_id"),
                rs.getInt("quantity"),
                rs.getString("kitchen_status")),
                hotelId, orderId, hotelId, orderId);

        Map<String, Integer> workByStation = new LinkedHashMap<>();
        for (ActiveQueueRow row : rows) {
            String effectiveStation = resolveEffectiveStation(config, row.stationCode());
            int basePrep = resolveBasePrepMinutes(config, row.menuItemId(), row.stationCode(), effectiveStation);
            int work = scalePrepForQuantity(basePrep, row.quantity());
            if ("PREPARING".equalsIgnoreCase(row.kitchenStatus())) {
                work = Math.max(1, Math.round(work * 0.5f));
            }
            workByStation.merge(effectiveStation, work, Integer::sum);
        }
        return workByStation;
    }

    private Map<String, Integer> readStationBacklog(String hotelId, HotelEtaConfig config) {
        if (isKdsDroppedOffline(hotelId)) {
            return Map.of();
        }
        if (redis != null) {
            try {
                String raw = redis.opsForValue().get(REDIS_STATION_PREFIX + hotelId);
                if (raw != null && !raw.isBlank()) {
                    StationBacklogPayload parsed = objectMapper.readValue(raw, StationBacklogPayload.class);
                    if (parsed != null && parsed.stations() != null) {
                        return parsed.stations();
                    }
                }
            } catch (Exception ignored) {
            }
        }
        return rebuildHotelStationQueueInternal(hotelId, config);
    }

    private void writeStationBacklog(String hotelId, Map<String, Integer> backlog) {
        if (redis == null) return;
        try {
            StationBacklogPayload payload = new StationBacklogPayload(
                    System.currentTimeMillis(),
                    backlog == null ? Map.of() : backlog);
            redis.opsForValue().set(
                    REDIS_STATION_PREFIX + hotelId,
                    objectMapper.writeValueAsString(payload),
                    REDIS_QUEUE_TTL);
        } catch (Exception ignored) {
        }
    }

    private boolean isKdsDroppedOffline(String hotelId) {
        if (redis == null || hotelId == null) return false;
        try {
            boolean seen = Boolean.TRUE.equals(redis.hasKey(REDIS_KDS_SEEN_PREFIX + hotelId));
            boolean online = Boolean.TRUE.equals(redis.hasKey(REDIS_KDS_ONLINE_PREFIX + hotelId));
            return seen && !online;
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private Map<String, Integer> readOrRebuildOrderLock(
            String hotelId, String orderId, Instant orderCreatedAt, HotelEtaConfig config) {
        Map<String, Integer> existing = readOrderLockRaw(hotelId, orderId);
        if (existing != null) {
            return existing;
        }
        if (orderCreatedAt == null) {
            return Map.of();
        }
        try {
            Timestamp createdTs = Timestamp.from(orderCreatedAt);
            List<ActiveQueueRow> aheadRows = jdbc.query("""
                    SELECT station_code, menu_item_id, quantity, kitchen_status
                      FROM (
                        SELECT COALESCE(m.kitchen_station, 'ALL') AS station_code,
                               i.menu_item_id AS menu_item_id,
                               i.quantity AS quantity,
                               i.kitchen_status AS kitchen_status
                          FROM order_item i
                          JOIN pos_order o ON o.hotel_id = i.hotel_id AND o.id = i.order_id
                          LEFT JOIN menu_item m ON m.hotel_id = i.hotel_id AND m.id = i.menu_item_id
                         WHERE o.hotel_id = ?
                           AND o.status <> 'CANCELLED'
                           AND o.vacated_at IS NULL
                           AND o.order_source IN ('QR_CUSTOMER', 'WAITER', 'POS')
                           AND o.created_at >= NOW() - INTERVAL '12 hours'
                           AND (o.created_at < ? OR (o.created_at = ? AND o.id < ?))
                           AND i.kitchen_status IN ('QUEUED', 'PREPARING')
                        UNION ALL
                        SELECT COALESCE(m.kitchen_station, 'ALL') AS station_code,
                               ti.menu_item_id AS menu_item_id,
                               ti.quantity AS quantity,
                               ti.kitchen_status AS kitchen_status
                          FROM kitchen_addon_ticket_item ti
                          JOIN kitchen_addon_ticket t ON t.hotel_id = ti.hotel_id AND t.id = ti.ticket_id
                          JOIN pos_order o ON o.hotel_id = t.hotel_id AND o.id = t.order_id
                          LEFT JOIN menu_item m ON m.hotel_id = ti.hotel_id AND m.id = ti.menu_item_id
                         WHERE o.hotel_id = ?
                           AND o.status <> 'CANCELLED'
                           AND o.vacated_at IS NULL
                           AND o.order_source IN ('QR_CUSTOMER', 'WAITER', 'POS')
                           AND o.created_at >= NOW() - INTERVAL '12 hours'
                           AND (o.created_at < ? OR (o.created_at = ? AND o.id < ?))
                           AND ti.kitchen_status IN ('QUEUED', 'PREPARING')
                      ) ahead_work
                    """, (rs, rowNum) -> new ActiveQueueRow(
                    rs.getString("station_code"),
                    rs.getString("menu_item_id"),
                    rs.getInt("quantity"),
                    rs.getString("kitchen_status")),
                    hotelId, createdTs, createdTs, orderId,
                    hotelId, createdTs, createdTs, orderId);

            Map<String, Integer> rebuilt = new LinkedHashMap<>();
            for (ActiveQueueRow row : aheadRows) {
                String effectiveStation = resolveEffectiveStation(config, row.stationCode());
                int basePrep = resolveBasePrepMinutes(config, row.menuItemId(), row.stationCode(), effectiveStation);
                int work = scalePrepForQuantity(basePrep, row.quantity());
                if ("PREPARING".equalsIgnoreCase(row.kitchenStatus())) {
                    work = Math.max(1, Math.round(work * 0.5f));
                }
                rebuilt.merge(effectiveStation, work, Integer::sum);
            }
            writeOrderLock(hotelId, orderId, rebuilt);
            return rebuilt;
        } catch (RuntimeException ignored) {
            return Map.of();
        }
    }

    private Map<String, Integer> readOrderLockRaw(String hotelId, String orderId) {
        if (redis == null || hotelId == null || orderId == null) return Map.of();
        try {
            String raw = redis.opsForValue().get(REDIS_ORDER_LOCK_PREFIX + hotelId + ":" + orderId);
            if (raw == null || raw.isBlank()) return null;
            Map<String, Integer> parsed = objectMapper.readValue(raw, new TypeReference<>() {});
            return parsed == null ? Map.of() : parsed;
        } catch (Exception ignored) {
            return Map.of();
        }
    }

    private Map<String, Integer> readOrderLock(String hotelId, String orderId) {
        Map<String, Integer> raw = readOrderLockRaw(hotelId, orderId);
        return raw == null ? Map.of() : raw;
    }

    private void writeOrderLock(String hotelId, String orderId, Map<String, Integer> lockedAhead) {
        if (redis == null || hotelId == null || orderId == null) return;
        try {
            redis.opsForValue().set(
                    REDIS_ORDER_LOCK_PREFIX + hotelId + ":" + orderId,
                    objectMapper.writeValueAsString(lockedAhead == null ? Map.of() : lockedAhead),
                    REDIS_ORDER_LOCK_TTL);
        } catch (Exception ignored) {
        }
    }

    private String resolveEffectiveStation(HotelEtaConfig config, String rawStation) {
        String normalized = normalizeStationCode(rawStation);
        if ("ALL".equals(normalized)) return "ALL";
        if (config.activeStationLabels().containsKey(normalized)) {
            return normalized;
        }
        return "ALL";
    }

    private String resolveStationLabel(HotelEtaConfig config, String effectiveStation) {
        return config.activeStationLabels().getOrDefault(
                effectiveStation,
                BUILTIN_STATION_LABELS.getOrDefault(effectiveStation, "Kitchen"));
    }

    private int resolveBasePrepMinutes(
            HotelEtaConfig config,
            String menuItemId,
            String rawStation,
            String effectiveStation) {
        if (menuItemId != null) {
            Integer perItem = config.itemPrepMinutes().get(menuItemId);
            if (perItem != null && perItem >= 1) {
                return perItem;
            }
        }
        StationEtaSetting effectiveSetting = config.stationDefaults().get(effectiveStation);
        if (effectiveSetting != null) {
            return effectiveSetting.defaultPrepMinutes();
        }
        if (rawStation != null) {
            StationEtaSetting rawSetting = BUILTIN_STATION_DEFAULTS.get(normalizeStationCode(rawStation));
            if (rawSetting != null) {
                return rawSetting.defaultPrepMinutes();
            }
        }
        StationEtaSetting general = config.stationDefaults().get("ALL");
        return general != null ? general.defaultPrepMinutes() : DEFAULT_GENERAL_PREP_MINUTES;
    }

    private int resolveConcurrency(HotelEtaConfig config, String effectiveStation) {
        StationEtaSetting setting = config.stationDefaults().get(effectiveStation);
        if (setting != null) return setting.concurrency();
        StationEtaSetting general = config.stationDefaults().get("ALL");
        return general != null ? general.concurrency() : DEFAULT_CONCURRENCY;
    }

    private List<HotelKitchenStationService.StationDto> loadActiveStations(String hotelId) {
        if (stationService != null) {
            try {
                return stationService.listStations(hotelId, false);
            } catch (RuntimeException ignored) {
            }
        }
        return List.of();
    }

    private Map<String, Object> loadHotelReceiptDetails(String hotelId) {
        List<String> rows = jdbc.queryForList(
                "SELECT receipt_details::text FROM hotel WHERE id = ?",
                String.class, hotelId);
        if (rows.isEmpty() || rows.getFirst() == null || rows.getFirst().isBlank()) {
            return new LinkedHashMap<>();
        }
        try {
            Map<String, Object> parsed = objectMapper.readValue(rows.getFirst(), new TypeReference<>() {});
            return parsed == null ? new LinkedHashMap<>() : new LinkedHashMap<>(parsed);
        } catch (Exception ignored) {
            return new LinkedHashMap<>();
        }
    }

    private void saveHotelReceiptDetails(String hotelId, Map<String, Object> details) {
        try {
            String json = objectMapper.writeValueAsString(details == null ? Map.of() : details);
            jdbc.update("""
                    UPDATE hotel
                       SET receipt_details = ?::jsonb,
                           updated_at = COALESCE(updated_at, NOW())
                     WHERE id = ?
                    """, json, hotelId);
        } catch (Exception ignored) {
        }
    }

    private static int[] buildRange(int remainingMin, int baseScaledPrep) {
        int safeRemaining = Math.max(1, remainingMin);
        int band = safeRemaining <= 4 ? 1 : (baseScaledPrep >= 10 || safeRemaining >= 10 ? 2 : 1);
        int min = Math.max(1, safeRemaining - band);
        int max = Math.max(min + 1, safeRemaining + band);
        return new int[] {min, max};
    }

    private static String formatRangeLabel(int min, int max) {
        return "~" + min + "–" + max + " min";
    }

    private static boolean isTakeawayOrderType(String orderType) {
        if (orderType == null) return false;
        String upper = orderType.trim().toUpperCase(Locale.ROOT);
        return "TAKEAWAY".equals(upper) || "PARCEL".equals(upper);
    }

    private static String normalizeStationCode(String raw) {
        if (raw == null || raw.isBlank()) return "ALL";
        return raw.trim().replace('-', '_').replace(' ', '_').toUpperCase(Locale.ROOT);
    }

    private static int intValue(Object raw, int fallback) {
        if (raw instanceof Number n) return n.intValue();
        if (raw instanceof String s) {
            try {
                return Integer.parseInt(s.trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return fallback;
    }

    private static int clampInt(int value, int min, int max, int fallback) {
        if (value < min || value > max) {
            return Math.max(min, Math.min(max, value == 0 ? fallback : value));
        }
        return value;
    }
}
