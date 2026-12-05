package com.nelja.urqr.auth.hotel;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.hotel.dto.HotelResponse;
import java.time.Instant;
import java.time.LocalTime;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class HotelServiceTest {

    @Test
    void getCurrentHotelFallsBackToConfiguredDefaultUpiId() {
        HotelRepository repo = mock(HotelRepository.class);
        Hotel hotel = mock(Hotel.class);
        when(hotel.getId()).thenReturn("HTLGRA0001");
        when(hotel.getName()).thenReturn("Grand Horizon");
        when(hotel.getCurrencyCode()).thenReturn("INR");
        when(hotel.getTimezone()).thenReturn("Asia/Kolkata");
        when(hotel.getDayCutoff()).thenReturn(LocalTime.of(4, 0));
        when(hotel.getReceiptDetails()).thenReturn(Map.of());
        when(hotel.getStatus()).thenReturn("ACTIVE");
        when(hotel.getCreatedAt()).thenReturn(Instant.now());
        when(repo.findByIdAndStatus("HTLGRA0001", "ACTIVE")).thenReturn(Optional.of(hotel));

        HotelService service = new HotelService(repo, "grandhorizon@okicici");
        HotelResponse response = service.getCurrentHotel("HTLGRA0001");

        assertEquals("grandhorizon@okicici", response.upiId());
    }

    @Test
    void getCurrentHotelPrefersHotelReceiptDetailsUpiIdWhenPresent() {
        HotelRepository repo = mock(HotelRepository.class);
        Hotel hotel = mock(Hotel.class);
        when(hotel.getId()).thenReturn("HTLGRA0001");
        when(hotel.getName()).thenReturn("Grand Horizon");
        when(hotel.getCurrencyCode()).thenReturn("INR");
        when(hotel.getTimezone()).thenReturn("Asia/Kolkata");
        when(hotel.getDayCutoff()).thenReturn(LocalTime.of(4, 0));
        when(hotel.getReceiptDetails()).thenReturn(Map.of("upiId", "custom@upi"));
        when(hotel.getStatus()).thenReturn("ACTIVE");
        when(hotel.getCreatedAt()).thenReturn(Instant.now());
        when(repo.findByIdAndStatus("HTLGRA0001", "ACTIVE")).thenReturn(Optional.of(hotel));

        HotelService service = new HotelService(repo, "grandhorizon@okicici");
        HotelResponse response = service.getCurrentHotel("HTLGRA0001");

        assertEquals("custom@upi", response.upiId());
    }
}
