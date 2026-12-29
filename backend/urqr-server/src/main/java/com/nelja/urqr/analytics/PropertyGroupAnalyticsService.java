package com.nelja.urqr.analytics;

import com.nelja.urqr.auth.security.HotelRlsContext;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Group-limited reporting for a property owner. Chair turns are grouped by chair and vacate instant. */
@Service
public class PropertyGroupAnalyticsService {
    private static final String BOUNDS_CTE = """
            WITH requested AS (
                SELECT CAST(? AS date) AS from_date, CAST(? AS date) AS to_date, CAST(? AS varchar) AS group_id
            ), bounds AS (
                SELECT h.id AS hotel_id, h.name AS hotel_name, h.currency_code, h.timezone,
                       r.from_date, r.to_date,
                       (r.from_date::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone AS starts_at,
                       ((r.to_date + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone AS ends_at,
                       (clock_timestamp() AT TIME ZONE h.timezone
                           - COALESCE(h.day_cutoff, TIME '00:00'))::date AS current_business_date
                  FROM hotel h CROSS JOIN requested r
                 WHERE h.hotel_group_id = r.group_id AND h.status = 'ACTIVE'
            )
            """;

    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;

    public PropertyGroupAnalyticsService(JdbcTemplate jdbc, HotelRlsContext rls) {
        this.jdbc = jdbc;
        this.rls = rls;
    }

    @Transactional(readOnly = true)
    public Report report(String hotelGroupId, LocalDate from, LocalDate to) {
        validateRange(from, to);
        rls.bindHotelGroup(hotelGroupId);

        Map<String, OutletBuilder> outlets = new LinkedHashMap<>();
        jdbc.query(BOUNDS_CTE + """
                , past AS (
                    SELECT r.hotel_id, SUM(r.paid_order_count) AS paid_orders,
                           SUM(r.cancelled_order_count) AS cancelled_orders,
                           SUM(r.gross_sales) AS gross_sales, SUM(r.refunded_amount) AS refunds,
                           SUM(r.net_sales) AS net_sales, SUM(r.tax_total) AS tax_total,
                           SUM(r.discount_total) AS discount_total
                      FROM chain_analytics_daily_rollup r JOIN bounds b ON b.hotel_id = r.hotel_id
                     WHERE r.business_date >= b.from_date AND r.business_date <= b.to_date
                       AND r.business_date < b.current_business_date
                     GROUP BY r.hotel_id
                ), live AS (
                    SELECT b.hotel_id,
                           COUNT(o.id) FILTER (WHERE o.status = 'COMPLETED' AND o.payment_status = 'PAID') AS paid_orders,
                           (SELECT COUNT(*) FROM pos_order c
                             WHERE c.hotel_id = b.hotel_id AND c.status = 'CANCELLED'
                               AND COALESCE(c.cancelled_at, c.updated_at) >= GREATEST(b.starts_at,
                                   ((b.current_business_date::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                               AND COALESCE(c.cancelled_at, c.updated_at) < LEAST(b.ends_at,
                                   (((b.current_business_date + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))) AS cancelled_orders,
                           COALESCE(SUM(o.grand_total) FILTER (WHERE o.status = 'COMPLETED' AND o.payment_status = 'PAID'), 0) AS gross_sales,
                           COALESCE(SUM(o.refunded_amount) FILTER (WHERE o.status = 'COMPLETED' AND o.payment_status = 'PAID'), 0) AS refunds,
                           COALESCE(SUM(o.grand_total - o.refunded_amount) FILTER (WHERE o.status = 'COMPLETED' AND o.payment_status = 'PAID'), 0) AS net_sales,
                           COALESCE(SUM(o.tax_total * GREATEST(o.grand_total - o.refunded_amount, 0)
                               / NULLIF(o.grand_total, 0)) FILTER (WHERE o.status = 'COMPLETED' AND o.payment_status = 'PAID'), 0) AS tax_total,
                           COALESCE(SUM(o.discount_total) FILTER (WHERE o.status = 'COMPLETED' AND o.payment_status = 'PAID'), 0) AS discount_total
                      FROM bounds b JOIN hotel h ON h.id = b.hotel_id
                      LEFT JOIN pos_order o ON o.hotel_id = b.hotel_id
                           AND o.created_at >= GREATEST(b.starts_at,
                               ((b.current_business_date::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                           AND o.created_at < LEAST(b.ends_at,
                               (((b.current_business_date + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                     WHERE b.from_date <= b.current_business_date AND b.to_date >= b.current_business_date
                     GROUP BY b.hotel_id, b.starts_at, b.ends_at, b.current_business_date, h.day_cutoff, h.timezone
                )
                SELECT b.hotel_id, b.hotel_name, b.currency_code, b.timezone,
                       COALESCE(p.paid_orders, 0) + COALESCE(l.paid_orders, 0) AS paid_orders,
                       COALESCE(p.cancelled_orders, 0) + COALESCE(l.cancelled_orders, 0) AS cancelled_orders,
                       COALESCE(p.gross_sales, 0) + COALESCE(l.gross_sales, 0) AS gross_sales,
                       COALESCE(p.refunds, 0) + COALESCE(l.refunds, 0) AS refunds,
                       COALESCE(p.net_sales, 0) + COALESCE(l.net_sales, 0) AS net_sales,
                       COALESCE(p.tax_total, 0) + COALESCE(l.tax_total, 0) AS tax_total,
                       COALESCE(p.discount_total, 0) + COALESCE(l.discount_total, 0) AS discount_total
                  FROM bounds b LEFT JOIN past p ON p.hotel_id = b.hotel_id
                  LEFT JOIN live l ON l.hotel_id = b.hotel_id
                 ORDER BY b.hotel_name, b.hotel_id
                """, (org.springframework.jdbc.core.RowCallbackHandler) rs -> outlets.put(rs.getString("hotel_id"), new OutletBuilder(
                        rs.getString("hotel_id"), rs.getString("hotel_name"), rs.getString("currency_code"),
                        rs.getString("timezone"), rs.getLong("paid_orders"), rs.getLong("cancelled_orders"),
                        rs.getBigDecimal("gross_sales"), rs.getBigDecimal("refunds"),
                        rs.getBigDecimal("net_sales"), rs.getBigDecimal("tax_total"),
                        rs.getBigDecimal("discount_total"))), from, to, hotelGroupId);

        jdbc.query(BOUNDS_CTE + """
                , tender_rows AS (
                    SELECT r.hotel_id, r.method, r.amount, r.order_count
                      FROM chain_analytics_tender_rollup r JOIN bounds b ON b.hotel_id = r.hotel_id
                     WHERE r.business_date >= b.from_date AND r.business_date <= b.to_date
                       AND r.business_date < b.current_business_date
                    UNION ALL
                    SELECT b.hotel_id, p.method, COALESCE(SUM(p.amount), 0), COUNT(DISTINCT p.order_id)
                      FROM bounds b JOIN hotel h ON h.id = b.hotel_id
                      JOIN pos_order o ON o.hotel_id = b.hotel_id AND o.status = 'COMPLETED'
                           AND o.payment_status = 'PAID'
                           AND o.created_at >= GREATEST(b.starts_at,
                               ((b.current_business_date::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                           AND o.created_at < LEAST(b.ends_at,
                               (((b.current_business_date + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                      JOIN payment p ON p.hotel_id = o.hotel_id AND p.order_id = o.id
                           AND COALESCE(p.refund_status, 'NONE') <> 'REFUNDED'
                     WHERE b.from_date <= b.current_business_date AND b.to_date >= b.current_business_date
                     GROUP BY b.hotel_id, p.method
                )
                SELECT hotel_id, method, SUM(amount) AS amount, SUM(order_count) AS order_count
                  FROM tender_rows GROUP BY hotel_id, method ORDER BY hotel_id, method
                """, rs -> {
                    OutletBuilder outlet = outlets.get(rs.getString("hotel_id"));
                    if (outlet != null) outlet.tenders.add(new Tender(rs.getString("method"),
                            rs.getBigDecimal("amount"), rs.getLong("order_count")));
                }, from, to, hotelGroupId);

        jdbc.query(BOUNDS_CTE + """
                , expected_past AS (
                    SELECT r.hotel_id, SUM(r.amount) AS amount
                      FROM chain_analytics_tender_rollup r JOIN bounds b ON b.hotel_id = r.hotel_id
                     WHERE r.method = 'CASH' AND r.business_date >= b.from_date AND r.business_date <= b.to_date
                       AND r.business_date < b.current_business_date
                     GROUP BY r.hotel_id
                ), expected_today AS (
                    SELECT b.hotel_id, COALESCE(SUM(p.amount), 0) AS amount
                      FROM bounds b JOIN hotel h ON h.id = b.hotel_id
                      JOIN pos_order o ON o.hotel_id = b.hotel_id AND o.status = 'COMPLETED'
                           AND o.payment_status = 'PAID'
                           AND o.created_at >= GREATEST(b.starts_at,
                               ((b.current_business_date::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                           AND o.created_at < LEAST(b.ends_at,
                               (((b.current_business_date + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                      JOIN payment p ON p.hotel_id = o.hotel_id AND p.order_id = o.id
                           AND p.method = 'CASH' AND COALESCE(p.refund_status, 'NONE') <> 'REFUNDED'
                     WHERE b.from_date <= b.current_business_date AND b.to_date >= b.current_business_date
                     GROUP BY b.hotel_id
                ), counted AS (
                    SELECT c.hotel_id, SUM(c.counted_cash) AS counted_cash
                      FROM chain_cash_reconciliation c JOIN bounds b ON b.hotel_id = c.hotel_id
                     WHERE c.business_date >= b.from_date AND c.business_date <= b.to_date
                     GROUP BY c.hotel_id
                )
                SELECT b.hotel_id, COALESCE(p.amount, 0) + COALESCE(t.amount, 0) AS expected_cash,
                       c.counted_cash, c.counted_cash IS NOT NULL AS has_cash_count
                  FROM bounds b LEFT JOIN expected_past p ON p.hotel_id = b.hotel_id
                  LEFT JOIN expected_today t ON t.hotel_id = b.hotel_id
                  LEFT JOIN counted c ON c.hotel_id = b.hotel_id
                """, rs -> {
                    OutletBuilder outlet = outlets.get(rs.getString("hotel_id"));
                    if (outlet != null) {
                        outlet.expectedCash = zero(rs.getBigDecimal("expected_cash"));
                        outlet.hasCashCount = rs.getBoolean("has_cash_count");
                        outlet.countedCash = outlet.hasCashCount ? zero(rs.getBigDecimal("counted_cash")) : null;
                        outlet.cashVariance = outlet.hasCashCount
                                ? outlet.countedCash.subtract(outlet.expectedCash) : null;
                    }
                }, from, to, hotelGroupId);

        jdbc.query(BOUNDS_CTE + """
                , item_rows AS (
                    SELECT r.hotel_id, r.item_key, r.item_name, r.quantity, r.sales_ex_tax, r.tax_total
                      FROM chain_analytics_item_rollup r JOIN bounds b ON b.hotel_id = r.hotel_id
                     WHERE r.business_date >= b.from_date AND r.business_date <= b.to_date
                       AND r.business_date < b.current_business_date
                    UNION ALL
                    SELECT b.hotel_id,
                           COALESCE(NULLIF(UPPER(BTRIM(oi.canonical_sku_snapshot)), ''),
                               NULLIF(REGEXP_REPLACE(LOWER(BTRIM(oi.name_snapshot)), '[^[:alnum:]]+', '-', 'g'), ''), 'UNNAMED'),
                           MIN(oi.name_snapshot), SUM(oi.quantity),
                           SUM(GREATEST(oi.line_total - oi.tax_cgst - oi.tax_sgst - oi.tax_vat, 0)
                               * GREATEST(o.grand_total - o.refunded_amount, 0) / NULLIF(o.grand_total, 0)),
                           SUM((oi.tax_cgst + oi.tax_sgst + oi.tax_vat)
                               * GREATEST(o.grand_total - o.refunded_amount, 0) / NULLIF(o.grand_total, 0))
                      FROM bounds b JOIN hotel h ON h.id = b.hotel_id
                      JOIN pos_order o ON o.hotel_id = b.hotel_id AND o.status = 'COMPLETED'
                           AND o.payment_status = 'PAID'
                           AND o.created_at >= GREATEST(b.starts_at,
                               ((b.current_business_date::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                           AND o.created_at < LEAST(b.ends_at,
                               (((b.current_business_date + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                      JOIN order_item oi ON oi.hotel_id = o.hotel_id AND oi.order_id = o.id
                     WHERE b.from_date <= b.current_business_date AND b.to_date >= b.current_business_date
                       AND COALESCE(oi.kitchen_status, 'QUEUED') <> 'CANCELLED'
                     GROUP BY b.hotel_id, COALESCE(NULLIF(UPPER(BTRIM(oi.canonical_sku_snapshot)), ''),
                         NULLIF(REGEXP_REPLACE(LOWER(BTRIM(oi.name_snapshot)), '[^[:alnum:]]+', '-', 'g'), ''), 'UNNAMED')
                ), item_totals AS (
                    SELECT hotel_id, item_key, MIN(item_name) AS item_name, SUM(quantity) AS quantity,
                           SUM(sales_ex_tax) AS sales_ex_tax, SUM(tax_total) AS tax_total
                      FROM item_rows GROUP BY hotel_id, item_key
                ), ranked_items AS (
                    SELECT *, ROW_NUMBER() OVER (PARTITION BY hotel_id ORDER BY sales_ex_tax DESC, item_name) AS rank
                      FROM item_totals
                )
                SELECT hotel_id, item_key AS "itemKey", item_name AS "itemName", quantity,
                       sales_ex_tax AS "salesExTax", tax_total AS "taxTotal"
                  FROM ranked_items WHERE rank <= 5
                 ORDER BY hotel_id, rank
                """, rs -> {
                    OutletBuilder outlet = outlets.get(rs.getString("hotel_id"));
                    if (outlet != null) outlet.topItems.add(new TopItem(rs.getString("itemKey"),
                            rs.getString("itemName"), rs.getLong("quantity"),
                            rs.getBigDecimal("salesExTax"), rs.getBigDecimal("taxTotal")));
                }, from, to, hotelGroupId);

        jdbc.query(BOUNDS_CTE + """
                , past AS (
                    SELECT r.hotel_id, SUM(r.chair_turns) AS chair_turns,
                           SUM(r.average_chair_turn_seconds * r.chair_turns) AS turn_seconds
                      FROM chain_analytics_daily_rollup r JOIN bounds b ON b.hotel_id = r.hotel_id
                     WHERE r.business_date >= b.from_date AND r.business_date <= b.to_date
                       AND r.business_date < b.current_business_date
                     GROUP BY r.hotel_id
                ), chair_sessions AS (
                    SELECT b.hotel_id, o.chair_id, o.vacated_at,
                           MIN(o.created_at) AS started_at, MAX(o.vacated_at) AS ended_at
                      FROM bounds b JOIN hotel h ON h.id = b.hotel_id
                      JOIN pos_order o ON o.hotel_id = b.hotel_id AND o.chair_id IS NOT NULL
                           AND o.vacated_at IS NOT NULL
                           AND o.created_at >= GREATEST(b.starts_at,
                               ((b.current_business_date::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                           AND o.created_at < LEAST(b.ends_at,
                               (((b.current_business_date + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                     WHERE b.from_date <= b.current_business_date AND b.to_date >= b.current_business_date
                     GROUP BY b.hotel_id, o.chair_id, o.vacated_at
                    HAVING MIN(o.created_at) >= MIN(b.starts_at) AND MIN(o.created_at) < MIN(b.ends_at)
                ), live AS (
                    SELECT hotel_id, COUNT(*) AS chair_turns,
                           COALESCE(SUM(EXTRACT(EPOCH FROM (ended_at - started_at))), 0) AS turn_seconds
                      FROM chair_sessions WHERE ended_at >= started_at GROUP BY hotel_id
                )
                SELECT b.hotel_id, COALESCE(p.chair_turns, 0) + COALESCE(l.chair_turns, 0) AS chair_turns,
                       CASE WHEN COALESCE(p.chair_turns, 0) + COALESCE(l.chair_turns, 0) = 0 THEN 0
                         ELSE (COALESCE(p.turn_seconds, 0) + COALESCE(l.turn_seconds, 0))
                              / (COALESCE(p.chair_turns, 0) + COALESCE(l.chair_turns, 0)) END AS average_turn_seconds
                  FROM bounds b LEFT JOIN past p ON p.hotel_id = b.hotel_id
                  LEFT JOIN live l ON l.hotel_id = b.hotel_id
                """, rs -> {
                    OutletBuilder outlet = outlets.get(rs.getString("hotel_id"));
                    if (outlet != null) {
                        outlet.chairTurns = rs.getLong("chair_turns");
                        outlet.averageChairTurnSeconds = rs.getBigDecimal("average_turn_seconds");
                    }
                }, from, to, hotelGroupId);

        List<ChainTopItem> chainTopItems = jdbc.query(BOUNDS_CTE + """
                , item_rows AS (
                    SELECT b.hotel_id, b.currency_code, r.item_key, r.item_name, r.quantity, r.sales_ex_tax, r.tax_total
                      FROM chain_analytics_item_rollup r JOIN bounds b ON b.hotel_id = r.hotel_id
                     WHERE r.business_date >= b.from_date AND r.business_date <= b.to_date
                       AND r.business_date < b.current_business_date
                    UNION ALL
                    SELECT b.hotel_id, b.currency_code,
                           COALESCE(NULLIF(UPPER(BTRIM(oi.canonical_sku_snapshot)), ''),
                               NULLIF(REGEXP_REPLACE(LOWER(BTRIM(oi.name_snapshot)), '[^[:alnum:]]+', '-', 'g'), ''),
                               'UNNAMED') AS item_key,
                           MIN(oi.name_snapshot) AS item_name,
                           SUM(oi.quantity) AS quantity,
                           SUM(GREATEST(oi.line_total - oi.tax_cgst - oi.tax_sgst - oi.tax_vat, 0)
                               * GREATEST(o.grand_total - o.refunded_amount, 0) / NULLIF(o.grand_total, 0)) AS sales_ex_tax,
                           SUM((oi.tax_cgst + oi.tax_sgst + oi.tax_vat)
                               * GREATEST(o.grand_total - o.refunded_amount, 0) / NULLIF(o.grand_total, 0)) AS tax_total
                      FROM bounds b JOIN hotel h ON h.id = b.hotel_id
                      JOIN pos_order o ON o.hotel_id = b.hotel_id AND o.status = 'COMPLETED'
                           AND o.payment_status = 'PAID'
                           AND o.created_at >= GREATEST(b.starts_at,
                               ((b.current_business_date::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                           AND o.created_at < LEAST(b.ends_at,
                               (((b.current_business_date + 1)::timestamp + COALESCE(h.day_cutoff, TIME '00:00')) AT TIME ZONE h.timezone))
                      JOIN order_item oi ON oi.hotel_id = o.hotel_id AND oi.order_id = o.id
                     WHERE b.from_date <= b.current_business_date AND b.to_date >= b.current_business_date
                       AND COALESCE(oi.kitchen_status, 'QUEUED') <> 'CANCELLED'
                     GROUP BY b.hotel_id, b.currency_code, item_key
                ), item_totals AS (
                    SELECT currency_code, item_key, MIN(item_name) AS item_name,
                           COUNT(DISTINCT hotel_id) AS outlet_count, SUM(quantity) AS quantity,
                           SUM(sales_ex_tax) AS sales_ex_tax, SUM(tax_total) AS tax_total
                      FROM item_rows GROUP BY currency_code, item_key
                ), ranked_items AS (
                    SELECT *, ROW_NUMBER() OVER (PARTITION BY currency_code
                        ORDER BY sales_ex_tax DESC, quantity DESC, item_name) AS rank
                      FROM item_totals
                )
                SELECT item_key, item_name, currency_code, outlet_count, quantity, sales_ex_tax, tax_total
                  FROM ranked_items WHERE rank <= 10
                 ORDER BY currency_code, rank
                """, (rs, rowNum) -> new ChainTopItem(rs.getString("item_key"), rs.getString("item_name"),
                        rs.getString("currency_code"), rs.getLong("quantity"), rs.getBigDecimal("sales_ex_tax"),
                        rs.getBigDecimal("tax_total"), rs.getInt("outlet_count")), from, to, hotelGroupId);

        List<Outlet> result = outlets.values().stream().map(OutletBuilder::build).toList();
        Integer pendingRollupDays = jdbc.queryForObject(BOUNDS_CTE + """
                SELECT COUNT(*)
                  FROM bounds b
                  CROSS JOIN LATERAL generate_series(b.from_date::timestamp,
                      LEAST(b.to_date, b.current_business_date - 1)::timestamp, INTERVAL '1 day') AS day_series(day_value)
                  LEFT JOIN chain_analytics_daily_rollup r
                    ON r.hotel_id = b.hotel_id AND r.business_date = day_value::date
                 WHERE r.hotel_id IS NULL
                """, Integer.class, from, to, hotelGroupId);
        return new Report(from, to, Instant.now(), result, chainTopItems,
                pendingRollupDays == null ? 0 : pendingRollupDays);
    }

    @Transactional
    public void recordCashClose(String hotelGroupId, String hotelId, LocalDate businessDate,
            BigDecimal countedCash, String actorId, String note) {
        if (hotelGroupId == null || hotelGroupId.isBlank() || hotelId == null || hotelId.isBlank()
                || businessDate == null || countedCash == null || countedCash.signum() < 0
                || countedCash.scale() > 2 || countedCash.precision() > 14) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide a valid hotel, business date, and cash count");
        }
        rls.bindHotelGroup(hotelGroupId);
        Boolean belongs = jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM hotel WHERE id = ? AND hotel_group_id = ?)",
                Boolean.class, hotelId, hotelGroupId);
        if (!Boolean.TRUE.equals(belongs)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Outlet not found in this property group");
        jdbc.update("""
                INSERT INTO chain_cash_reconciliation (hotel_id, business_date, counted_cash, recorded_by, note)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (hotel_id, business_date) DO UPDATE SET
                    counted_cash = EXCLUDED.counted_cash, recorded_by = EXCLUDED.recorded_by,
                    note = EXCLUDED.note, recorded_at = clock_timestamp()
                """, hotelId, businessDate, countedCash, actorId, note == null ? null : note.trim());
    }

    public static void validateRange(LocalDate from, LocalDate to) {
        if (from == null || to == null || to.isBefore(from)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid analytics date range");
        }
        if (ChronoUnit.DAYS.between(from, to) >= 90) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Chain analytics supports date ranges of up to 90 days");
        }
    }

    private static BigDecimal zero(BigDecimal value) { return value == null ? BigDecimal.ZERO : value; }

    private static final class OutletBuilder {
        private final String hotelId;
        private final String name;
        private final String currencyCode;
        private final String timezone;
        private final long paidOrderCount;
        private final long cancelledOrderCount;
        private final BigDecimal grossSales;
        private final BigDecimal refundedAmount;
        private final BigDecimal netSales;
        private final BigDecimal taxTotal;
        private final BigDecimal discountTotal;
        private final List<Tender> tenders = new ArrayList<>();
        private final List<TopItem> topItems = new ArrayList<>();
        private long chairTurns;
        private BigDecimal averageChairTurnSeconds = BigDecimal.ZERO;
        private BigDecimal expectedCash = BigDecimal.ZERO;
        private BigDecimal countedCash;
        private BigDecimal cashVariance;
        private boolean hasCashCount;

        private OutletBuilder(String hotelId, String name, String currencyCode, String timezone,
                long paidOrderCount, long cancelledOrderCount, BigDecimal grossSales, BigDecimal refundedAmount,
                BigDecimal netSales, BigDecimal taxTotal, BigDecimal discountTotal) {
            this.hotelId = hotelId;
            this.name = name;
            this.currencyCode = currencyCode;
            this.timezone = timezone;
            this.paidOrderCount = paidOrderCount;
            this.cancelledOrderCount = cancelledOrderCount;
            this.grossSales = zero(grossSales);
            this.refundedAmount = zero(refundedAmount);
            this.netSales = zero(netSales);
            this.taxTotal = zero(taxTotal);
            this.discountTotal = zero(discountTotal);
        }

        private Outlet build() {
            return new Outlet(hotelId, name, currencyCode, timezone, paidOrderCount, cancelledOrderCount,
                    grossSales, netSales, netSales.subtract(taxTotal).max(BigDecimal.ZERO), refundedAmount, taxTotal, discountTotal, chairTurns,
                    zero(averageChairTurnSeconds), expectedCash, countedCash, cashVariance, hasCashCount,
                    List.copyOf(tenders), List.copyOf(topItems));
        }
    }

    public record Report(LocalDate from, LocalDate to, Instant generatedAt, List<Outlet> outlets,
            List<ChainTopItem> chainTopItems, int pendingRollupDays) {
        public Report(LocalDate from, LocalDate to, Instant generatedAt, List<Outlet> outlets) {
            this(from, to, generatedAt, outlets, List.of(), 0);
        }
        public Report(LocalDate from, LocalDate to, Instant generatedAt, List<Outlet> outlets,
                List<ChainTopItem> chainTopItems) {
            this(from, to, generatedAt, outlets, chainTopItems, 0);
        }
    }
    public record Outlet(String hotelId, String hotelName, String currencyCode, String timezone,
            long paidOrderCount, long cancelledOrderCount, BigDecimal grossSales, BigDecimal netSales,
            BigDecimal netSalesExTax, BigDecimal refundedAmount, BigDecimal taxTotal, BigDecimal discountTotal, long chairTurns,
            BigDecimal averageChairTurnSeconds, BigDecimal expectedCash, BigDecimal countedCash,
            BigDecimal cashVariance, boolean hasCashCount, List<Tender> tenders, List<TopItem> topItems) { }
    public record Tender(String method, BigDecimal amount, long orderCount) { }
    public record TopItem(String key, String itemName, long quantity, BigDecimal salesExTax, BigDecimal taxTotal) { }
    public record ChainTopItem(String key, String itemName, String currencyCode, long quantity,
            BigDecimal salesExTax, BigDecimal taxTotal, int outletCount) { }
}
