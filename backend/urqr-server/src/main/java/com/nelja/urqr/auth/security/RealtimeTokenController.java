package com.nelja.urqr.auth.security;

import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.Operation;
import com.nelja.urqr.common.realtime.WaiterChairSubscriptionProvider;
import java.util.List;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Authenticated token renewal endpoint for tenant-scoped POS and kitchen subscriptions. */
@RestController
public class RealtimeTokenController {

    private final CurrentHotel currentHotel;
    private final CentrifugoTokenService tokens;
    private final PublicTableTokenService publicTableTokens;
    private final WaiterChairSubscriptionProvider chairs;

    @Autowired
    public RealtimeTokenController(CurrentHotel currentHotel, CentrifugoTokenService tokens,
            PublicTableTokenService publicTableTokens, WaiterChairSubscriptionProvider chairs) {
        this.currentHotel = currentHotel;
        this.tokens = tokens;
        this.publicTableTokens = publicTableTokens;
        this.chairs = chairs;
    }

    RealtimeTokenController(CurrentHotel currentHotel, CentrifugoTokenService tokens) {
        this(currentHotel, tokens, null, null);
    }

    RealtimeTokenController(CurrentHotel currentHotel, CentrifugoTokenService tokens,
            PublicTableTokenService publicTableTokens) {
        this(currentHotel, tokens, publicTableTokens, null);
    }

    @GetMapping("/api/v1/realtime/token")
    @SecurityRequirement(name = "bearerAuth")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER')")
    public RealtimeTokenResponse renew(@AuthenticationPrincipal Jwt jwt) {
        String hotelId = currentHotel.hotelId(jwt);
        String userId = currentHotel.userId(jwt);
        String role = currentHotel.role(jwt);
        List<String> assignedChairCodes = isWaiter(role) && chairs != null
                ? chairs.activeAssignedChairCodes(hotelId, userId)
                : List.of();
        CentrifugoTokenService.TokenPair pair = isWaiter(role)
                ? tokens.issueCredentials(hotelId, userId, role, assignedChairCodes)
                : tokens.issueCredentials(hotelId, userId, role);
        return new RealtimeTokenResponse(pair.connectionToken(), pair.subscriptionToken(), pair.channel(),
                pair.catalogSubscriptionToken(), pair.catalogChannel(), pair.kitchenSubscriptionToken(),
                pair.kitchenChannel(), pair.expiresAt(), pair.chairSubscriptions());
    }

    @PostMapping("/api/v1/public/realtime/token")
    @Transactional(readOnly = true)
    @Operation(summary = "Issue a read-only Centrifugo subscription for one customer order")
    public PublicRealtimeTokenResponse customerOrderToken(@Valid @RequestBody PublicTokenRequest request) {
        String hotelId = publicTableTokens.verifyOrderTrackingToken(request.orderId(), request.trackingToken());
        CentrifugoTokenService.GuestOrderToken guest = tokens.issueGuestOrderCredentials(hotelId, request.orderId());
        return new PublicRealtimeTokenResponse(guest.connectionToken(), guest.subscriptionToken(),
                guest.channel(), guest.expiresAt());
    }

    public record RealtimeTokenResponse(String connectionToken, String subscriptionToken,
            String channel, String catalogSubscriptionToken, String catalogChannel,
            String kitchenSubscriptionToken, String kitchenChannel, Instant expiresAt,
            List<CentrifugoTokenService.ChairSubscription> chairSubscriptions) {
        public RealtimeTokenResponse(String connectionToken, String subscriptionToken,
                String channel, String catalogSubscriptionToken, String catalogChannel,
                String kitchenSubscriptionToken, String kitchenChannel, Instant expiresAt) {
            this(connectionToken, subscriptionToken, channel, catalogSubscriptionToken, catalogChannel,
                    kitchenSubscriptionToken, kitchenChannel, expiresAt, List.of());
        }
    }

    public record PublicTokenRequest(@NotBlank @Size(max = 96) String orderId,
            @NotBlank @Size(max = 2048) String trackingToken) { }
    public record PublicRealtimeTokenResponse(String connectionToken, String subscriptionToken, String channel,
            Instant expiresAt) { }

    private static boolean isWaiter(String role) {
        return role != null && ("WAITER".equalsIgnoreCase(role) || "ROLE_WAITER".equalsIgnoreCase(role));
    }
}
