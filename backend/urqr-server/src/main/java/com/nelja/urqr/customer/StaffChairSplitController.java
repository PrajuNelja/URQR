package com.nelja.urqr.customer;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Staff-authenticated endpoint allowing waiters, cashiers, and managers to inspect live chair split status. */
@RestController
@RequestMapping("/api/v1/chairs")
@Tag(name = "Chair Split Staff", description = "Live chair split session inspection for POS staff")
@SecurityRequirement(name = "bearerAuth")
public class StaffChairSplitController {

    private final CurrentHotel currentHotel;
    private final ChairSplitBillService splitBills;

    public StaffChairSplitController(CurrentHotel currentHotel, ChairSplitBillService splitBills) {
        this.currentHotel = currentHotel;
        this.splitBills = splitBills;
    }

    @GetMapping("/{chairCode}/split-session")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")
    @Operation(summary = "Inspect chair split shares, pending online reservations, and remaining due")
    public ChairSplitBillService.SplitBillStateResponse chairSplitSession(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String chairCode,
            @RequestParam(required = false) String orderId) {
        return splitBills.getStaffChairSplitState(currentHotel.hotelId(jwt), chairCode, orderId);
    }
}
