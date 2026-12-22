package com.nelja.urqr.auth.access.role;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class RoleControllerTest {

    private static final String HOTEL_ID = UUID.randomUUID().toString();
    private static final String USER_ID = "MGRTES01";

    @Mock private RoleRepository roles;
    @Mock private CurrentHotel tenant;
    @Mock private AuditService audit;
    @Mock private BusinessIdGenerator ids;
    @Captor private ArgumentCaptor<Role> roleCaptor;
    @InjectMocks private RoleController controller;

    private Jwt jwt;

    @BeforeEach
    void setUp() {
        jwt = Jwt.withTokenValue("test-token")
                .header("alg", "none")
                .claim("sub", "manager")
                .build();
    }

    @Test
    void listReturnsRolesForCurrentHotel() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        Role manager = mock(Role.class);
        when(manager.getName()).thenReturn("MANAGER");
        when(roles.findAllByHotelIdOrderByName(HOTEL_ID)).thenReturn(List.of(manager));

        List<RoleController.RoleDto> result = controller.list(jwt);

        assertEquals(1, result.size());
        assertEquals("MANAGER", result.getFirst().name());
        verify(roles).findAllByHotelIdOrderByName(HOTEL_ID);
    }

    @Test
    void createNormalizesAllowedRoleAndRecordsAuditEvent() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn(USER_ID);
        String roleId = "CKRTES01";
        when(ids.nextRoleId(HOTEL_ID, "COOK")).thenReturn(roleId);
        Role savedRole = mock(Role.class);
        when(savedRole.getId()).thenReturn(roleId);
        when(savedRole.getName()).thenReturn("COOK");
        when(roles.save(any(Role.class))).thenReturn(savedRole);

        RoleController.RoleDto result = controller.create(jwt, new RoleController.RoleRequest(" cook "));

        verify(roles).save(roleCaptor.capture());
        assertEquals("COOK", roleCaptor.getValue().getName());
        assertEquals(roleId, result.id());
        assertEquals("COOK", result.name());
        verify(audit).record(HOTEL_ID, USER_ID, "ROLE_CREATED", "Role", roleId, null, "COOK");
    }

    @Test
    void managerCanCreateCashierRole() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn(USER_ID);
        when(ids.nextRoleId(HOTEL_ID, "CASHIER")).thenReturn("CSHTES01");
        Role savedRole = mock(Role.class);
        when(savedRole.getId()).thenReturn("CSHTES01");
        when(savedRole.getName()).thenReturn("CASHIER");
        when(roles.save(any(Role.class))).thenReturn(savedRole);

        RoleController.RoleDto result = controller.create(jwt, new RoleController.RoleRequest("cashier"));

        assertEquals("CASHIER", result.name());
        verify(roles).save(roleCaptor.capture());
        assertEquals("CASHIER", roleCaptor.getValue().getName());
    }

    @Test
    void createReturnsAnAlreadyProvisionedRoleWithoutDuplicatingIt() {
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        Role existing = mock(Role.class);
        when(existing.getId()).thenReturn("CKRTES01");
        when(existing.getName()).thenReturn("COOK");
        when(roles.findByHotelIdAndName(HOTEL_ID, "COOK")).thenReturn(Optional.of(existing));

        RoleController.RoleDto result = controller.create(jwt, new RoleController.RoleRequest(" cook "));

        assertEquals("CKRTES01", result.id());
        assertEquals("COOK", result.name());
        verify(roles, never()).save(any(Role.class));
        verify(audit, never()).record(any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void createRejectsProvisionedManagerRole() {
        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> controller.create(jwt, new RoleController.RoleRequest("MANAGER")));

        assertEquals(HttpStatus.BAD_REQUEST, exception.getStatusCode());
    }

    @Test
    void createAllowsPropertyAdminToCreateManagerRole() {
        Jwt propertyAdminJwt = Jwt.withTokenValue("owner-token")
                .header("alg", "none")
                .claim("sub", "owner1")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(tenant.hotelId(propertyAdminJwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(propertyAdminJwt)).thenReturn("PA-1");
        String roleId = "MGRTES01";
        when(ids.nextRoleId(HOTEL_ID, "MANAGER")).thenReturn(roleId);
        Role savedRole = mock(Role.class);
        when(savedRole.getId()).thenReturn(roleId);
        when(savedRole.getName()).thenReturn("MANAGER");
        when(roles.save(any(Role.class))).thenReturn(savedRole);

        RoleController.RoleDto result = controller.create(propertyAdminJwt,
                new RoleController.RoleRequest(" MANAGER "));

        assertEquals("MANAGER", result.name());
        verify(roles).save(roleCaptor.capture());
        assertEquals("MANAGER", roleCaptor.getValue().getName());
    }

    @Test
    void createAllowsPropertyAdminToCreateCashierRole() {
        Jwt propertyAdminJwt = Jwt.withTokenValue("owner-token")
                .header("alg", "none")
                .claim("sub", "owner1")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(tenant.hotelId(propertyAdminJwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(propertyAdminJwt)).thenReturn("PA-1");
        String roleId = "CSHTES01";
        when(ids.nextRoleId(HOTEL_ID, "CASHIER")).thenReturn(roleId);
        Role savedRole = mock(Role.class);
        when(savedRole.getId()).thenReturn(roleId);
        when(savedRole.getName()).thenReturn("CASHIER");
        when(roles.save(any(Role.class))).thenReturn(savedRole);

        RoleController.RoleDto result = controller.create(propertyAdminJwt,
                new RoleController.RoleRequest(" CASHIER "));

        assertEquals("CASHIER", result.name());
        verify(roles).save(roleCaptor.capture());
        assertEquals("CASHIER", roleCaptor.getValue().getName());
    }

    @Test
    void createAllowsPropertyAdminToCreateWaiterRole() {
        Jwt propertyAdminJwt = Jwt.withTokenValue("owner-token")
                .header("alg", "none")
                .claim("sub", "owner1")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(tenant.hotelId(propertyAdminJwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(propertyAdminJwt)).thenReturn("PA-1");
        String roleId = "WTRTES01";
        when(ids.nextRoleId(HOTEL_ID, "WAITER")).thenReturn(roleId);
        Role savedRole = mock(Role.class);
        when(savedRole.getId()).thenReturn(roleId);
        when(savedRole.getName()).thenReturn("WAITER");
        when(roles.save(any(Role.class))).thenReturn(savedRole);

        RoleController.RoleDto result = controller.create(propertyAdminJwt,
                new RoleController.RoleRequest(" waiter "));

        assertEquals("WAITER", result.name());
        verify(roles).save(roleCaptor.capture());
        assertEquals("WAITER", roleCaptor.getValue().getName());
    }

    @Test
    void createAllowsPlatformAdminToCreateManagerRole() {
        Jwt platformAdminJwt = Jwt.withTokenValue("platform-token")
                .header("alg", "none")
                .subject("platform-admin")
                .claim("principal_type", "PLATFORM_ADMIN")
                .claim("roles", List.of("PLATFORM_ADMIN"))
                .build();
        when(tenant.hotelId(platformAdminJwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(platformAdminJwt)).thenReturn("PLATFORM_ADMIN:platform-admin");
        String roleId = "MGRTES01";
        when(ids.nextRoleId(HOTEL_ID, "MANAGER")).thenReturn(roleId);
        Role savedRole = mock(Role.class);
        when(savedRole.getId()).thenReturn(roleId);
        when(savedRole.getName()).thenReturn("MANAGER");
        when(roles.save(any(Role.class))).thenReturn(savedRole);

        RoleController.RoleDto result = controller.create(platformAdminJwt,
                new RoleController.RoleRequest(" manager "));

        assertEquals("MANAGER", result.name());
        verify(roles).save(roleCaptor.capture());
        assertEquals("MANAGER", roleCaptor.getValue().getName());
    }
}
