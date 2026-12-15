package com.nelja.urqr.customer;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Staff-only confirmation of cash received for a guest's selected table orders. */
@RestController
@RequestMapping("/api/v1/orders/group-payment-intents")
@SecurityRequirement(name = "bearerAuth")
public class GroupedPaymentStaffController {

    private final CustomerPaymentService payments;
    private final CurrentHotel currentHotel;

    public GroupedPaymentStaffController(CustomerPaymentService payments, CurrentHotel currentHotel) {
        this.payments = payments;
        this.currentHotel = currentHotel;
    }

    @PostMapping("/{intentId}/cash-confirmation")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
    @Operation(summary = "Confirm that cash for a grouped customer payment was received",
            description = "Records the stored amount against every selected order in one database transaction. "
                    + "The amount is not accepted from the caller.")
    public CustomerGroupedPaymentService.GroupPaymentResponse confirmCash(
            @AuthenticationPrincipal Jwt jwt, @PathVariable String intentId) {
        return payments.confirmGroupedCash(currentHotel.hotelId(jwt), currentHotel.userId(jwt),
                currentHotel.role(jwt), intentId);
    }
}
