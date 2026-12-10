package com.nelja.urqr.analytics;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.math.BigDecimal;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/reports")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasRole('MANAGER')")
public class DailySalesController {

    private final DailySalesService service;
    private final CurrentHotel tenant;

    public DailySalesController(DailySalesService service, CurrentHotel tenant) {
        this.service = service;
        this.tenant = tenant;
    }

    @GetMapping("/daily-sales")
    public DailySalesService.Report report(@AuthenticationPrincipal Jwt jwt,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.report(tenant.hotelId(jwt), date);
    }

    @GetMapping(value = "/daily-sales/export", produces = "text/csv")
    @Operation(summary = "Export a daily sales report as a tax-ready CSV")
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

    private static String amount(BigDecimal value) {
        return (value == null ? BigDecimal.ZERO : value).toPlainString();
    }
}
