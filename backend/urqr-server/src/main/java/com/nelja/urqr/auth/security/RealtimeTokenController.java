package com.nelja.urqr.auth.security;

import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.time.Instant;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Authenticated token renewal endpoint for tenant-scoped POS and kitchen subscriptions. */
@RestController
@RequestMapping("/api/v1/realtime")
@SecurityRequirement(name = "bearerAuth")
public class RealtimeTokenController {

    private final CurrentHotel currentHotel;
    private final CentrifugoTokenService tokens;

    public RealtimeTokenController(CurrentHotel currentHotel, CentrifugoTokenService tokens) {
        this.currentHotel = currentHotel;
        this.tokens = tokens;
    }

    @GetMapping("/token")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK')")
    public RealtimeTokenResponse renew(@AuthenticationPrincipal Jwt jwt) {
        String hotelId = currentHotel.hotelId(jwt);
        String userId = currentHotel.userId(jwt);
        String role = currentHotel.role(jwt);
        CentrifugoTokenService.TokenPair pair = tokens.issueCredentials(hotelId, userId, role);
        return new RealtimeTokenResponse(pair.connectionToken(), pair.subscriptionToken(), pair.channel(),
                pair.catalogSubscriptionToken(), pair.catalogChannel(), pair.kitchenSubscriptionToken(),
                pair.kitchenChannel(), pair.expiresAt());
    }

    public record RealtimeTokenResponse(String connectionToken, String subscriptionToken,
            String channel, String catalogSubscriptionToken, String catalogChannel,
            String kitchenSubscriptionToken, String kitchenChannel, Instant expiresAt) { }
}
