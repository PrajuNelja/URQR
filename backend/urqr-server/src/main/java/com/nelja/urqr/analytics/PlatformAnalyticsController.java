package com.nelja.urqr.analytics;

import com.nelja.urqr.auth.security.HotelRlsContext;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.math.BigDecimal;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/platform/analytics")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PlatformAnalyticsController {

    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;

    public PlatformAnalyticsController(JdbcTemplate jdbc, HotelRlsContext rls) {
        this.jdbc = jdbc;
        this.rls = rls;
    }

    @GetMapping("/overview")
    @Transactional(readOnly = true)
    @Operation(summary = "View cross-hotel sales, tables, and bridge status")
    public Overview overview() {
        rls.allowPlatformAdministration();
        return jdbc.queryForObject("""
                WITH sales AS (
                    SELECT count(*) AS order_count,
                           COALESCE(sum(grand_total), 0) AS gross_sales
                      FROM pos_order
                     WHERE status = 'COMPLETED' AND payment_status = 'PAID'
                ), tables AS (
                    SELECT count(*) AS active_tables FROM dining_table WHERE active
                ), bridges AS (
                    SELECT count(*) AS online_bridges
                      FROM device_heartbeat
                     WHERE upper(device_type) = 'BRIDGE'
                       AND bridge_online
                       AND last_seen_at >= clock_timestamp() - interval '2 minutes'
                )
                SELECT sales.order_count, sales.gross_sales, tables.active_tables, bridges.online_bridges
                  FROM sales CROSS JOIN tables CROSS JOIN bridges
                """, (rs, row) -> new Overview(rs.getLong("order_count"),
                rs.getBigDecimal("gross_sales"), rs.getLong("active_tables"), rs.getLong("online_bridges")));
    }

    public record Overview(long orderCount, BigDecimal grossSales, long activeTables, long onlineBridges) { }
}
