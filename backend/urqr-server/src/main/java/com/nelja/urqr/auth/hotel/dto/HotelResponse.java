package com.nelja.urqr.auth.hotel.dto;

import com.nelja.urqr.auth.hotel.Hotel;
import java.time.Instant;
import java.time.LocalTime;

public record HotelResponse(String id, String name, String currencyCode, String timezone,
        LocalTime dayCutoff, java.util.Map<String,Object> receiptDetails, String status, Instant createdAt,
        String upiId, HotelBranding branding) {
    public static HotelResponse from(Hotel hotel) {
        return from(hotel, null);
    }

    public static HotelResponse from(Hotel hotel, String defaultUpiId) {
        String configuredUpiId = null;
        if (hotel.getReceiptDetails() != null) {
            Object raw = hotel.getReceiptDetails().get("upiId");
            if (raw instanceof String s && !s.isBlank()) {
                configuredUpiId = s.trim();
            }
        }
        String effectiveUpiId = configuredUpiId != null ? configuredUpiId
                : (defaultUpiId != null && !defaultUpiId.isBlank() ? defaultUpiId.trim() : null);
        return new HotelResponse(hotel.getId(), hotel.getName(), hotel.getCurrencyCode(),
                hotel.getTimezone(), hotel.getDayCutoff(), hotel.getReceiptDetails(), hotel.getStatus(),
                hotel.getCreatedAt(), effectiveUpiId, HotelBranding.from(hotel));
    }
}
