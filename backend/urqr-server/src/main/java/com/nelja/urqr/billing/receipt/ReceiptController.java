package com.nelja.urqr.billing.receipt;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.billing.order.OrderStatus;
import com.nelja.urqr.billing.order.PosOrderService;
import com.nelja.urqr.billing.order.RefundStatus;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.Map;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasAnyRole('MANAGER','CASHIER')")
public class ReceiptController {
    private final PosOrderService service;
    private final CurrentHotel tenant;

    public ReceiptController(PosOrderService service, CurrentHotel tenant) {
        this.service = service;
        this.tenant = tenant;
    }

    @GetMapping("/orders/{orderId}/receipt")
    public ReceiptView forOrder(@AuthenticationPrincipal Jwt jwt, @PathVariable String orderId) {
        String hotelId = tenant.hotelId(jwt);
        return view(service.receiptForOrder(hotelId, orderId), service.get(hotelId, orderId));
    }

    @GetMapping("/receipts/{receiptNumber}")
    public ReceiptView byNumber(@AuthenticationPrincipal Jwt jwt, @PathVariable String receiptNumber) {
        String hotelId = tenant.hotelId(jwt);
        var receipt = service.receiptByNumber(hotelId, receiptNumber);
        return view(receipt, service.get(hotelId, receipt.getOrderId()));
    }

    private ReceiptView view(Receipt receipt, PosOrderService.OrderView order) {
        Object method = receipt.getSnapshot().get("paymentMethod");
        Object drawer = receipt.getSnapshot().get("openCashDrawer");
        String settledBy = service.resolveSettledByForOrder(receipt.getHotelId(), receipt.getOrderId());
        if (settledBy == null) {
            Object rawSettled = receipt.getSnapshot().get("settledBy");
            if (rawSettled instanceof String s && !s.isBlank()) {
                settledBy = s.trim();
            }
        }
        return new ReceiptView(receipt.getId(), receipt.getReceiptNumber(), receipt.getOrderId(),
                receipt.getSnapshot(), receipt.getCreatedAt(), method instanceof String value ? value : null,
                Boolean.TRUE.equals(drawer), order.status(), order.refundStatus(), order.refundedAmount(),
                settledBy);
    }

    public record ReceiptView(String id, String receiptNumber, String orderId, Map<String, Object> snapshot,
            Instant createdAt, String paymentMethod, boolean openCashDrawer, OrderStatus orderStatus,
            RefundStatus refundStatus, BigDecimal refundedAmount, String settledBy) { }
}
