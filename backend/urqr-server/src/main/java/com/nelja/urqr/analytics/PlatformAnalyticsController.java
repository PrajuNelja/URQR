package com.nelja.urqr.analytics;

import com.nelja.urqr.auth.security.HotelRlsContext;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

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
    @Operation(summary = "View cross-hotel sales, chair, and bridge totals")
    public Overview overview() {
        rls.allowPlatformAdministration();
        return jdbc.queryForObject("""
                WITH sales AS (
                    SELECT count(*) AS order_count,
                           COALESCE(sum(grand_total), 0) AS gross_sales
                      FROM pos_order
                     WHERE status = 'COMPLETED' AND payment_status = 'PAID'
                ), chairs AS (
                    SELECT count(*) FILTER (WHERE active) AS active_chairs,
                           count(*) AS total_chairs
                      FROM dining_chair
                ), bridges AS (
                    SELECT count(*) AS online_bridges
                      FROM device_heartbeat
                     WHERE upper(device_type) = 'BRIDGE'
                       AND bridge_online
                       AND last_seen_at >= clock_timestamp() - interval '2 minutes'
                )
                SELECT sales.order_count, sales.gross_sales, chairs.active_chairs,
                       chairs.total_chairs, bridges.online_bridges
                  FROM sales CROSS JOIN chairs CROSS JOIN bridges
                """, (rs, row) -> new Overview(rs.getLong("order_count"),
                rs.getBigDecimal("gross_sales"), rs.getLong("active_chairs"), rs.getLong("online_bridges"),
                rs.getLong("total_chairs")));
    }

    @GetMapping("/hotels/{hotelId}")
    @Transactional(readOnly = true)
    @Operation(summary = "View sales and chair totals for one hotel")
    public HotelAnalytics hotelAnalytics(@PathVariable String hotelId) {
        rls.allowPlatformAdministration();
        List<HotelAnalytics> rows = jdbc.query("""
                SELECT hotel.id AS hotel_id, hotel.name AS hotel_name,
                       hotel.currency_code,
                       (SELECT count(*) FROM pos_order order_row
                         WHERE order_row.hotel_id = hotel.id
                           AND order_row.status = 'COMPLETED'
                           AND order_row.payment_status = 'PAID') AS order_count,
                       (SELECT COALESCE(sum(order_row.grand_total), 0) FROM pos_order order_row
                         WHERE order_row.hotel_id = hotel.id
                           AND order_row.status = 'COMPLETED'
                           AND order_row.payment_status = 'PAID') AS gross_sales,
                       (SELECT count(*) FROM dining_chair chair_row
                         WHERE chair_row.hotel_id = hotel.id AND chair_row.active) AS active_chairs,
                       (SELECT count(*) FROM dining_chair chair_row
                         WHERE chair_row.hotel_id = hotel.id) AS total_chairs
                  FROM hotel
                 WHERE hotel.id = ?
                """, (rs, row) -> new HotelAnalytics(
                rs.getString("hotel_id"), rs.getString("hotel_name"), rs.getString("currency_code"),
                rs.getLong("order_count"), rs.getBigDecimal("gross_sales"),
                rs.getLong("active_chairs"), rs.getLong("total_chairs")), hotelId);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found");
        }
        return rows.getFirst();
    }

    public record Overview(long orderCount, BigDecimal grossSales, long activeChairs, long onlineBridges,
            long totalChairs) { }

    public record HotelAnalytics(String hotelId, String hotelName, String currencyCode, long orderCount,
            BigDecimal grossSales, long activeChairs, long totalChairs) { }
}
