package com.nelja.urqr.auth.security;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class CustomerRealtimeTokenControllerTest {

    private static final String HOTEL = "NELA123";
    private static final String ORDER = "NELA202612080001";
    private static final String TRACKING_TOKEN = "signed-tracking-token";

    private PublicTableTokenService publicTokens;
    private CentrifugoTokenService centrifugoTokens;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        publicTokens = mock(PublicTableTokenService.class);
        centrifugoTokens = mock(CentrifugoTokenService.class);
        mvc = MockMvcBuilders.standaloneSetup(new RealtimeTokenController(
                mock(CurrentHotel.class), centrifugoTokens, publicTokens)).build();
    }

    @Test
    void publicRealtimeTokenRequiresStoredTrackingTokenAndGrantsOnlyOrderChannel() throws Exception {
        String channel = "hotel:" + HOTEL + ":order:" + ORDER;
        when(publicTokens.verifyOrderTrackingToken(ORDER, TRACKING_TOKEN)).thenReturn(HOTEL);
        when(centrifugoTokens.issueGuestOrderCredentials(HOTEL, ORDER)).thenReturn(
                new CentrifugoTokenService.GuestOrderToken("guest-connection-jwt", "guest-subscription-jwt",
                        channel, Instant.parse("2026-12-08T10:05:00Z")));

        mvc.perform(post("/api/v1/public/realtime/token")
                        .contentType("application/json")
                        .content("""
                                {"orderId":"NELA202612080001","trackingToken":"signed-tracking-token"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.connectionToken").value("guest-connection-jwt"))
                .andExpect(jsonPath("$.subscriptionToken").value("guest-subscription-jwt"))
                .andExpect(jsonPath("$.channel").value(channel))
                .andExpect(jsonPath("$.expiresAt").value("2026-12-08T10:05:00Z"));

        verify(publicTokens).verifyOrderTrackingToken(ORDER, TRACKING_TOKEN);
        verify(centrifugoTokens).issueGuestOrderCredentials(HOTEL, ORDER);
    }
}
