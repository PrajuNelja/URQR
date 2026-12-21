package com.nelja.urqr.auth.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.access.user.StaffUser;
import com.nelja.urqr.auth.access.user.StaffUserRepository;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import java.sql.ResultSet;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.security.authentication.BadCredentialsException;

class StaffAuthorizationLookupTest {

    private HotelRepository hotels;
    private StaffUserRepository users;
    private RoleRepository roles;
    private HotelRlsContext rls;
    private JdbcTemplate jdbc;
    private StaffAuthorizationLookup lookup;

    @BeforeEach
    void setUp() {
        hotels = mock(HotelRepository.class);
        users = mock(StaffUserRepository.class);
        roles = mock(RoleRepository.class);
        rls = mock(HotelRlsContext.class);
        jdbc = mock(JdbcTemplate.class);
        lookup = new StaffAuthorizationLookup(hotels, users, roles, rls, jdbc);
    }

    @Test
    void suspendedHotelGroupBlocksStaffAuthorizationEvenWhenHotelIsActive() {
        Hotel hotel = mock(Hotel.class);
        when(hotel.getHotelGroupId()).thenReturn("group-1");
        when(hotels.findByIdAndStatus("hotel-1", "ACTIVE")).thenReturn(Optional.of(hotel));
        when(jdbc.query(eq("SELECT status FROM hotel_group WHERE id = ?"), any(ResultSetExtractor.class), eq("group-1")))
                .thenReturn("SUSPENDED");

        assertThrows(BadCredentialsException.class, () -> lookup.findActiveRole("hotel-1", "staff-1"));
    }

    @Test
    void activeGroupLeavesStaffRoleResolutionAvailable() {
        Hotel hotel = mock(Hotel.class);
        StaffUser user = mock(StaffUser.class);
        Role role = mock(Role.class);
        when(hotel.getHotelGroupId()).thenReturn("group-1");
        when(hotels.findByIdAndStatus("hotel-1", "ACTIVE")).thenReturn(Optional.of(hotel));
        when(jdbc.query(eq("SELECT status FROM hotel_group WHERE id = ?"), any(ResultSetExtractor.class), eq("group-1")))
                .thenReturn("ACTIVE");
        when(users.findByIdAndHotelId("staff-1", "hotel-1")).thenReturn(Optional.of(user));
        when(user.isActive()).thenReturn(true);
        when(user.getRoleId()).thenReturn("role-1");
        when(roles.findByIdAndHotelId("role-1", "hotel-1")).thenReturn(Optional.of(role));
        when(role.getName()).thenReturn("WAITER");

        assertEquals("WAITER", lookup.findActiveRole("hotel-1", "staff-1"));
    }
}
