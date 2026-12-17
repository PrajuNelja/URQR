package com.nelja.urqr.auth.message;

import static com.nelja.urqr.auth.message.PlatformMessageDtos.*;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/platform/messages")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PlatformMessageController {

    private final PlatformMessageService messages;
    private final CurrentHotel currentHotel;

    public PlatformMessageController(PlatformMessageService messages, CurrentHotel currentHotel) {
        this.messages = messages;
        this.currentHotel = currentHotel;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Send an in-app message to every hotel or selected hotels")
    public SentMessage send(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SendRequest request) {
        return messages.send(request, currentHotel.username(jwt));
    }

    @GetMapping
    @Operation(summary = "List platform messages and recipient read counts")
    public MessagePage<AdminMessage> list(@RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return messages.listSent(page, size);
    }

    @GetMapping("/hotels/{hotelId}")
    @Operation(summary = "List the selected hotel's current messages and subscription deadline")
    public List<AdminHotelMessage> currentHotelMessages(@PathVariable String hotelId) {
        return messages.currentHotelMessages(hotelId);
    }
}
