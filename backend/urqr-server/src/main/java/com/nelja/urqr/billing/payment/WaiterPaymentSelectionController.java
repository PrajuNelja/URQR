package com.nelja.urqr.billing.payment;

import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.customer.WaiterPaymentSelectionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Staff endpoint to broadcast the active chair payment mode (Cash / UPI QR / Card) live to the guest screen. */
@RestController
@RequestMapping("/api/v1/orders/waiter-payment-selection")
@SecurityRequirement(name = "bearerAuth")
public class WaiterPaymentSelectionController {

    private final WaiterPaymentSelectionService selectionService;
    private final CurrentHotel currentHotel;

    public WaiterPaymentSelectionController(
            WaiterPaymentSelectionService selectionService,
            CurrentHotel currentHotel) {
        this.selectionService = selectionService;
        this.currentHotel = currentHotel;
    }

    @PutMapping
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
    @Operation(summary = "Sync waiter-selected payment method (CASH / UPI / CARD) or clear it to customer QR screen")
    public WaiterPaymentSelectionService.SelectionResponse select(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody SelectionRequest request) {
        return selectionService.select(
                currentHotel.hotelId(jwt),
                currentHotel.userId(jwt),
                request.orderIds(),
                request.method());
    }

    public record SelectionRequest(
            @NotEmpty @Size(max = 20) List<@NotBlank @Size(max = 96) String> orderIds,
            @Pattern(regexp = "^(CASH|UPI|CARD|NONE)$") String method) { }
}
