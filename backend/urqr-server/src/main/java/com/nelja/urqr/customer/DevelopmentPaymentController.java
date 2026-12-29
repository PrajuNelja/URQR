package com.nelja.urqr.customer;

import io.swagger.v3.oas.annotations.Operation;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Local/demo sandbox endpoint for dummy UPI and Card self-pay checkout outcomes.
 * Never registered when Spring runs with the {@code prod} profile.
 */
@RestController
@Profile("!prod")
@RequestMapping("/api/v1/public")
public class DevelopmentPaymentController {

    private final CustomerPaymentService payments;
    @Autowired(required = false)
    private ChairSplitBillService splitBills;

    public DevelopmentPaymentController(CustomerPaymentService payments) {
        this.payments = payments;
    }

    @PostMapping("/orders/{orderId}/payment-intents/{intentId}/dev-outcome")
    @Operation(summary = "Simulate or apply a sandbox UPI/Card payment outcome for local testing")
    public CustomerPaymentService.DevOutcomeResult applyOutcome(
            @PathVariable String orderId,
            @PathVariable String intentId,
            @RequestParam("token") String trackingToken,
            @Valid @RequestBody DevOutcomeRequest request) {
        return payments.applyDevOutcome(orderId, trackingToken, intentId, request.outcome(), request.failureReason());
    }

    @PostMapping("/c/{chairCode}/split-bill/shares/{intentId}/dev-outcome")
    @Operation(summary = "Simulate a sandbox split-share payment outcome using chair session or pay-only token")
    public CustomerPaymentService.DevOutcomeResult applySplitOutcome(
            @PathVariable String chairCode,
            @PathVariable String intentId,
            @RequestParam(name = "t", required = false) String secret,
            @RequestParam(name = "st", required = false) String splitJoinToken,
            @RequestHeader(name = "X-Chair-Session", required = false) String chairSessionHeader,
            @Valid @RequestBody DevOutcomeRequest request,
            HttpServletRequest httpRequest) {
        if (splitBills == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Split bill service unavailable");
        }
        String sessionToken = chairSessionHeader;
        if ((sessionToken == null || sessionToken.isBlank()) && httpRequest != null && httpRequest.getCookies() != null) {
            String expectedCookie = "urqr_chair_" + chairCode.trim().toUpperCase(java.util.Locale.ROOT);
            for (Cookie cookie : httpRequest.getCookies()) {
                if (expectedCookie.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isBlank()) {
                    sessionToken = cookie.getValue();
                    break;
                }
            }
        }
        ChairSplitBillService.SplitBillStateResponse state = splitBills.getChairSplitState(
                chairCode, secret, sessionToken, splitJoinToken);
        if (state.orders().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No active chair orders for split outcome");
        }
        String hotelId = splitBills.resolveHotelIdForChair(chairCode, secret);
        String targetOrderId = splitBills.resolveOrderIdForShare(
                hotelId, intentId, state.orders().getFirst().orderId());
        return payments.applyDevOutcomeAuthorized(
                hotelId, targetOrderId, intentId, request.outcome(), request.failureReason());
    }

    public record DevOutcomeRequest(
            @NotBlank @Size(max = 32) String outcome,
            @Size(max = 240) String failureReason) { }
}
