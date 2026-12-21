package com.nelja.urqr.auth.security;

import com.nelja.urqr.auth.access.propertyadmin.PropertyAdmin;
import com.nelja.urqr.auth.access.propertyadmin.PropertyAdminRepository;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Authentication endpoints for multi-hotel owners (PROPERTY_ADMIN). */
@RestController
@RequestMapping("/api/v1/property-admin/auth")
public class PropertyAdminAuthController {

    private final PropertyAdminRepository admins;
    private final HotelRepository hotels;
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final JwtDecoder jwtDecoder;
    private final RedisAuthStateService authState;
    private final HotelRlsContext rls;

    @Autowired
    public PropertyAdminAuthController(
            PropertyAdminRepository admins,
            HotelRepository hotels,
            JdbcTemplate jdbc,
            PasswordEncoder passwordEncoder,
            JwtService jwtService,
            JwtDecoder jwtDecoder,
            RedisAuthStateService authState,
            HotelRlsContext rls) {
        this.admins = admins;
        this.hotels = hotels;
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.jwtDecoder = jwtDecoder;
        this.authState = authState;
        this.rls = rls;
    }

    /** Compatibility constructor for focused controller tests. */
    public PropertyAdminAuthController(PropertyAdminRepository admins, HotelRepository hotels,
            JdbcTemplate jdbc, PasswordEncoder passwordEncoder, JwtService jwtService,
            JwtDecoder jwtDecoder, RedisAuthStateService authState) {
        this(admins, hotels, jdbc, passwordEncoder, jwtService, jwtDecoder, authState, null);
    }

    @PostMapping("/login")
    @Transactional
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        String identifier = request.username().trim().toLowerCase(Locale.ROOT);
        bindUsernameLookup(identifier);
        PropertyAdmin admin = admins.findByUsernameIgnoreCase(identifier).orElse(null);
        if (admin == null || !passwordEncoder.matches(request.password(), admin.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,
                    "Invalid username or password");
        }
        assertActiveAccountAndGroup(admin);
        return issueSession(admin);
    }

    @PostMapping("/refresh")
    @Transactional
    public LoginResponse refresh(@Valid @RequestBody RefreshRequest request) {
        Jwt refresh;
        try {
            refresh = jwtDecoder.decode(request.refreshToken());
        } catch (JwtException exception) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired refresh token");
        }
        if (!"refresh".equals(refresh.getClaimAsString("token_type"))
                || !"PROPERTY_ADMIN".equals(refresh.getClaimAsString("principal_type"))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid refresh token");
        }
        if (!authState.consumeRefreshToken(refresh.getId())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Refresh token has already been used or revoked");
        }
        String adminId = refresh.getClaimAsString("uid");
        if (adminId == null || adminId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid refresh token");
        }
        bindIdLookup(adminId);
        PropertyAdmin admin = adminId == null ? null : admins.findById(adminId).orElse(null);
        if (admin == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Property admin account not found");
        }
        assertActiveAccountAndGroup(admin);
        return issueSession(admin);
    }

    @PostMapping("/logout")
    @PreAuthorize("hasRole('PROPERTY_ADMIN')")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@AuthenticationPrincipal Jwt jwt,
            @RequestBody(required = false) LogoutRequest request) {
        if (request != null && Boolean.TRUE.equals(request.allSessions())) {
            authState.revokePropertyAdminTokens(jwt.getClaimAsString("uid"));
            return;
        }
        authState.revokeToken(jwt.getId());
    }

    private void assertActiveAccountAndGroup(PropertyAdmin admin) {
        if (!admin.isActive()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Property admin account is suspended");
        }
        String groupStatus = jdbc.query(
                "SELECT status FROM hotel_group WHERE id = ?",
                rs -> rs.next() ? rs.getString(1) : null,
                admin.getHotelGroupId());
        if (!"ACTIVE".equals(groupStatus)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Hotel group is suspended or unavailable");
        }
    }

    private void bindUsernameLookup(String username) {
        if (rls != null) rls.bindPropertyAdminLoginUsername(username);
    }

    private void bindIdLookup(String adminId) {
        if (rls != null) rls.bindPropertyAdminLoginId(adminId);
    }

    private LoginResponse issueSession(PropertyAdmin admin) {
        List<HotelSummary> groupHotels = hotels.findByHotelGroupIdOrderByNameAscIdAsc(admin.getHotelGroupId())
                .stream()
                .map(h -> new HotelSummary(h.getId(), h.getName(), h.getStatus(), h.getCurrencyCode(), h.getTimezone()))
                .toList();
        return new LoginResponse(
                jwtService.issuePropertyAdmin(admin.getId(), admin.getUsername(), admin.getHotelGroupId()),
                "Bearer",
                jwtService.expiresAt(),
                jwtService.issuePropertyAdminRefresh(admin.getId(), admin.getUsername(), admin.getHotelGroupId()),
                jwtService.refreshExpiresAt(),
                admin.getId(),
                admin.getUsername(),
                admin.getFullName(),
                "PROPERTY_ADMIN",
                admin.getHotelGroupId(),
                groupHotels);
    }

    public record LoginRequest(@NotBlank String username, @NotBlank String password) { }

    public record RefreshRequest(@NotBlank String refreshToken) { }

    public record LogoutRequest(Boolean allSessions) { }

    public record HotelSummary(String hotelId, String name, String status, String currencyCode, String timezone) { }

    public record LoginResponse(
            String accessToken,
            String tokenType,
            Instant expiresAt,
            String refreshToken,
            Instant refreshExpiresAt,
            String userId,
            String username,
            String fullName,
            String role,
            String hotelGroupId,
            List<HotelSummary> hotels) { }
}
