package com.nelja.urqr.billing.catalog.item;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nelja.urqr.billing.catalog.dto.CatalogProductDto;
import com.nelja.urqr.common.access.LiveOrderEtaService;
import com.nelja.urqr.common.realtime.HotelCatalogInvalidatedEvent;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import com.nelja.urqr.auth.hotel.HotelService;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.context.event.EventListener;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Redis cache for the manager POS catalog; the key is scoped to one hotel. */
@Service
public class MenuCatalogCache {

    private static final Duration TTL = Duration.ofSeconds(60);
    private static final TypeReference<List<CatalogProductDto>> CATALOG_TYPE = new TypeReference<>() { };

    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final MenuItemRepository items;
    private final CacheManager springCacheManager;
    private final LiveOrderEtaService liveOrderEta;

    @Autowired
    public MenuCatalogCache(StringRedisTemplate redis, ObjectMapper objectMapper, MenuItemRepository items,
            CacheManager springCacheManager,
            @Autowired(required = false) LiveOrderEtaService liveOrderEta) {
        this.redis = redis;
        this.objectMapper = objectMapper;
        this.items = items;
        this.springCacheManager = springCacheManager;
        this.liveOrderEta = liveOrderEta;
    }

    public MenuCatalogCache(StringRedisTemplate redis, ObjectMapper objectMapper, MenuItemRepository items,
            CacheManager springCacheManager) {
        this(redis, objectMapper, items, springCacheManager, null);
    }

    /** Constructor retained for focused cache unit tests. */
    public MenuCatalogCache(StringRedisTemplate redis, ObjectMapper objectMapper, MenuItemRepository items) {
        this(redis, objectMapper, items, null, null);
    }

    @EventListener
    public void onHotelCatalogInvalidated(HotelCatalogInvalidatedEvent event) {
        if (event != null && event.hotelId() != null) {
            evictAfterCommit(event.hotelId());
        }
    }

    public List<CatalogProductDto> get(String hotelId) {
        String key = key(hotelId);
        String cached = redis.opsForValue().get(key);
        if (cached != null) {
            try {
                return objectMapper.readValue(cached, CATALOG_TYPE);
            } catch (Exception invalidCacheValue) {
                redis.delete(key);
            }
        }

        Map<String, Integer> prepTimes = liveOrderEta != null
                ? liveOrderEta.getAllItemPrepTimeMinutes(hotelId)
                : Map.of();
        List<CatalogProductDto> catalog = items.findPosMenu(hotelId, null).stream()
                .map(item -> new CatalogProductDto(item.getId(), item.getCategoryId(), item.getName(),
                        item.getPrice(), item.isAvailable(), item.getDiscountPercent(), item.getCgstRate(),
                        item.getSgstRate(), item.getVatRate(), item.getKitchenStation(), item.getImageUrl(),
                        item.isVegetarian(), item.getDietaryType(), prepTimes.get(item.getId())))
                .toList();
        try {
            redis.opsForValue().set(key, objectMapper.writeValueAsString(catalog), TTL);
        } catch (Exception serializationFailure) {
            throw new IllegalStateException("Catalog response could not be cached", serializationFailure);
        }
        return catalog;
    }

    @EventListener
    public void onHotelCatalogUpdated(HotelService.HotelCatalogUpdatedEvent event) {
        evictAfterCommit(event.hotelId());
    }

    public void evictAfterCommit(String hotelId) {
        String key = key(hotelId);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() { evict(key, hotelId); }
            });
        } else {
            evict(key, hotelId);
        }
    }

    private void evict(String catalogKey, String hotelId) {
        redis.delete(catalogKey);
        if (springCacheManager != null) {
            Cache publicMenu = springCacheManager.getCache("publicMenu");
            if (publicMenu != null) publicMenu.evict(hotelId);
        }
    }

    private static String key(String hotelId) {
        return "hotel:" + hotelId + ":catalog";
    }
}
