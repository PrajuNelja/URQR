package com.nelja.urqr.auth.security;

import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.access.user.StaffUserRepository;
import com.nelja.urqr.auth.hotel.HotelRepository;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Loads role state from PostgreSQL on Redis cache misses, with hotel RLS bound on the same transaction. */
@Service
public class StaffAuthorizationLookup {

    private final HotelRepository hotels;
    private final StaffUserRepository users;
    private final RoleRepository roles;
    private final HotelRlsContext rlsContext;
    private final JdbcTemplate jdbc;

    public StaffAuthorizationLookup(HotelRepository hotels, StaffUserRepository users, RoleRepository roles,
            HotelRlsContext rlsContext, JdbcTemplate jdbc) {
        this.hotels = hotels;
        this.users = users;
        this.roles = roles;
        this.rlsContext = rlsContext;
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public String findActiveRole(String hotelId, String userId) {
        // JWT authentication runs before controller transactions, so bind RLS in this lookup transaction.
        rlsContext.bindHotel(hotelId);
        var hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE")
                .orElseThrow(() -> new BadCredentialsException("Inactive hotel"));
        if (hotel.getHotelGroupId() != null) {
            String groupStatus = jdbc.query("SELECT status FROM hotel_group WHERE id = ?",
                    rs -> rs.next() ? rs.getString(1) : null, hotel.getHotelGroupId());
            if (!"ACTIVE".equals(groupStatus)) {
                throw new BadCredentialsException("Hotel group is suspended or unavailable");
            }
        }
        var user = users.findByIdAndHotelId(userId, hotelId).filter(account -> account.isActive())
                .orElseThrow(() -> new BadCredentialsException("Inactive user"));
        return roles.findByIdAndHotelId(user.getRoleId(), hotelId)
                .map(role -> role.getName())
                .orElseThrow(() -> new BadCredentialsException("Invalid role"));
    }
}
