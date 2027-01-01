package com.nelja.urqr.billing.operations;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/cashier-shifts")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
public class CashierShiftController {
    private final CashierShiftService shifts;
    private final CurrentHotel tenant;

    public CashierShiftController(CashierShiftService shifts, CurrentHotel tenant) {
        this.shifts = shifts;
        this.tenant = tenant;
    }

    @Operation(summary = "Open a cashier drawer shift")
    @PostMapping
    public CashierShiftService.ShiftView open(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody OpenShiftRequest request) {
        return shifts.open(tenant.hotelId(jwt), tenant.userId(jwt), request.drawerCode(), request.openingFloat());
    }

    @Operation(summary = "Read the current cashier shift")
    @GetMapping("/current")
    public CashierShiftService.ShiftView current(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) String drawerCode) {
        return shifts.current(tenant.hotelId(jwt), tenant.userId(jwt), drawerCode);
    }

    @Operation(summary = "List cashier shifts for manager review")
    @GetMapping
    @PreAuthorize("hasRole('MANAGER')")
    public List<CashierShiftService.ShiftView> list(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) String state) {
        return shifts.listForManager(tenant.hotelId(jwt), state);
    }

    @Operation(summary = "Record cash paid in, paid out, or adjustment")
    @PostMapping("/{shiftId}/movements")
    public CashierShiftService.ShiftView movement(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String shiftId,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String key,
            @Valid @RequestBody CashMovementRequest request) {
        return shifts.addMovement(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), shiftId,
                request.type(), request.amount(), request.reason(), key);
    }

    @Operation(summary = "Record an audited cash refund against a captured cash payment")
    @PostMapping("/{shiftId}/refunds")
    public CashierShiftService.CashRefundView cashRefund(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String shiftId,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String key,
            @Valid @RequestBody CashRefundRequest request) {
        return shifts.recordCashRefund(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), shiftId,
                request.paymentId(), request.amount(), request.reason(), key);
    }

    @Operation(summary = "List refundable cash payments for an order on an operated shift")
    @GetMapping("/{shiftId}/orders/{orderId}/cash-refund-payments")
    public List<CashierShiftService.CashRefundPaymentView> cashRefundPayments(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String shiftId,
            @PathVariable String orderId) {
        return shifts.listCashRefundPayments(
                tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), shiftId, orderId);
    }

    @Operation(summary = "Close a shift and save its immutable Z report")
    @PostMapping("/{shiftId}/close")
    public Map<String, Object> close(@AuthenticationPrincipal Jwt jwt, @PathVariable String shiftId,
            @Valid @RequestBody CloseShiftRequest request) {
        return shifts.close(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), shiftId,
                request.countedCash(), request.reason());
    }

    @Operation(summary = "Read the saved Z report snapshot")
    @GetMapping("/{shiftId}/z-report")
    public Map<String, Object> report(@AuthenticationPrincipal Jwt jwt, @PathVariable String shiftId) {
        return shifts.report(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), shiftId);
    }

    @Operation(summary = "Return the immutable Z report in thermal-printer-friendly plain text")
    @GetMapping(value = "/{shiftId}/z-report/print", produces = "text/plain;charset=UTF-8")
    public String printableReport(@AuthenticationPrincipal Jwt jwt, @PathVariable String shiftId) {
        return printable(shifts.report(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), shiftId));
    }

    @Operation(summary = "Download the itemized Z report as CSV")
    @GetMapping(value = "/{shiftId}/z-report.csv", produces = "text/csv")
    public ResponseEntity<String> csvReport(@AuthenticationPrincipal Jwt jwt, @PathVariable String shiftId) {
        Map<String, Object> report = shifts.report(tenant.hotelId(jwt), tenant.userId(jwt), tenant.role(jwt), shiftId);
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"z-report.csv\"")
                .body(csv(report));
    }

    private static String printable(Map<String, Object> report) {
        StringBuilder output = new StringBuilder();
        output.append("URQR CASH DRAWER Z REPORT\n")
                .append("Shift: ").append(report.get("shiftId")).append('\n')
                .append("Drawer: ").append(report.get("drawerCode")).append('\n')
                .append("Business date: ").append(report.get("businessDate")).append('\n')
                .append("Closed at: ").append(report.get("closedAt")).append('\n')
                .append("----------------------------------------\n")
                .append("Opening float: ").append(money(report.get("openingFloat"))).append('\n')
                .append("Expected cash: ").append(money(report.get("expectedCash"))).append('\n')
                .append("Counted cash:  ").append(money(report.get("countedCash"))).append('\n')
                .append("Variance:      ").append(money(report.get("variance"))).append('\n');
        appendSection(output, "PAYMENTS", report.get("paymentSummary"), row ->
                row.get("method") + " count=" + row.get("count") + " gross=" + money(row.get("grossAmount"))
                        + " refunded=" + money(row.get("refundedAmount")));
        appendSection(output, "TAX", report.get("taxSummary"), row ->
                "CGST=" + money(row.get("cgst")) + " SGST=" + money(row.get("sgst"))
                        + " VAT=" + money(row.get("vat")));
        appendSection(output, "REFUNDS", report.get("refundSummary"), row ->
                row.get("state") + " count=" + row.get("count") + " amount=" + money(row.get("amount")));
        appendSection(output, "ITEMIZED PAID AMOUNTS", report.get("itemizedPayments"), row ->
                row.get("name") + " paid=" + money(row.get("paidAmount")) + " CGST=" + money(row.get("cgst"))
                        + " SGST=" + money(row.get("sgst")) + " VAT=" + money(row.get("vat")));
        appendSection(output, "CASH MOVEMENTS", report.get("cashMovements"), row ->
                row.get("type") + " " + money(row.get("amount")) + " " + row.get("reason"));
        output.append("----------------------------------------\nEND OF Z REPORT\n\n");
        return output.toString();
    }

    private static String csv(Map<String, Object> report) {
        StringBuilder output = new StringBuilder(
                "section,key,value,amount,detail,timestamp\r\n");
        csvRow(output, "shift", "shiftId", report.get("shiftId"), "", "", "");
        csvRow(output, "shift", "drawerCode", report.get("drawerCode"), "", "", "");
        csvRow(output, "shift", "businessDate", report.get("businessDate"), "", "", "");
        csvRow(output, "shift", "expectedCash", "", report.get("expectedCash"), "", "");
        csvRow(output, "shift", "countedCash", "", report.get("countedCash"), "", "");
        csvRow(output, "shift", "variance", "", report.get("variance"), "", "");
        for (Map<?, ?> row : rows(report.get("paymentSummary"))) {
            csvRow(output, "payment", row.get("method"), row.get("count"), row.get("grossAmount"),
                    "refunded=" + money(row.get("refundedAmount")), "");
        }
        for (Map<?, ?> row : rows(report.get("taxSummary"))) {
            csvRow(output, "tax", "CGST", "", row.get("cgst"), "", "");
            csvRow(output, "tax", "SGST", "", row.get("sgst"), "", "");
            csvRow(output, "tax", "VAT", "", row.get("vat"), "", "");
        }
        for (Map<?, ?> row : rows(report.get("refundSummary"))) {
            csvRow(output, "refund", row.get("state"), row.get("count"), row.get("amount"), "", "");
        }
        for (Map<?, ?> row : rows(report.get("itemizedPayments"))) {
            csvRow(output, "item", row.get("itemId"), row.get("name"), row.get("paidAmount"),
                    "CGST=" + money(row.get("cgst")) + "; SGST=" + money(row.get("sgst"))
                            + "; VAT=" + money(row.get("vat")), "");
        }
        for (Map<?, ?> row : rows(report.get("cashMovements"))) {
            csvRow(output, "cashMovement", row.get("type"), "", row.get("amount"), row.get("reason"),
                    row.get("createdAt"));
        }
        return output.toString();
    }

    private static void appendSection(StringBuilder output, String title, Object value,
            java.util.function.Function<Map<?, ?>, String> render) {
        output.append('\n').append(title).append('\n');
        List<Map<?, ?>> sectionRows = rows(value);
        if (sectionRows.isEmpty()) {
            output.append("(none)\n");
            return;
        }
        sectionRows.forEach(row -> output.append(render.apply(row)).append('\n'));
    }

    private static List<Map<?, ?>> rows(Object value) {
        if (value instanceof Map<?, ?> map) return List.of(map);
        if (!(value instanceof List<?> list)) return List.of();
        List<Map<?, ?>> result = new java.util.ArrayList<>();
        for (Object row : list) {
            if (row instanceof Map<?, ?> map) result.add(map);
        }
        return List.copyOf(result);
    }

    private static String money(Object value) {
        return value instanceof BigDecimal amount ? amount.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString()
                : value == null ? "0.00" : value.toString();
    }

    private static void csvRow(StringBuilder output, Object... values) {
        for (int i = 0; i < values.length; i++) {
            if (i > 0) output.append(',');
            String value = values[i] == null ? "" : values[i].toString();
            output.append('"').append(value.replace("\"", "\"\"")).append('"');
        }
        output.append("\r\n");
    }

    public record OpenShiftRequest(@NotBlank @Size(max = 48) String drawerCode,
            @NotNull @DecimalMin("0.00") BigDecimal openingFloat) { }
    public record CashMovementRequest(@NotBlank String type, @NotNull BigDecimal amount,
            @NotBlank @Size(max = 500) String reason) { }
    public record CashRefundRequest(@NotBlank @Size(max = 96) String paymentId,
            @NotNull @DecimalMin("0.01") BigDecimal amount, @NotBlank @Size(max = 500) String reason) { }
    public record CloseShiftRequest(@NotNull @DecimalMin("0.00") BigDecimal countedCash,
            @Size(max = 500) String reason) { }
}
