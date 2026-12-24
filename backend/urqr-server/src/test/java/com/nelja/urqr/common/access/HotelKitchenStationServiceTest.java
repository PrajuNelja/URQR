package com.nelja.urqr.common.access;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.web.server.ResponseStatusException;

class HotelKitchenStationServiceTest {

    private JdbcTemplate jdbc;
    private HotelKitchenStationService service;

    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        service = new HotelKitchenStationService(jdbc);
    }

    @Test
    @SuppressWarnings("unchecked")
    void listStationsFallsBackToDefaultsWhenUnconfigured() {
        when(jdbc.query(anyString(), any(RowMapper.class), eq("HTL1"))).thenReturn(List.of());
        when(jdbc.queryForObject(contains("count(*)"), eq(Integer.class), eq("HTL1"))).thenReturn(0);

        List<HotelKitchenStationService.StationDto> stations = service.listStations("HTL1", false);

        assertEquals(4, stations.size());
        assertEquals("HOT_KITCHEN", stations.get(0).code());
    }

    @Test
    void createStationNormalizesCodeAndRejectsAll() {
        when(jdbc.queryForObject(contains("count(*)"), eq(Integer.class), eq("HTL1"))).thenReturn(4);
        when(jdbc.queryForObject(contains("max(sort_order)"), eq(Integer.class), eq("HTL1"))).thenReturn(40);

        HotelKitchenStationService.StationDto created =
                service.createStation("HTL1", "tandoor-oven", "Tandoor Oven");

        assertEquals("TANDOOR_OVEN", created.code());
        assertEquals("Tandoor Oven", created.label());
        assertEquals(50, created.sortOrder());

        ResponseStatusException allRejected = assertThrows(ResponseStatusException.class,
                () -> service.createStation("HTL1", "all", "All"));
        assertEquals(HttpStatus.BAD_REQUEST, allRejected.getStatusCode());
    }

    @Test
    void createStationReturnsConflictOnDuplicateCode() {
        when(jdbc.queryForObject(contains("count(*)"), eq(Integer.class), eq("HTL1"))).thenReturn(4);
        when(jdbc.queryForObject(contains("max(sort_order)"), eq(Integer.class), eq("HTL1"))).thenReturn(40);
        when(jdbc.update(contains("INSERT INTO hotel_kitchen_station"), eq("HTL1"), eq("TANDOOR"),
                eq("Tandoor"), eq(50))).thenThrow(new DuplicateKeyException("duplicate"));

        ResponseStatusException conflict = assertThrows(ResponseStatusException.class,
                () -> service.createStation("HTL1", "TANDOOR", "Tandoor"));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatusCode());
    }

    @Test
    @SuppressWarnings("unchecked")
    void disablingStationReassignsItemsAndStaffToAll() {
        when(jdbc.queryForObject(contains("count(*)"), eq(Integer.class), eq("HTL1"))).thenReturn(5);
        when(jdbc.query(contains("WHERE hotel_id = ? AND code = ?"), any(RowMapper.class),
                eq("HTL1"), eq("TANDOOR")))
                .thenReturn(List.of(new HotelKitchenStationService.StationDto("TANDOOR", "Tandoor", true, 50)));

        HotelKitchenStationService.StationDto updated =
                service.updateStation("HTL1", "TANDOOR", null, false);

        assertEquals(false, updated.active());
        verify(jdbc).update(contains("UPDATE menu_item"), eq("HTL1"), eq("TANDOOR"));
        verify(jdbc).update(contains("UPDATE staff_user"), eq("HTL1"), eq("TANDOOR"));
    }

    @Test
    void requireValidStationValidatesActiveAndInactiveFlags() {
        assertEquals("ALL", service.requireValidStation("HTL1", null, false));
        assertEquals("ALL", service.requireValidStation("HTL1", "all", false));

        when(jdbc.queryForObject(eq("SELECT count(*) FROM hotel_kitchen_station WHERE hotel_id = ?"),
                eq(Integer.class), eq("HTL1"))).thenReturn(5);
        when(jdbc.queryForObject(
                eq("SELECT count(*) FROM hotel_kitchen_station WHERE hotel_id = ? AND code = ? AND active = TRUE"),
                eq(Integer.class), eq("HTL1"), eq("TANDOOR"))).thenReturn(0);

        ResponseStatusException bad = assertThrows(ResponseStatusException.class,
                () -> service.requireValidStation("HTL1", "TANDOOR", false));
        assertEquals(HttpStatus.BAD_REQUEST, bad.getStatusCode());
    }
}
