package com.nelja.urqr.auth.hotel;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.access.user.StaffUser;
import com.nelja.urqr.auth.access.user.StaffUserRepository;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.hotel.dto.CreateHotelRequest;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.time.LocalTime;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class PlatformHotelControllerTest {

    @Mock private HotelRepository hotels;
    @Mock private RoleRepository roles;
    @Mock private StaffUserRepository users;
    @Mock private PasswordEncoder encoder;
    @Mock private AuditService audit;
    @Mock private RedisAuthStateService authState;
    @Mock private HotelRlsContext rlsContext;
    @Mock private BusinessIdGenerator ids;
    @Mock private JdbcTemplate jdbc;

    private PlatformHotelController controller;

    @BeforeEach
    void setUp() {
        controller = new PlatformHotelController(hotels, roles, users, encoder, audit, authState,
                rlsContext, ids, jdbc);
    }

    @Test
    void onboardingCreatesHotelDefaultRolesManagerAndAuditAtomically() {
        when(hotels.existsById("NEWHTL001")).thenReturn(false);
        when(users.existsByUsernameIgnoreCase("manager@example.test")).thenReturn(false);
        when(hotels.saveAndFlush(any(Hotel.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(ids.nextRoleId("NEWHTL001", "MANAGER")).thenReturn("ROLE_MANAGER_001");
        when(ids.nextRoleId("NEWHTL001", "CASHIER")).thenReturn("ROLE_CASHIER_001");
        when(ids.nextRoleId("NEWHTL001", "COOK")).thenReturn("ROLE_COOK_001");
        when(ids.nextStaffId("NEWHTL001", "MANAGER")).thenReturn("MGRNEWHTL001");
        when(encoder.encode("Manager@123")).thenReturn("bcrypt-hash");
        when(users.saveAndFlush(any(StaffUser.class))).thenAnswer(invocation -> invocation.getArgument(0));

        var result = controller.create(new CreateHotelRequest("New Hotel", "newhtl001", "Asia/Kolkata", "INR",
                "manager@example.test", "Manager@123"));

        assertEquals("NEWHTL001", result.hotelId());
        assertEquals("MGRNEWHTL001", result.managerUserId());
        assertEquals(Set.of("MANAGER", "CASHIER", "COOK"), result.roleIds().keySet());
        assertEquals("ROLE_MANAGER_001", result.roleIds().get("MANAGER"));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Iterable<Role>> roleCaptor = ArgumentCaptor.forClass(Iterable.class);
        verify(roles).saveAllAndFlush(roleCaptor.capture());
        assertEquals(Set.of("MANAGER", "CASHIER", "COOK"),
                ((java.util.Collection<Role>) roleCaptor.getValue()).stream().map(Role::getName)
                        .collect(java.util.stream.Collectors.toSet()));
        ArgumentCaptor<StaffUser> managerCaptor = ArgumentCaptor.forClass(StaffUser.class);
        verify(users).saveAndFlush(managerCaptor.capture());
        assertEquals("bcrypt-hash", managerCaptor.getValue().getPasswordHash());
        verify(audit).recordSystem("NEWHTL001", "PLATFORM_HOTEL_ONBOARDED", "Hotel", "NEWHTL001",
                "name=New Hotel;manager=manager@example.test");
        verify(rlsContext).allowPlatformAdministration();
    }

    @Test
    void duplicateHotelCodeReturnsConflictBeforeProvisioning() {
        when(hotels.existsById("NEWHTL001")).thenReturn(true);

        ResponseStatusException exception = assertThrows(ResponseStatusException.class,
                () -> controller.create(new CreateHotelRequest("New Hotel", "newhtl001", "Asia/Kolkata", "INR",
                        "manager@example.test", "Manager@123")));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        verify(hotels, never()).saveAndFlush(any(Hotel.class));
        verify(roles, never()).saveAllAndFlush(any());
    }

    @Test
    void onboardingMethodHasSingleTransactionalBoundary() throws ReflectiveOperationException {
        assertEquals(true, PlatformHotelController.class.getMethod("create", CreateHotelRequest.class)
                .isAnnotationPresent(Transactional.class));
    }

    @Test
    void confirmingRenewalRestoresAnInactiveHotelAndClearsSubscriptionNotices() {
        Hotel hotel = Hotel.create("HOTEL001", "Hotel", "INR", "Asia/Kolkata", LocalTime.of(4, 0), Map.of());
        hotel.setStatus("INACTIVE");
        when(hotels.findById("HOTEL001")).thenReturn(Optional.of(hotel));
        when(hotels.save(any(Hotel.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(jdbc.update(anyString(), eq("HOTEL001"))).thenReturn(1);

        var result = controller.confirmRenewal("HOTEL001");

        assertEquals("HOTEL001", result.hotelId());
        assertEquals("ACTIVE", result.status());
        assertEquals(1, result.clearedSubscriptionNotices());
        verify(authState).invalidateHotelAuthorization("HOTEL001");
        verify(audit).recordSystem("HOTEL001", "PLATFORM_HOTEL_RENEWAL_CONFIRMED", "Hotel", "HOTEL001",
                "INACTIVE -> ACTIVE;clearedSubscriptionNotices=1");
    }
}
