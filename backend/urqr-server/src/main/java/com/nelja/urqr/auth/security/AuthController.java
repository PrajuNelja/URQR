package com.nelja.urqr.auth.security;

import com.nelja.urqr.auth.access.role.HotelStaffRole;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.access.user.StaffUser;
import com.nelja.urqr.auth.access.user.StaffUserRepository;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.dto.HotelBranding;
import com.nelja.urqr.common.exception.HotelSubscriptionInactiveException;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import com.nelja.urqr.auth.hotel.HotelRepository;
import org.springframework.transaction.annotation.Transactional;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final HotelRepository hotels;
    private final StaffUserRepository users;
    private final RoleRepository roles;
    private final JwtDecoder jwtDecoder;
    private final RedisAuthStateService authState;
    private final HotelRlsContext rls;

    public AuthController(AuthenticationManager authenticationManager, JwtService jwtService,
            HotelRepository hotels, StaffUserRepository users, RoleRepository roles, JwtDecoder jwtDecoder,
            RedisAuthStateService authState, HotelRlsContext rls) {
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.hotels = hotels;
        this.users = users;
        this.roles = roles;
        this.jwtDecoder = jwtDecoder;
        this.authState = authState;
        this.rls = rls;
    }

    @GetMapping("/branding")
    @Transactional(readOnly = true)
    public HotelBranding branding(@RequestParam(name = "username", required = false) String username) {
        if (username == null) {
            return HotelBranding.neutralDefault();
        }
        String normalized = username.trim().toLowerCase(java.util.Locale.ROOT);
        if (normalized.length() < 2 || normalized.length() > 254) {
            return HotelBranding.neutralDefault();
        }
        List<Hotel> matchedHotels = new ArrayList<>();
        for (var hotel : hotels.findAll()) {
            if (!"ACTIVE".equals(hotel.getStatus())) continue;
            rls.bindHotel(hotel.getId());
            var account = users.findByHotelIdAndUsernameIgnoreCase(hotel.getId(), normalized)
                    .filter(StaffUser::isActive);
            if (account.isPresent()) {
                matchedHotels.add(hotel);
                if (matchedHotels.size() > 1) {
                    return HotelBranding.neutralDefault();
                }
            }
        }
        return matchedHotels.size() == 1
                ? HotelBranding.from(matchedHotels.get(0))
                : HotelBranding.neutralDefault();
    }

    @PostMapping("/login")
    @Transactional(readOnly = true)
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        // Email login identifiers are case-insensitive; normalize consistently with staff creation.
        String username = request.username().trim().toLowerCase(java.util.Locale.ROOT);
        List<StaffPrincipal> matchingAccounts = new ArrayList<>();
        int matchingInactiveHotelAccounts = 0;
        Hotel matchedHotel = null;

        // User accounts are protected by RLS, so probe each hotel in its own RLS context.
        for (var hotel : hotels.findAll()) {
            rls.bindHotel(hotel.getId());
            var account = users.findByHotelIdAndUsernameIgnoreCase(hotel.getId(), username);
            if (account.isEmpty()) continue;
            String principal = hotel.getId() + ":" + username;
            try {
                Authentication authentication = authenticationManager.authenticate(
                        new UsernamePasswordAuthenticationToken(principal, request.password()));
                StaffPrincipal staff = (StaffPrincipal) authentication.getPrincipal();
                if ("ACTIVE".equals(hotel.getStatus())) {
                    matchingAccounts.add(staff);
                    matchedHotel = hotel;
                } else {
                    matchingInactiveHotelAccounts++;
                }
            } catch (AuthenticationException ignored) {
                // A username can exist in multiple hotels; check each account without revealing which matched.
            }
        }

        if (matchingAccounts.isEmpty() && matchingInactiveHotelAccounts == 1) {
            throw new HotelSubscriptionInactiveException();
        }
        if (matchingAccounts.size() != 1) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Username or password is invalid.");
        }

        StaffPrincipal staff = matchingAccounts.get(0);
        String token = jwtService.issue(staff);
        boolean refreshSupported = HotelStaffRole.supports(staff.role());
        String refreshToken = refreshSupported ? jwtService.issueRefresh(staff) : null;
        return new LoginResponse(token, "Bearer", jwtService.expiresAt(), refreshToken,
                refreshSupported ? jwtService.refreshExpiresAt() : null, staff.staffId(),
                staff.hotelId(), staff.username(), staff.role(), HotelBranding.from(matchedHotel));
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
                || refresh.getClaimAsString("principal_type") != null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid refresh token");
        }
        try {
            String hotelId = refresh.getClaimAsString("hotel_id");
            if (hotelId == null || hotelId.isBlank() || hotelId.length() > 64) {
                throw new IllegalArgumentException("Invalid hotel identity");
            }
            String userId = refresh.getClaimAsString("uid");
            if (userId == null || userId.isBlank() || userId.length() > 64
                    || userId.chars().anyMatch(Character::isISOControl)) {
                throw new IllegalArgumentException("Invalid staff identity");
            }
            rls.bindHotel(hotelId);
            var hotel = hotels.findByIdAndStatus(hotelId, "ACTIVE");
            var user = users.findByIdAndHotelId(userId, hotelId).filter(account -> account.isActive());
            if (hotel.isEmpty() || user.isEmpty() || !user.get().getUsername().equals(refresh.getSubject())) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid refresh token");
            }
            var role = roles.findByIdAndHotelId(user.get().getRoleId(), hotelId);
            if (role.isEmpty() || !HotelStaffRole.supports(role.get().getName())) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid refresh token");
            }
            if (!authState.consumeRefreshToken(refresh.getId())) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Refresh token has already been used or revoked");
            }
            StaffPrincipal staff = StaffPrincipal.from(user.get(), role.get().getName());
            return new LoginResponse(jwtService.issue(staff), "Bearer", jwtService.expiresAt(),
                    jwtService.issueRefresh(staff), jwtService.refreshExpiresAt(), staff.staffId(),
                    staff.hotelId(), staff.username(), staff.role(), HotelBranding.from(hotel.get()));
        } catch (IllegalArgumentException | NullPointerException exception) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid refresh token");
        }
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @SecurityRequirement(name = "bearerAuth")
    @Transactional
    public void logout(@AuthenticationPrincipal Jwt jwt,
            @RequestBody(required = false) LogoutRequest request) {
        String hotelId = jwt.getClaimAsString("hotel_id");
        String userId = jwt.getClaimAsString("uid");
        if (hotelId == null || hotelId.isBlank() || userId == null || userId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid access token");
        }
        if (request != null && request.refreshToken() != null && !request.refreshToken().isBlank()) {
            try {
                Jwt refresh = jwtDecoder.decode(request.refreshToken());
                if ("refresh".equals(refresh.getClaimAsString("token_type"))
                        && hotelId.equals(refresh.getClaimAsString("hotel_id"))
                        && userId.equals(refresh.getClaimAsString("uid"))) {
                    authState.consumeRefreshToken(refresh.getId());
                }
            } catch (JwtException ignored) {
                // Always revoke all active staff tokens below even if the passed refresh token is stale.
            }
        }
        authState.revokeStaffTokens(hotelId, userId);
        authState.invalidateStaffAuthorization(hotelId, userId);
    }

    public record LoginRequest(@NotBlank String username, @NotBlank String password) { }
    public record RefreshRequest(@NotBlank String refreshToken) { }
    public record LogoutRequest(String refreshToken) { }
    public record LoginResponse(String accessToken, String tokenType, Instant expiresAt,
            String refreshToken, Instant refreshExpiresAt,
            String userId, String hotelId, String username, String role, HotelBranding branding) { }
}
