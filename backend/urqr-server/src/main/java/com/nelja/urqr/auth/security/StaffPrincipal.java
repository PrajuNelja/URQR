package com.nelja.urqr.auth.security;

import com.nelja.urqr.auth.access.user.StaffUser;
import java.util.Collection;
import java.util.List;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

public record StaffPrincipal(String staffId, String hotelId, String username, String password,
        String role, boolean enabled, String kitchenStation) implements UserDetails, AuthenticatedStaff {
    public StaffPrincipal(String staffId, String hotelId, String username, String password,
            String role, boolean enabled) {
        this(staffId, hotelId, username, password, role, enabled, "ALL");
    }

    public static StaffPrincipal from(StaffUser user, String roleName) {
        String station = user.getKitchenStation() == null || user.getKitchenStation().isBlank()
                ? "ALL"
                : user.getKitchenStation().trim().toUpperCase(java.util.Locale.ROOT);
        return new StaffPrincipal(user.getId(), user.getHotelId(), user.getUsername(),
                user.getPasswordHash(), roleName, user.isActive(), station);
    }

    @Override public Collection<? extends GrantedAuthority> getAuthorities() {
        return List.of(new SimpleGrantedAuthority("ROLE_" + role));
    }
    @Override public String getPassword() { return password; }
    @Override public String getUsername() { return username; }
    @Override public boolean isEnabled() { return enabled; }
    @Override public boolean isAccountNonExpired() { return true; }
    @Override public boolean isAccountNonLocked() { return true; }
    @Override public boolean isCredentialsNonExpired() { return true; }
}
