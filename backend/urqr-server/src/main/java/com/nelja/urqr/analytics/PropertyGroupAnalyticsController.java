package com.nelja.urqr.analytics;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.io.BufferedWriter;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/property-admin/analytics/chain")
@PreAuthorize("hasRole('PROPERTY_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PropertyGroupAnalyticsController {
    private final PropertyGroupAnalyticsService analytics;
    private final CurrentHotel currentHotel;

    public PropertyGroupAnalyticsController(PropertyGroupAnalyticsService analytics, CurrentHotel currentHotel) {
        this.analytics = analytics;
        this.currentHotel = currentHotel;
    }

    @GetMapping
    @Operation(summary = "Compare sales, tenders, popular dishes, and chair turns across an owner's hotels")
    public PropertyGroupAnalyticsService.Report report(@AuthenticationPrincipal Jwt jwt,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return analytics.report(currentHotel.hotelGroupId(jwt), from, to);
    }

    @PutMapping("/cash-close")
    @Operation(summary = "Record an outlet's counted cash for its business day")
    public void recordCashClose(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CashCloseRequest request) {
        analytics.recordCashClose(currentHotel.hotelGroupId(jwt), request.hotelId(), request.businessDate(),
                request.countedCash(), currentHotel.userId(jwt), request.note());
    }

    @GetMapping(value = "/export", produces = "text/csv")
    @Operation(summary = "Download chain analytics as CSV for a range up to 90 days")
    public ResponseEntity<StreamingResponseBody> export(@AuthenticationPrincipal Jwt jwt,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        PropertyGroupAnalyticsService.Report report = analytics.report(currentHotel.hotelGroupId(jwt), from, to);
        StreamingResponseBody body = output -> {
            try (BufferedWriter csv = new BufferedWriter(new OutputStreamWriter(output, StandardCharsets.UTF_8))) {
                csv.write("record_type,hotel_id,hotel_name,currency,from,to,gross_sales,net_sales,net_sales_ex_tax,refunds,tax,discount,paid_orders,cancelled_orders,chair_turns,average_turn_seconds,cash_expected,cash_counted,cash_variance,detail,quantity,amount,order_count,outlet_count\r\n");
                for (PropertyGroupAnalyticsService.Outlet outlet : report.outlets()) {
                    csv.write("OUTLET," + cell(outlet.hotelId()) + ',' + cell(outlet.hotelName()) + ','
                            + cell(outlet.currencyCode()) + ',' + report.from() + ',' + report.to() + ','
                            + outlet.grossSales() + ',' + outlet.netSales() + ',' + outlet.netSalesExTax() + ','
                            + outlet.refundedAmount() + ',' + outlet.taxTotal() + ',' + outlet.discountTotal() + ','
                            + outlet.paidOrderCount() + ',' + outlet.cancelledOrderCount() + ',' + outlet.chairTurns() + ','
                            + outlet.averageChairTurnSeconds() + ',' + outlet.expectedCash() + ','
                            + (outlet.hasCashCount() ? outlet.countedCash() : "") + ','
                            + (outlet.hasCashCount() ? outlet.cashVariance() : "") + ",,,\r\n");
                    for (PropertyGroupAnalyticsService.Tender tender : outlet.tenders()) {
                        csv.write("TENDER," + cell(outlet.hotelId()) + ',' + cell(outlet.hotelName()) + ','
                                + cell(outlet.currencyCode()) + ',' + report.from() + ',' + report.to()
                                + ",,,,,,,,,,," + cell(tender.method()) + ",," + tender.amount() + ','
                                + tender.orderCount() + "\r\n");
                    }
                    for (PropertyGroupAnalyticsService.TopItem item : outlet.topItems()) {
                        csv.write("OUTLET_ITEM," + cell(outlet.hotelId()) + ',' + cell(outlet.hotelName()) + ','
                                + cell(outlet.currencyCode()) + ',' + report.from() + ',' + report.to()
                                + ",,,,,,,,,,," + cell(item.itemName()) + ',' + item.quantity() + ','
                                + item.salesExTax() + ",\r\n");
                    }
                }
                for (PropertyGroupAnalyticsService.ChainTopItem item : report.chainTopItems()) {
                    csv.write("CHAIN_ITEM,,," + cell(item.currencyCode()) + ',' + report.from() + ',' + report.to()
                            + ",,,,,,,,,,," + cell(item.itemName()) + ',' + item.quantity() + ','
                            + item.salesExTax() + ",," + item.outletCount() + "\r\n");
                }
            }
        };
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"chain-analytics-" + report.from() + "-to-" + report.to() + ".csv\"")
                .body(body);
    }

    private static String cell(String value) {
        if (value == null) return "\"\"";
        String safe = value;
        String trimmed = safe.stripLeading();
        if (!trimmed.isEmpty() && "=+-@".indexOf(trimmed.charAt(0)) >= 0) safe = "'" + safe;
        return "\"" + safe.replace("\"", "\"\"") + "\"";
    }

    public record CashCloseRequest(@NotBlank @Size(max = 64) String hotelId,
            @NotNull @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate businessDate,
            @NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal countedCash,
            @Size(max = 500) String note) { }
}
