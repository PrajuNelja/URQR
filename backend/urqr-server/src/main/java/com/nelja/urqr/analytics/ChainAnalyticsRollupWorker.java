package com.nelja.urqr.analytics;

import com.nelja.urqr.auth.security.HotelRlsContext;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Rebuilds only queued hotel business days, outside customer request threads. */
@Component
public class ChainAnalyticsRollupWorker {
    private static final int BATCH_SIZE = 12;

    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;

    public ChainAnalyticsRollupWorker(JdbcTemplate jdbc, HotelRlsContext rls) {
        this.jdbc = jdbc;
        this.rls = rls;
    }

    @Scheduled(fixedDelayString = "${app.analytics.chain-rollup-delay-ms:1000}")
    @Transactional
    public void refreshQueuedDays() {
        rls.allowPlatformAdministration();
        List<RollupDay> days = jdbc.query("""
                SELECT hotel_id, business_date
                  FROM chain_analytics_rollup_queue
                 ORDER BY requested_at, hotel_id, business_date
                 LIMIT ? FOR UPDATE SKIP LOCKED
                """, (rs, rowNum) -> new RollupDay(rs.getString("hotel_id"), rs.getObject("business_date", LocalDate.class)),
                BATCH_SIZE);
        for (RollupDay day : days) refresh(day);
    }

    private void refresh(RollupDay day) {
        BusinessBounds bounds = jdbc.query("""
                SELECT (CAST(? AS date)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone AS starts_at,
                       ((CAST(? AS date) + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone AS ends_at
                  FROM hotel h WHERE h.id = ?
                """, rs -> rs.next() ? new BusinessBounds(rs.getTimestamp("starts_at").toInstant(),
                        rs.getTimestamp("ends_at").toInstant()) : null, day.businessDate(), day.businessDate(), day.hotelId());
        if (bounds == null) {
            jdbc.update("DELETE FROM chain_analytics_rollup_queue WHERE hotel_id = ? AND business_date = ?",
                    day.hotelId(), day.businessDate());
            return;
        }

        Summary summary = jdbc.query("""
                SELECT COUNT(*) FILTER (WHERE status = 'COMPLETED' AND payment_status = 'PAID') AS paid_orders,
                       COALESCE(SUM(grand_total) FILTER (WHERE status = 'COMPLETED' AND payment_status = 'PAID'), 0) AS gross_sales,
                       COALESCE(SUM(refunded_amount) FILTER (WHERE status = 'COMPLETED' AND payment_status = 'PAID'), 0) AS refunds,
                       COALESCE(SUM(tax_total * GREATEST(grand_total - refunded_amount, 0)
                           / NULLIF(grand_total, 0)) FILTER (WHERE status = 'COMPLETED' AND payment_status = 'PAID'), 0) AS tax_total,
                       COALESCE(SUM(discount_total) FILTER (WHERE status = 'COMPLETED' AND payment_status = 'PAID'), 0) AS discount_total
                  FROM pos_order WHERE hotel_id = ? AND created_at >= ? AND created_at < ?
                """, rs -> rs.next() ? new Summary(rs.getLong("paid_orders"), rs.getBigDecimal("gross_sales"),
                        rs.getBigDecimal("refunds"), rs.getBigDecimal("tax_total"), rs.getBigDecimal("discount_total"), 0,
                        BigDecimal.ZERO) : Summary.ZERO, day.hotelId(), Timestamp.from(bounds.startsAt()),
                Timestamp.from(bounds.endsAt()));
        long cancelled = jdbc.queryForObject("""
                SELECT COUNT(*) FROM pos_order
                 WHERE hotel_id = ? AND status = 'CANCELLED'
                   AND COALESCE(cancelled_at, updated_at) >= ? AND COALESCE(cancelled_at, updated_at) < ?
                """, Long.class, day.hotelId(), Timestamp.from(bounds.startsAt()), Timestamp.from(bounds.endsAt()));
        Summary withTurns = jdbc.query("""
                WITH sessions AS (
                    SELECT chair_id, vacated_at, MIN(created_at) AS started_at, MAX(vacated_at) AS ended_at
                      FROM pos_order
                     WHERE hotel_id = ? AND chair_id IS NOT NULL AND vacated_at IS NOT NULL
                       AND created_at < ? AND vacated_at >= ?
                     GROUP BY chair_id, vacated_at
                    HAVING MIN(created_at) >= ? AND MIN(created_at) < ?
                )
                SELECT COUNT(*) AS chair_turns,
                       COALESCE(AVG(EXTRACT(EPOCH FROM (ended_at - started_at))), 0) AS average_turn_seconds
                  FROM sessions WHERE ended_at >= started_at
                """, rs -> rs.next() ? new Summary(summary.paidOrders(), summary.grossSales(), summary.refunds(),
                        summary.taxTotal(), summary.discountTotal(), rs.getLong("chair_turns"),
                        rs.getBigDecimal("average_turn_seconds")) : summary,
                day.hotelId(), Timestamp.from(bounds.endsAt()), Timestamp.from(bounds.startsAt()),
                Timestamp.from(bounds.startsAt()), Timestamp.from(bounds.endsAt()));

        jdbc.update("""
                INSERT INTO chain_analytics_daily_rollup
                  (hotel_id, business_date, paid_order_count, cancelled_order_count, gross_sales, refunded_amount,
                   net_sales, tax_total, discount_total, chair_turns, average_chair_turn_seconds, refreshed_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp())
                ON CONFLICT (hotel_id, business_date) DO UPDATE SET
                    paid_order_count = EXCLUDED.paid_order_count,
                    cancelled_order_count = EXCLUDED.cancelled_order_count,
                    gross_sales = EXCLUDED.gross_sales,
                    refunded_amount = EXCLUDED.refunded_amount,
                    net_sales = EXCLUDED.net_sales,
                    tax_total = EXCLUDED.tax_total,
                    discount_total = EXCLUDED.discount_total,
                    chair_turns = EXCLUDED.chair_turns,
                    average_chair_turn_seconds = EXCLUDED.average_chair_turn_seconds,
                    refreshed_at = clock_timestamp()
                """, day.hotelId(), day.businessDate(), withTurns.paidOrders(), cancelled,
                withTurns.grossSales(), withTurns.refunds(), withTurns.grossSales().subtract(withTurns.refunds()),
                withTurns.taxTotal(), withTurns.discountTotal(), withTurns.chairTurns(), withTurns.averageTurnSeconds());

        jdbc.update("DELETE FROM chain_analytics_tender_rollup WHERE hotel_id = ? AND business_date = ?",
                day.hotelId(), day.businessDate());
        jdbc.update("""
                INSERT INTO chain_analytics_tender_rollup (hotel_id, business_date, method, amount, order_count)
                SELECT o.hotel_id, CAST(? AS date), p.method, COALESCE(SUM(p.amount), 0), COUNT(DISTINCT p.order_id)
                  FROM pos_order o JOIN payment p ON p.hotel_id = o.hotel_id AND p.order_id = o.id
                 WHERE o.hotel_id = ? AND o.status = 'COMPLETED' AND o.payment_status = 'PAID'
                   AND o.created_at >= ? AND o.created_at < ?
                   AND COALESCE(p.refund_status, 'NONE') <> 'REFUNDED'
                 GROUP BY o.hotel_id, p.method
                """, day.businessDate(), day.hotelId(), Timestamp.from(bounds.startsAt()), Timestamp.from(bounds.endsAt()));

        jdbc.update("DELETE FROM chain_analytics_item_rollup WHERE hotel_id = ? AND business_date = ?",
                day.hotelId(), day.businessDate());
        jdbc.update("""
                INSERT INTO chain_analytics_item_rollup
                  (hotel_id, business_date, item_key, item_name, quantity, sales_ex_tax, tax_total)
                SELECT o.hotel_id, CAST(? AS date),
                       COALESCE(NULLIF(UPPER(BTRIM(oi.canonical_sku_snapshot)), ''),
                           NULLIF(REGEXP_REPLACE(LOWER(BTRIM(oi.name_snapshot)), '[^[:alnum:]]+', '-', 'g'), ''),
                           'UNNAMED'),
                       MIN(oi.name_snapshot), SUM(oi.quantity),
                       SUM(GREATEST(oi.line_total - oi.tax_cgst - oi.tax_sgst - oi.tax_vat, 0)
                           * GREATEST(o.grand_total - o.refunded_amount, 0) / NULLIF(o.grand_total, 0)),
                       SUM((oi.tax_cgst + oi.tax_sgst + oi.tax_vat)
                           * GREATEST(o.grand_total - o.refunded_amount, 0) / NULLIF(o.grand_total, 0))
                  FROM pos_order o JOIN order_item oi ON oi.hotel_id = o.hotel_id AND oi.order_id = o.id
                 WHERE o.hotel_id = ? AND o.status = 'COMPLETED' AND o.payment_status = 'PAID'
                   AND o.created_at >= ? AND o.created_at < ?
                   AND COALESCE(oi.kitchen_status, 'QUEUED') <> 'CANCELLED'
                 GROUP BY o.hotel_id, COALESCE(NULLIF(UPPER(BTRIM(oi.canonical_sku_snapshot)), ''),
                     NULLIF(REGEXP_REPLACE(LOWER(BTRIM(oi.name_snapshot)), '[^[:alnum:]]+', '-', 'g'), ''), 'UNNAMED')
                """, day.businessDate(), day.hotelId(), Timestamp.from(bounds.startsAt()), Timestamp.from(bounds.endsAt()));
        jdbc.update("DELETE FROM chain_analytics_rollup_queue WHERE hotel_id = ? AND business_date = ?",
                day.hotelId(), day.businessDate());
    }

    private record RollupDay(String hotelId, LocalDate businessDate) { }
    private record BusinessBounds(Instant startsAt, Instant endsAt) { }
    private record Summary(long paidOrders, BigDecimal grossSales, BigDecimal refunds, BigDecimal taxTotal,
            BigDecimal discountTotal, long chairTurns, BigDecimal averageTurnSeconds) {
        private static final Summary ZERO = new Summary(0, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                BigDecimal.ZERO, 0, BigDecimal.ZERO);
    }
}
