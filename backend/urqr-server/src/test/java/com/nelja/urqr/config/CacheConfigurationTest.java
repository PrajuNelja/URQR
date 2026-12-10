package com.nelja.urqr.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import java.time.Duration;
import org.junit.jupiter.api.Test;

class CacheConfigurationTest {

    @Test
    void configuresShortReportAndPublicMenuTtls() {
        assertEquals(Duration.ofSeconds(3), CacheConfiguration.DAILY_SALES_TTL);
        assertEquals(Duration.ofSeconds(20), CacheConfiguration.PUBLIC_MENU_TTL);
    }
}
