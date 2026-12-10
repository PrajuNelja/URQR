package com.nelja.urqr.config;

import java.time.Duration;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.cache.RedisCacheConfiguration;
import org.springframework.data.redis.cache.RedisCacheManager;
import org.springframework.data.redis.connection.RedisConnectionFactory;

/** Short-lived shared caches for live reports and public QR menus. */
@Configuration
@EnableCaching
public class CacheConfiguration {

    static final Duration DAILY_SALES_TTL = Duration.ofSeconds(3);
    static final Duration PUBLIC_MENU_TTL = Duration.ofSeconds(20);

    @Bean
    CacheManager cacheManager(RedisConnectionFactory connectionFactory) {
        RedisCacheConfiguration defaults = RedisCacheConfiguration.defaultCacheConfig()
                .disableCachingNullValues();

        return RedisCacheManager.builder(connectionFactory)
                .cacheDefaults(defaults.entryTtl(Duration.ofSeconds(5)))
                .withCacheConfiguration("dailySales", defaults.entryTtl(DAILY_SALES_TTL))
                .withCacheConfiguration("publicMenu", defaults.entryTtl(PUBLIC_MENU_TTL))
                .build();
    }
}
