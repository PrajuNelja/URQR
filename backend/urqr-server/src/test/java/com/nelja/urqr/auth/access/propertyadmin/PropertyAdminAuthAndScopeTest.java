package com.nelja.urqr.auth.access.propertyadmin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.hotel.Hotel;
import com.nelja.urqr.auth.hotel.HotelRepository;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.auth.security.HotelJwtAuthenticationConverter;
import com.nelja.urqr.auth.security.JwtService;
import com.nelja.urqr.auth.security.PropertyAdminAuthController;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import com.nelja.urqr.auth.security.StaffAuthorizationLookup;
import com.nelja.urqr.auth.security.TenantContext;
import java.time.Instant;
import java.time.LocalTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.SetOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.web.server.ResponseStatusException;

class PropertyAdminAuthAndScopeTest {

    @AfterEach
    void clearTenantContext() {
        TenantContext.clear();
    }

    @Test
    void jwtServiceOmitsHotelIdAndRegistersNullHotelToken() {
        JwtEncoder encoder = mock(JwtEncoder.class);
        RedisAuthStateService authState = mock(RedisAuthStateService.class);
        when(encoder.encode(any(JwtEncoderParameters.class))).thenAnswer(inv -> {
            JwtEncoderParameters params = inv.getArgument(0);
            return Jwt.withTokenValue("tok-123")
                    .header("alg", "RS256")
                    .claims(c -> c.putAll(params.getClaims().getClaims()))
                    .build();
        });

        JwtService service = new JwtService(encoder, authState, 60);
        String token = service.issuePropertyAdmin("PA-1", "owner1", "HG-1");

        assertThat(token).isEqualTo("tok-123");
        verify(authState).registerToken(anyString(), eq("access"), any(Instant.class), isNull(), eq("PA-1"));
    }

    @Test
    void redisAuthStateIndexesAndRevokesPropertyAdminTokens() {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> values = mock(ValueOperations.class);
        @SuppressWarnings("unchecked")
        SetOperations<String, String> sets = mock(SetOperations.class);
        when(redis.opsForValue()).thenReturn(values);
        when(redis.opsForSet()).thenReturn(sets);
        when(sets.members("urqr:auth:property-admin-tokens:PA-1"))
                .thenReturn(new LinkedHashSet<>(List.of("jti-1", "jti-2")));

        RedisAuthStateService service = new RedisAuthStateService(
                redis, mock(StaffAuthorizationLookup.class), 15);
        service.registerToken("jti-1", "access", Instant.now().plusSeconds(300), null, "PA-1");
        verify(sets).add("urqr:auth:property-admin-tokens:PA-1", "jti-1");

        service.revokePropertyAdminTokens("PA-1");
        verify(redis).delete(List.of("urqr:auth:token:jti-1", "urqr:auth:token:jti-2"));
        verify(redis).delete("urqr:auth:property-admin-tokens:PA-1");
    }

    @Test
    void converterGrantsRolePropertyAdminAndRejectsMissingGroupClaim() {
        RedisAuthStateService authState = mock(RedisAuthStateService.class);
        when(authState.isActiveToken("jti-ok", "access")).thenReturn(true);
        when(authState.isActiveToken("jti-bad", "access")).thenReturn(true);

        HotelJwtAuthenticationConverter converter = new HotelJwtAuthenticationConverter(authState, "platform_admin");
        Jwt validJwt = Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .jti("jti-ok")
                .subject("owner1")
                .claim("token_type", "access")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();

        var auth = converter.convert(validJwt);
        assertThat(auth.getAuthorities()).extracting("authority").containsExactly("ROLE_PROPERTY_ADMIN");

        Jwt missingGroup = Jwt.withTokenValue("tok2")
                .header("alg", "RS256")
                .jti("jti-bad")
                .subject("owner1")
                .claim("token_type", "access")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .build();
        assertThatThrownBy(() -> converter.convert(missingGroup))
                .isInstanceOf(BadCredentialsException.class);
    }

    @Test
    void currentHotelEnforcesMissingHeaderAndGroupMembership() {
        HotelRepository hotels = mock(HotelRepository.class);
        when(hotels.existsByIdAndHotelGroupId("HOT-1", "HG-1")).thenReturn(true);
        when(hotels.existsByIdAndHotelGroupId("HOT-OTHER", "HG-1")).thenReturn(false);

        CurrentHotel currentHotel = new CurrentHotel(hotels);
        Jwt ownerJwt = Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .subject("owner1")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();

        // Missing X-Tenant-ID -> 400
        assertThatThrownBy(() -> currentHotel.hotelId(ownerJwt))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.BAD_REQUEST));

        // Cross-group X-Tenant-ID -> 403
        TenantContext.setTenantId("HOT-OTHER");
        assertThatThrownBy(() -> currentHotel.hotelId(ownerJwt))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.FORBIDDEN));

        // Valid group hotel -> returns HOT-1
        TenantContext.setTenantId("HOT-1");
        assertThat(currentHotel.hotelId(ownerJwt)).isEqualTo("HOT-1");
    }

    @Test
    @SuppressWarnings("unchecked")
    void propertyAdminLoginRejectsSuspendedAccountOrGroupAndAllowsActive() {
        PropertyAdminRepository admins = mock(PropertyAdminRepository.class);
        HotelRepository hotels = mock(HotelRepository.class);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
        JwtService jwtService = mock(JwtService.class);
        JwtDecoder decoder = mock(JwtDecoder.class);
        RedisAuthStateService authState = mock(RedisAuthStateService.class);

        PropertyAdmin activeAdmin = new PropertyAdmin("PA-1", "HG-1", "owner1",
                encoder.encode("Secret@123"), "Owner One", "owner@example.com", "platform_admin");
        when(admins.findByUsernameIgnoreCase("owner1")).thenReturn(Optional.of(activeAdmin));
        when(jdbc.query(eq("SELECT status FROM hotel_group WHERE id = ?"), any(ResultSetExtractor.class), eq("HG-1")))
                .thenReturn("ACTIVE");
        when(hotels.findByHotelGroupIdOrderByNameAscIdAsc("HG-1")).thenReturn(List.of(
                Hotel.create("HOT-1", "Grand Horizon", "INR", "Asia/Kolkata", LocalTime.of(4, 0), Map.of())));
        when(jwtService.issuePropertyAdmin("PA-1", "owner1", "HG-1")).thenReturn("acc-1");
        when(jwtService.issuePropertyAdminRefresh("PA-1", "owner1", "HG-1")).thenReturn("ref-1");

        PropertyAdminAuthController controller = new PropertyAdminAuthController(
                admins, hotels, jdbc, encoder, jwtService, decoder, authState);

        var response = controller.login(new PropertyAdminAuthController.LoginRequest("owner1", "Secret@123"));
        assertThat(response.role()).isEqualTo("PROPERTY_ADMIN");
        assertThat(response.hotelGroupId()).isEqualTo("HG-1");
        assertThat(response.hotels()).hasSize(1);

        // Suspended admin -> 401
        activeAdmin.setStatus("SUSPENDED");
        assertThatThrownBy(() -> controller.login(
                new PropertyAdminAuthController.LoginRequest("owner1", "Secret@123")))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.UNAUTHORIZED));

        // Active admin, suspended group -> 401
        activeAdmin.setStatus("ACTIVE");
        when(jdbc.query(eq("SELECT status FROM hotel_group WHERE id = ?"), any(ResultSetExtractor.class), eq("HG-1")))
                .thenReturn("SUSPENDED");
        assertThatThrownBy(() -> controller.login(
                new PropertyAdminAuthController.LoginRequest("owner1", "Secret@123")))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.UNAUTHORIZED));
    }

    @Test
    @SuppressWarnings("unchecked")
    void propertyAdminCanLoginUsingEmailAddress() {
        PropertyAdminRepository admins = mock(PropertyAdminRepository.class);
        HotelRepository hotels = mock(HotelRepository.class);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
        JwtService jwtService = mock(JwtService.class);
        JwtDecoder decoder = mock(JwtDecoder.class);
        RedisAuthStateService authState = mock(RedisAuthStateService.class);

        PropertyAdmin activeAdmin = new PropertyAdmin("PA-1", "HG-1", "owner1",
                encoder.encode("Secret@123"), "Owner One", "owner@example.com", "platform_admin");
        when(admins.findByUsernameIgnoreCase("owner@example.com")).thenReturn(Optional.empty());
        when(admins.findByEmailIgnoreCase("owner@example.com")).thenReturn(Optional.of(activeAdmin));
        when(jdbc.query(eq("SELECT status FROM hotel_group WHERE id = ?"), any(ResultSetExtractor.class), eq("HG-1")))
                .thenReturn("ACTIVE");
        when(hotels.findByHotelGroupIdOrderByNameAscIdAsc("HG-1")).thenReturn(List.of());
        when(jwtService.issuePropertyAdmin("PA-1", "owner1", "HG-1")).thenReturn("acc-1");
        when(jwtService.issuePropertyAdminRefresh("PA-1", "owner1", "HG-1")).thenReturn("ref-1");

        PropertyAdminAuthController controller = new PropertyAdminAuthController(
                admins, hotels, jdbc, encoder, jwtService, decoder, authState);

        var response = controller.login(
                new PropertyAdminAuthController.LoginRequest("Owner@Example.com", "Secret@123"));

        assertThat(response.role()).isEqualTo("PROPERTY_ADMIN");
        assertThat(response.username()).isEqualTo("owner1");
        assertThat(response.hotelGroupId()).isEqualTo("HG-1");
        assertThat(response.hotels()).isEmpty();
        verify(admins).findByEmailIgnoreCase("owner@example.com");
    }

    @Test
    void portalListHotelsWorksWithoutTenantHeader() {
        HotelRepository hotels = mock(HotelRepository.class);
        RoleRepository roles = mock(RoleRepository.class);
        when(hotels.findByHotelGroupIdOrderByNameAscIdAsc("HG-1")).thenReturn(List.of(
                Hotel.create("HOT-1", "Hotel A", "INR", "Asia/Kolkata", LocalTime.of(4, 0), Map.of())));

        PropertyAdminPortalController portal = new PropertyAdminPortalController(
                hotels, roles, new CurrentHotel(hotels));
        Jwt ownerJwt = Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .subject("owner1")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();

        var list = portal.listHotels(ownerJwt);
        assertThat(list).hasSize(1);
        assertThat(list.get(0).hotelId()).isEqualTo("HOT-1");
    }

    @Test
    void portalListRolesForOwnerOnlyReturnsAllSupportedRoles() {
        HotelRepository hotels = mock(HotelRepository.class);
        RoleRepository roles = mock(RoleRepository.class);
        when(hotels.existsByIdAndHotelGroupId("HOT-1", "HG-1")).thenReturn(true);
        when(roles.findAllByHotelIdOrderByName("HOT-1")).thenReturn(List.of(
                new Role("R-MGR", "HOT-1", "MANAGER"),
                new Role("R-CSH", "HOT-1", "CASHIER"),
                new Role("R-CK", "HOT-1", "COOK"),
                new Role("R-WTR", "HOT-1", "WAITER")));
        TenantContext.setTenantId("HOT-1");

        PropertyAdminPortalController portal = new PropertyAdminPortalController(
                hotels, roles, new CurrentHotel(hotels));
        Jwt ownerJwt = Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .subject("owner1")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();

        var list = portal.listRoles(ownerJwt);
        assertThat(list).extracting(PropertyAdminPortalController.HotelRoleDto::name)
                .containsExactly("CASHIER", "COOK", "MANAGER", "WAITER");
    }

    @Test
    void refreshRejectsWhenGroupSuspendedAfterTokenIssuance() {
        PropertyAdminRepository admins = mock(PropertyAdminRepository.class);
        HotelRepository hotels = mock(HotelRepository.class);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
        JwtService jwtService = mock(JwtService.class);
        JwtDecoder decoder = mock(JwtDecoder.class);
        RedisAuthStateService authState = mock(RedisAuthStateService.class);

        PropertyAdmin activeAdmin = new PropertyAdmin("PA-1", "HG-1", "owner1",
                encoder.encode("Secret@123"), "Owner One", "owner@example.com", "platform_admin");
        when(admins.findById("PA-1")).thenReturn(java.util.Optional.of(activeAdmin));
        when(jdbc.query(eq("SELECT status FROM hotel_group WHERE id = ?"), any(ResultSetExtractor.class), eq("HG-1")))
                .thenReturn("SUSPENDED");
        when(authState.consumeRefreshToken("jti-1")).thenReturn(true);

        Jwt refreshJwt = Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .jti("jti-1")
                .subject("owner1")
                .claim("token_type", "refresh")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(decoder.decode("refresh-token")).thenReturn(refreshJwt);

        PropertyAdminAuthController controller = new PropertyAdminAuthController(
                admins, hotels, jdbc, encoder, jwtService, decoder, authState);

        assertThatThrownBy(() -> controller.refresh(
                new PropertyAdminAuthController.RefreshRequest("refresh-token")))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.UNAUTHORIZED));
    }
}
