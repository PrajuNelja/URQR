package com.nelja.urqr.auth.hotel.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/** Platform-only request to create a hotel and attach it to a new or existing owner group. */
public record PlatformHotelOnboardingRequest(
        @NotBlank @Size(max = 160) String name,
        @NotBlank @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9_-]{2,63}") String code,
        @NotBlank @Size(max = 64) String timezone,
        @NotBlank @Pattern(regexp = "[A-Za-z]{3}") String currency,
        @NotNull @Valid Owner owner,
        @NotNull @Valid InitialSettings initialSettings) {

    public record Owner(
            @NotBlank @Size(max = 12) String mode,
            @Size(max = 120) String groupName,
            @Size(max = 80) String username,
            @Size(max = 72) String password,
            @Size(max = 120) String fullName,
            @Email @Size(max = 254) String email,
            @Size(max = 64) String propertyAdminId) { }

    public record InitialSettings(
            @NotNull @DecimalMin("0.00") @DecimalMax("28.00") @Digits(integer = 2, fraction = 2) BigDecimal cgstRate,
            @NotNull @DecimalMin("0.00") @DecimalMax("28.00") @Digits(integer = 2, fraction = 2) BigDecimal sgstRate,
            @NotNull @DecimalMin("0.00") @DecimalMax("28.00") @Digits(integer = 2, fraction = 2) BigDecimal vatRate) { }
}
