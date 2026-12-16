package com.nelja.urqr.auth.message;

import static com.nelja.urqr.auth.message.PlatformMessageDtos.*;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/hotel/messages")
@PreAuthorize("hasRole('MANAGER')")
@SecurityRequirement(name = "bearerAuth")
public class HotelMessageController {

    private final PlatformMessageService messages;
    private final CurrentHotel currentHotel;

    public HotelMessageController(PlatformMessageService messages, CurrentHotel currentHotel) {
        this.messages = messages;
        this.currentHotel = currentHotel;
    }

    @GetMapping
    @Operation(summary = "Get the authenticated hotel's unexpired platform messages")
    public InboxPage inbox(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "false") boolean unreadOnly,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return messages.inbox(currentHotel.hotelId(jwt), unreadOnly, page, size);
    }

    @PatchMapping("/{messageId}/read")
    @Operation(summary = "Mark one platform message as read for this hotel")
    public ReadReceipt markRead(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID messageId) {
        return messages.markRead(currentHotel.hotelId(jwt), messageId);
    }
}
