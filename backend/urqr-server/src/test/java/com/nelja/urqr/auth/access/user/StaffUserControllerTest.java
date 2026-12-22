package com.nelja.urqr.auth.access.user;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class StaffUserControllerTest {

    private static final String HOTEL_ID = "HTL-TEST";

    @Mock private StaffUserRepository users;
    @Mock private RoleRepository roles;
    @Mock private CurrentHotel tenant;
    @Mock private PasswordEncoder encoder;
    @Mock private AuditService audit;
    @Mock private RedisAuthStateService authState;
    @Mock private BusinessIdGenerator ids;
    @InjectMocks private StaffUserController controller;

    @Test
    void propertyAdminCanCreateManagerRole() {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn("PA-1");
        Role managerRole = mock(Role.class);
        when(managerRole.getId()).thenReturn("ROLE-MGR");
        when(managerRole.getName()).thenReturn("MANAGER");
        when(roles.findByIdAndHotelId("ROLE-MGR", HOTEL_ID)).thenReturn(Optional.of(managerRole));
        when(users.existsByHotelIdAndUsernameIgnoreCase(HOTEL_ID, "mgr1@hotel.in")).thenReturn(false);
        when(encoder.encode("Pass@123")).thenReturn("hashed");
        when(ids.nextStaffId(HOTEL_ID, "MANAGER")).thenReturn("STF-MGR-1");
        lenient().when(users.saveAndFlush(any(StaffUser.class))).thenAnswer(inv -> inv.getArgument(0));

        var result = controller.create(jwt, new StaffUserController.CreateUser(
                "mgr1@hotel.in", "Pass@123", "ROLE-MGR"));

        assertEquals("MANAGER", result.role());
        assertEquals("STF-MGR-1", result.id());
    }

    @Test
    void managerCannotCreateManagerRole() {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .claim("principal_type", "MANAGER")
                .claim("uid", "MGR-1")
                .claim("hotel_id", HOTEL_ID)
                .build();
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        Role managerRole = mock(Role.class);
        when(managerRole.getName()).thenReturn("MANAGER");
        when(roles.findByIdAndHotelId("ROLE-MGR", HOTEL_ID)).thenReturn(Optional.of(managerRole));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () ->
                controller.create(jwt, new StaffUserController.CreateUser(
                        "mgr2", "Pass@123", "ROLE-MGR")));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
    }

    @Test
    void propertyAdminCanCreateCashierRole() {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn("PA-1");
        Role cashierRole = mock(Role.class);
        when(cashierRole.getId()).thenReturn("ROLE-CASH");
        when(cashierRole.getName()).thenReturn("CASHIER");
        when(roles.findByIdAndHotelId("ROLE-CASH", HOTEL_ID)).thenReturn(Optional.of(cashierRole));
        when(users.existsByHotelIdAndUsernameIgnoreCase(HOTEL_ID, "cash@hotel.in")).thenReturn(false);
        when(encoder.encode("Pass@123")).thenReturn("hashed");
        when(ids.nextStaffId(HOTEL_ID, "CASHIER")).thenReturn("STF-CASH");
        lenient().when(users.saveAndFlush(any(StaffUser.class))).thenAnswer(inv -> inv.getArgument(0));

        var result = controller.create(jwt, new StaffUserController.CreateUser(
                "cash@hotel.in", "Pass@123", "ROLE-CASH"));

        assertEquals("CASHIER", result.role());
        assertEquals("STF-CASH", result.id());
    }

    @Test
    void propertyAdminCanCreateCookRole() {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn("PA-1");
        Role cookRole = mock(Role.class);
        when(cookRole.getId()).thenReturn("ROLE-COOK");
        when(cookRole.getName()).thenReturn("COOK");
        when(roles.findByIdAndHotelId("ROLE-COOK", HOTEL_ID)).thenReturn(Optional.of(cookRole));
        when(users.existsByHotelIdAndUsernameIgnoreCase(HOTEL_ID, "cook@hotel.in")).thenReturn(false);
        when(encoder.encode("Pass@123")).thenReturn("hashed");
        when(ids.nextStaffId(HOTEL_ID, "COOK")).thenReturn("STF-COOK");
        lenient().when(users.saveAndFlush(any(StaffUser.class))).thenAnswer(inv -> inv.getArgument(0));

        var result = controller.create(jwt, new StaffUserController.CreateUser(
                "cook@hotel.in", "Pass@123", "ROLE-COOK"));

        assertEquals("COOK", result.role());
        assertEquals("STF-COOK", result.id());
    }

    @Test
    void propertyAdminCanCreateWaiterRole() {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn("PA-1");
        Role waiterRole = mock(Role.class);
        when(waiterRole.getId()).thenReturn("ROLE-WTR");
        when(waiterRole.getName()).thenReturn("WAITER");
        when(roles.findByIdAndHotelId("ROLE-WTR", HOTEL_ID)).thenReturn(Optional.of(waiterRole));
        when(users.existsByHotelIdAndUsernameIgnoreCase(HOTEL_ID, "waiter@hotel.in")).thenReturn(false);
        when(encoder.encode("Pass@123")).thenReturn("hashed");
        when(ids.nextStaffId(HOTEL_ID, "WAITER")).thenReturn("STF-WTR");
        lenient().when(users.saveAndFlush(any(StaffUser.class))).thenAnswer(inv -> inv.getArgument(0));

        var result = controller.create(jwt, new StaffUserController.CreateUser(
                "waiter@hotel.in", "Pass@123", "ROLE-WTR"));

        assertEquals("WAITER", result.role());
        assertEquals("STF-WTR", result.id());
    }

    @Test
    void propertyAdminCanCreateMultipleManagersForSameHotel() {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .claim("principal_type", "PROPERTY_ADMIN")
                .claim("uid", "PA-1")
                .claim("hotel_group_id", "HG-1")
                .build();
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn("PA-1");
        Role managerRole = mock(Role.class);
        when(managerRole.getId()).thenReturn("ROLE-MGR");
        when(managerRole.getName()).thenReturn("MANAGER");
        when(roles.findByIdAndHotelId("ROLE-MGR", HOTEL_ID)).thenReturn(Optional.of(managerRole));
        when(users.existsByHotelIdAndUsernameIgnoreCase(HOTEL_ID, "manager.one@hotel.in")).thenReturn(false);
        when(users.existsByHotelIdAndUsernameIgnoreCase(HOTEL_ID, "manager.two@hotel.in")).thenReturn(false);
        when(encoder.encode("Pass@123")).thenReturn("hashed");
        when(ids.nextStaffId(HOTEL_ID, "MANAGER")).thenReturn("STF-MGR-1", "STF-MGR-2");
        lenient().when(users.saveAndFlush(any(StaffUser.class))).thenAnswer(inv -> inv.getArgument(0));

        var first = controller.create(jwt, new StaffUserController.CreateUser(
                "manager.one@hotel.in", "Pass@123", "ROLE-MGR"));
        var second = controller.create(jwt, new StaffUserController.CreateUser(
                "manager.two@hotel.in", "Pass@123", "ROLE-MGR"));

        assertEquals("STF-MGR-1", first.id());
        assertEquals("STF-MGR-2", second.id());
        assertEquals("MANAGER", first.role());
        assertEquals("MANAGER", second.role());
    }

    @Test
    void platformAdminCanCreateManagerRole() {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .subject("platform-admin")
                .claim("principal_type", "PLATFORM_ADMIN")
                .claim("roles", java.util.List.of("PLATFORM_ADMIN"))
                .build();
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        when(tenant.userId(jwt)).thenReturn("PLATFORM_ADMIN:platform-admin");
        Role managerRole = mock(Role.class);
        when(managerRole.getId()).thenReturn("ROLE-MGR");
        when(managerRole.getName()).thenReturn("MANAGER");
        when(roles.findByIdAndHotelId("ROLE-MGR", HOTEL_ID)).thenReturn(Optional.of(managerRole));
        when(users.existsByHotelIdAndUsernameIgnoreCase(HOTEL_ID, "mgr@hotel.in")).thenReturn(false);
        when(encoder.encode("Pass@123")).thenReturn("hashed");
        when(ids.nextStaffId(HOTEL_ID, "MANAGER")).thenReturn("STF-MGR");
        lenient().when(users.saveAndFlush(any(StaffUser.class))).thenAnswer(inv -> inv.getArgument(0));

        var result = controller.create(jwt, new StaffUserController.CreateUser(
                "mgr@hotel.in", "Pass@123", "ROLE-MGR"));

        assertEquals("MANAGER", result.role());
        assertEquals("STF-MGR", result.id());
    }

    @Test
    void managerCanCreateCashierRole() {
        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .claim("principal_type", "MANAGER")
                .claim("uid", "MGR-1")
                .claim("hotel_id", HOTEL_ID)
                .build();
        when(tenant.hotelId(jwt)).thenReturn(HOTEL_ID);
        Role cashierRole = mock(Role.class);
        when(cashierRole.getId()).thenReturn("ROLE-CASH");
        when(cashierRole.getName()).thenReturn("CASHIER");
        when(roles.findByIdAndHotelId("ROLE-CASH", HOTEL_ID)).thenReturn(Optional.of(cashierRole));
        when(users.existsByHotelIdAndUsernameIgnoreCase(HOTEL_ID, "cash2")).thenReturn(false);
        when(encoder.encode("Pass@123")).thenReturn("hashed");
        when(ids.nextStaffId(HOTEL_ID, "CASHIER")).thenReturn("STF-CASH");
        when(users.saveAndFlush(any(StaffUser.class))).thenAnswer(inv -> inv.getArgument(0));

        var result = controller.create(jwt, new StaffUserController.CreateUser(
                "cash2", "Pass@123", "ROLE-CASH"));

        assertEquals("CASHIER", result.role());
        assertEquals("STF-CASH", result.id());
    }
}
