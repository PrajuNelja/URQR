package com.nelja.urqr.auth.security;

import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;

@Component
public class HotelJwtAuthenticationConverter implements Converter<Jwt, JwtAuthenticationToken> {
    private final RedisAuthStateService authState;
    private final String platformAdminUsername;

    public HotelJwtAuthenticationConverter(RedisAuthStateService authState,
            @Value("${app.platform-admin.username:}") String platformAdminUsername) {
        this.authState = authState;
        this.platformAdminUsername = platformAdminUsername;
    }

    @Override
    public JwtAuthenticationToken convert(Jwt jwt) {
        try {
            if (!"access".equals(jwt.getClaimAsString("token_type"))
                    || !authState.isActiveToken(jwt.getId(), "access")) {
                throw new BadCredentialsException("Inactive or invalid access token");
            }
            if ("PLATFORM_ADMIN".equals(jwt.getClaimAsString("principal_type"))) {
                if (platformAdminUsername == null || platformAdminUsername.isBlank() || jwt.getSubject() == null
                        || !java.security.MessageDigest.isEqual(
                                platformAdminUsername.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                                jwt.getSubject().getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
                    throw new BadCredentialsException("Invalid platform administrator identity");
                }
                return new JwtAuthenticationToken(jwt,
                        List.of(new SimpleGrantedAuthority("ROLE_PLATFORM_ADMIN")), jwt.getSubject());
            }
            if ("PROPERTY_ADMIN".equals(jwt.getClaimAsString("principal_type"))) {
                String adminId = jwt.getClaimAsString("uid");
                String groupId = jwt.getClaimAsString("hotel_group_id");
                if (adminId == null || adminId.isBlank() || adminId.length() > 64
                        || adminId.chars().anyMatch(Character::isISOControl)) {
                    throw new BadCredentialsException("Missing property admin identity");
                }
                if (groupId == null || groupId.isBlank() || groupId.length() > 96
                        || groupId.chars().anyMatch(Character::isISOControl)) {
                    throw new BadCredentialsException("Missing hotel group identity");
                }
                return new JwtAuthenticationToken(jwt,
                        List.of(new SimpleGrantedAuthority("ROLE_PROPERTY_ADMIN")), jwt.getSubject());
            }
            String hotel = jwt.getClaimAsString("hotel_id");
            if (hotel == null || hotel.isBlank() || hotel.length() > 64) {
                throw new BadCredentialsException("Missing hotel identity");
            }
            String userId = jwt.getClaimAsString("uid");
            if (userId == null || userId.isBlank() || userId.length() > 64
                    || userId.chars().anyMatch(Character::isISOControl)) {
                throw new BadCredentialsException("Missing staff identity");
            }
            String role = authState.staffRole(hotel, userId);
            return new JwtAuthenticationToken(jwt, List.of(new SimpleGrantedAuthority("ROLE_" + role)),
                    jwt.getSubject());
        } catch (RuntimeException exception) {
            throw new BadCredentialsException("Invalid hotel identity", exception);
        }
    }
}
