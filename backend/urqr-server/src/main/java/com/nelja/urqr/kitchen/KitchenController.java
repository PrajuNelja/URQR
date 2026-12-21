package com.nelja.urqr.kitchen;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/kitchen/orders")
@SecurityRequirement(name = "bearerAuth")
public class KitchenController {

    private final KitchenService kitchen;
    private final CurrentHotel currentHotel;

    public KitchenController(KitchenService kitchen, CurrentHotel currentHotel) {
        this.kitchen = kitchen;
        this.currentHotel = currentHotel;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','COOK','WAITER')")
    public List<KitchenOrderTicketDto> list(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(value = "station", required = false) String station,
            @RequestParam(value = "page", required = false) Integer page,
            @RequestParam(value = "size", required = false) Integer size,
            @RequestParam(value = "includeServed", required = false) Boolean includeServed) {
        boolean servedIncluded = includeServed != null && includeServed;
        String role = currentHotel.role(jwt);
        if ("WAITER".equalsIgnoreCase(role) || "ROLE_WAITER".equalsIgnoreCase(role)) {
            return kitchen.listForWaiter(currentHotel.hotelId(jwt), currentHotel.userId(jwt), station, page, size,
                    servedIncluded);
        }
        if ("COOK".equalsIgnoreCase(role) || "ROLE_COOK".equalsIgnoreCase(role)) {
            return kitchen.listForCook(currentHotel.hotelId(jwt), currentHotel.userId(jwt), station, page, size,
                    servedIncluded, currentHotel.kitchenStation(jwt));
        }
        if (page == null && size == null) {
            return kitchen.list(currentHotel.hotelId(jwt), station, servedIncluded);
        }
        return kitchen.list(currentHotel.hotelId(jwt), station,
                page == null ? 0 : page,
                size == null ? 200 : size, servedIncluded);
    }

    @PatchMapping("/{ticketId}/status")
    @PreAuthorize("hasAnyRole('COOK','WAITER')")
    public KitchenOrderTicketDto updateStatus(@AuthenticationPrincipal Jwt jwt, @PathVariable String ticketId,
            @Valid @RequestBody UpdateKitchenStatusRequest request) {
        return kitchen.updateStatus(currentHotel.hotelId(jwt), currentHotel.userId(jwt), ticketId,
                request.kitchenStatus(), currentHotel.role(jwt));
    }

    /** Advances one order line without changing the other items on its kitchen ticket. */
    @Operation(summary = "Advance one kitchen item",
            description = "COOK advances QUEUED to PREPARING to READY. WAITER advances READY to SERVED.")
    @PatchMapping("/{ticketId}/items/{itemId}/status")
    @PreAuthorize("hasAnyRole('COOK','WAITER')")
    public KitchenOrderTicketDto updateItemStatus(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String ticketId, @PathVariable String itemId,
            @Valid @RequestBody UpdateKitchenStatusRequest request) {
        return kitchen.updateItemStatus(currentHotel.hotelId(jwt), currentHotel.userId(jwt),
                ticketId, itemId, request.kitchenStatus(), currentHotel.role(jwt));
    }
}
