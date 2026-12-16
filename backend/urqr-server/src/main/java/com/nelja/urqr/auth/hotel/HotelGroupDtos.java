package com.nelja.urqr.auth.hotel;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class HotelGroupDtos {

    private HotelGroupDtos() { }

    public record CreateRequest(@NotBlank @Size(max = 120) String name) { }

    public record StatusRequest(
            @NotBlank @Pattern(regexp = "ACTIVE|SUSPENDED") String status) { }

    public record GroupResponse(String id, String name, String status, long hotelCount) { }

    public record GroupHotelResponse(String hotelId, String name, String status,
            String currencyCode, String timezone) { }

    public record HotelLinkResponse(String groupId, String hotelId, String status) { }
}
