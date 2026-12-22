package com.nelja.urqr.auth.hotel;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.hotel.dto.HotelResponse;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettings;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSettingsPatch;
<<<<<<< HEAD
=======
import com.nelja.urqr.common.realtime.HotelCatalogInvalidatedEvent;
>>>>>>> origin/feature/backend-foundation
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalTime;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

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

    @Test
    void managerSettingsAreStoredInHotelReceiptDetails() {
        HotelRepository repo = mock(HotelRepository.class);
        Hotel hotel = Hotel.create("HTLGRA0002", "Grand Horizon Two", "INR", "Asia/Kolkata",
                LocalTime.of(4, 0), Map.of());
        when(repo.findByIdAndStatus("HTLGRA0002", "ACTIVE")).thenReturn(Optional.of(hotel));

        HotelService service = new HotelService(repo);
        HotelSettings updated = service.updateSettings("HTLGRA0002", new HotelSettingsPatch(
                new BigDecimal("2.50"), new BigDecimal("2.50"), BigDecimal.ZERO,
                "Grand Horizon", "Visit again", true, false));

        assertEquals(new BigDecimal("2.50"), updated.cgstRate());
        assertEquals("Grand Horizon", updated.receiptHeader());
        assertTrue(updated.selfCheckoutEnabled());
        assertEquals(false, updated.payAtCounterEnabled());
        assertEquals(updated, service.getSettings("HTLGRA0002"));
    }

    @Test
    void updateSettingsRejectsSimultaneousGstAndVat() {
        HotelRepository repo = mock(HotelRepository.class);
        Hotel hotel = Hotel.create("HTLGRA0003", "Grand Horizon Three", "INR", "Asia/Kolkata",
                LocalTime.of(4, 0), Map.of());
        when(repo.findByIdAndStatus("HTLGRA0003", "ACTIVE")).thenReturn(Optional.of(hotel));

        HotelService service = new HotelService(repo);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.updateSettings("HTLGRA0003", new HotelSettingsPatch(
                        new BigDecimal("2.50"), new BigDecimal("2.50"), new BigDecimal("5.00"),
                        null, null, null, null, false)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void updateSettingsAppliesTaxRatesToAllMenuItemsAndEvictsCachesWhenRequested() {
        HotelRepository repo = mock(HotelRepository.class);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        Hotel hotel = Hotel.create("HTLGRA0004", "Grand Horizon Four", "INR", "Asia/Kolkata",
                LocalTime.of(4, 0), Map.of());
        when(repo.findByIdAndStatus("HTLGRA0004", "ACTIVE")).thenReturn(Optional.of(hotel));

        HotelService service = new HotelService(repo, "", jdbc, events);
        HotelSettings updated = service.updateSettings("HTLGRA0004", new HotelSettingsPatch(
                new BigDecimal("9.00"), new BigDecimal("9.00"), BigDecimal.ZERO,
                null, null, null, null, true));

        assertEquals(new BigDecimal("9.00"), updated.cgstRate());
        assertEquals(new BigDecimal("9.00"), updated.sgstRate());
        verify(jdbc).update(anyString(), eq(new BigDecimal("9.00")), eq(new BigDecimal("9.00")),
                eq(BigDecimal.ZERO), eq("HTLGRA0004"));
        verify(events).publishEvent(new HotelCatalogInvalidatedEvent("HTLGRA0004"));
    }
}
