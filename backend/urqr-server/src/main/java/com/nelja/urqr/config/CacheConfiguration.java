package com.nelja.urqr.config;

import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.CachingConfigurer;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.interceptor.CacheErrorHandler;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheManager;
import org.springframework.data.redis.connection.RedisConnectionFactory;

/** Short-lived shared caches for live reports and public QR menus. */
@Configuration
@EnableCaching
public class CacheConfiguration implements CachingConfigurer {

    private static final Logger log = LoggerFactory.getLogger(CacheConfiguration.class);

    static final Duration DAILY_SALES_TTL = Duration.ofSeconds(3);
    static final Duration PUBLIC_MENU_TTL = Duration.ofSeconds(20);
    static final Duration KITCHEN_SLA_TTL = Duration.ofSeconds(10);
    static final Duration INVENTORY_RECIPE_TTL = Duration.ofSeconds(30);

    @Bean
    CacheManager cacheManager(RedisConnectionFactory connectionFactory) {
        RedisCacheConfiguration defaults = RedisCacheConfiguration.defaultCacheConfig()
                .disableCachingNullValues();

        return RedisCacheManager.builder(connectionFactory)
                .cacheDefaults(defaults.entryTtl(Duration.ofSeconds(5)))
                .withCacheConfiguration("dailySales", defaults.entryTtl(DAILY_SALES_TTL))
                .withCacheConfiguration("publicMenu", defaults.entryTtl(PUBLIC_MENU_TTL))
                .withCacheConfiguration("kitchenSlaPolicy", defaults.entryTtl(KITCHEN_SLA_TTL))
                .withCacheConfiguration("inventoryRecipes", defaults.entryTtl(INVENTORY_RECIPE_TTL))
                .build();
    }

    /** Keep PostgreSQL authoritative and continue serving requests while Redis is unavailable. */
    @Override
    public CacheErrorHandler errorHandler() {
        return new CacheErrorHandler() {
            @Override
            public void handleCacheGetError(RuntimeException exception, Cache cache, Object key) {
                log.warn("Redis read failed for cache {}; continuing with the database", cache.getName(), exception);
            }

            @Override
            public void handleCachePutError(RuntimeException exception, Cache cache, Object key, Object value) {
                log.warn("Redis write failed for cache {}; database transaction remains authoritative",
                        cache.getName(), exception);
            }

            @Override
            public void handleCacheEvictError(RuntimeException exception, Cache cache, Object key) {
                log.warn("Redis eviction failed for cache {}; entries remain TTL bounded", cache.getName(), exception);
            }

            @Override
            public void handleCacheClearError(RuntimeException exception, Cache cache) {
                log.warn("Redis clear failed for cache {}; entries remain TTL bounded", cache.getName(), exception);
            }
        };
    }
}
