package com.nelja.urqr.auth.hotel.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.UUID;

/** Hotel code and initial Manager credentials supplied by the platform operator. */
public record CreateHotelRequest(
        @NotBlank @Size(max = 160) @JsonAlias("hotelName") String name,
        @NotBlank @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9_-]{2,63}",
                message = "Code must contain 3 to 64 letters, digits, underscores, or hyphens")
        @Schema(description = "Unique hotel code and primary hotel ID") String code,
        @NotBlank String timezone,
        @NotBlank @Pattern(regexp = "[A-Za-z]{3}") String currency,
        @NotBlank @jakarta.validation.constraints.Email @Size(max = 254)
        @Schema(description = "Email address used as the globally unique Manager login username") String managerUsername,
        @NotBlank @Size(min = 8, max = 72) String managerPassword) {

    public CreateHotelRequest {
        // Keep accepting legacy provisioning clients that predate an explicit hotel code.
        if (code == null) code = UUID.randomUUID().toString();
    }
}
