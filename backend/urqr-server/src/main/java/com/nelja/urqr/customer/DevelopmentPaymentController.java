package com.nelja.urqr.customer;

import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Local/demo sandbox endpoint for dummy UPI and Card self-pay checkout outcomes.
 * Never registered when Spring runs with the {@code prod} profile.
 */
@RestController
@Profile("!prod")
@RequestMapping("/api/v1/public")
public class DevelopmentPaymentController {

    private final CustomerPaymentService payments;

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

    public record DevOutcomeRequest(
            @NotBlank @Size(max = 32) String outcome,
            @Size(max = 240) String failureReason) { }
}
