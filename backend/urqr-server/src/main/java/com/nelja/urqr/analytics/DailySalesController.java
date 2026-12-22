package com.nelja.urqr.analytics;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.auth.security.HotelRlsContext;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/reports")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasAnyRole('MANAGER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
public class DailySalesController {

    private final DailySalesService service;
    private final CurrentHotel tenant;
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rls;

    public DailySalesController(DailySalesService service, CurrentHotel tenant,
            JdbcTemplate jdbc, HotelRlsContext rls) {
        this.service = service;
        this.tenant = tenant;
        this.jdbc = jdbc;
        this.rls = rls;
    }

    @GetMapping("/daily-sales")
    @PreAuthorize("hasAnyRole('MANAGER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
    public DailySalesService.Report report(@AuthenticationPrincipal Jwt jwt,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.report(tenant.hotelId(jwt), date);
    }

    @GetMapping(value = "/daily-sales/export", produces = "text/csv")
    @Operation(summary = "Export a daily sales report as a tax-ready CSV")
    @PreAuthorize("hasAnyRole('MANAGER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
    public ResponseEntity<String> export(@AuthenticationPrincipal Jwt jwt,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(defaultValue = "csv") String format) {
        if (!"csv".equalsIgnoreCase(format.trim())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only CSV export is supported");
        }
        DailySalesService.Report report = service.report(tenant.hotelId(jwt), date);
        String csv = "business_date,currency,total_payments,orders_with_payments,total_tax_collected,cgst,sgst,vat,"
                + "cancelled_orders,refunded_amount\r\n"
                + report.businessDate() + "," + report.currency() + ","
                + amount(report.totalPayments()) + "," + report.ordersWithPayments() + ","
                + amount(report.totalTaxCollected()) + "," + amount(report.cgst()) + ","
                + amount(report.sgst()) + "," + amount(report.vat()) + ","
                + report.cancelledOrders() + "," + amount(report.refundedAmount()) + "\r\n";
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"daily-sales-" + date + ".csv\"")
                .body(csv);
    }

    @GetMapping("/feedback")
    @PreAuthorize("hasAnyRole('MANAGER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
    @Transactional(readOnly = true)
    public FeedbackReport feedback(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) String hotelId) {
        boolean platformAdmin = hasRole(jwt, "PLATFORM_ADMIN");
        String scopeHotelId;
        if (platformAdmin) {
            scopeHotelId = normalizeOptionalHotelId(hotelId);
            rls.allowPlatformAdministration();
        } else {
            String managerHotelId = tenant.hotelId(jwt);
            if (hotelId != null && !hotelId.equals(managerHotelId)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Managers can only view feedback for their hotel");
            }
            scopeHotelId = managerHotelId;
            rls.bindHotel(scopeHotelId);
        }

        FeedbackTotals totals = jdbc.queryForObject("""
                SELECT COUNT(*) AS total,
                       COALESCE(ROUND(AVG(rating)::numeric, 2), 0) AS average_rating
                  FROM order_feedback
                 WHERE (CAST(? AS VARCHAR) IS NULL OR hotel_id = CAST(? AS VARCHAR))
                """, (rs, row) -> new FeedbackTotals(rs.getLong("total"), rs.getBigDecimal("average_rating")),
                scopeHotelId, scopeHotelId);

        Map<Integer, Long> ratingCounts = new LinkedHashMap<>();
        for (int rating = 1; rating <= 5; rating++) ratingCounts.put(rating, 0L);
        jdbc.query("""
                SELECT rating, COUNT(*) AS rating_count
                  FROM order_feedback
                 WHERE (CAST(? AS VARCHAR) IS NULL OR hotel_id = CAST(? AS VARCHAR))
                 GROUP BY rating
                """, (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                    ratingCounts.put(rs.getInt("rating"), rs.getLong("rating_count"));
                },
                scopeHotelId, scopeHotelId);

        Map<String, Long> tagCounts = new LinkedHashMap<>();
        jdbc.query("""
                SELECT tag_value, COUNT(*) AS tag_count
                  FROM order_feedback feedback
                  CROSS JOIN LATERAL jsonb_array_elements_text(feedback.tags) AS tags(tag_value)
                 WHERE (CAST(? AS VARCHAR) IS NULL OR feedback.hotel_id = CAST(? AS VARCHAR))
                 GROUP BY tag_value
                 ORDER BY tag_count DESC, tag_value
                """, (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
                    tagCounts.put(rs.getString("tag_value"), rs.getLong("tag_count"));
                },
                scopeHotelId, scopeHotelId);

        return new FeedbackReport(totals == null ? 0 : totals.total(),
                totals == null ? BigDecimal.ZERO : totals.averageRating(), ratingCounts, tagCounts,
                scopeHotelId, platformAdmin && scopeHotelId == null);
    }

    private static String amount(BigDecimal value) {
        return (value == null ? BigDecimal.ZERO : value).toPlainString();
    }

    private static String normalizeOptionalHotelId(String hotelId) {
        if (hotelId == null) return null;
        if (hotelId.isBlank() || hotelId.length() > 64
                || hotelId.chars().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid hotelId");
        }
        return hotelId;
    }

    private static boolean hasRole(Jwt jwt, String expectedRole) {
        Object roles = jwt.getClaims().get("roles");
        if (roles instanceof Iterable<?> values) {
            for (Object value : values) {
                if (expectedRole.equals(normalizeRole(String.valueOf(value)))) return true;
            }
            return false;
        }
        return roles != null && expectedRole.equals(normalizeRole(String.valueOf(roles)));
    }

    private static String normalizeRole(String role) {
        return role.startsWith("ROLE_") ? role.substring("ROLE_".length()) : role;
    }

    private record FeedbackTotals(long total, BigDecimal averageRating) { }

    public record FeedbackReport(long totalFeedback, BigDecimal averageRating,
            Map<Integer, Long> ratingCounts, Map<String, Long> tagCounts,
            String hotelId, boolean allHotels) { }
}
