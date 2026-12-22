package com.nelja.urqr.auth.hotel;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.access.propertyadmin.PropertyAdmin;
import com.nelja.urqr.auth.access.propertyadmin.PropertyAdminRepository;
import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.audit.PlatformAuditService;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelOnboardingRequest;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.math.BigDecimal;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class PlatformHotelOnboardingServiceTest {

    @Mock private HotelRepository hotels;
    @Mock private RoleRepository roles;
    @Mock private PropertyAdminRepository propertyAdmins;
    @Mock private PasswordEncoder encoder;
    @Mock private JdbcTemplate jdbc;
    @Mock private HotelRlsContext rlsContext;
    @Mock private AuditService hotelAudit;
    @Mock private PlatformAuditService platformAudit;
    @Mock private BusinessIdGenerator businessIds;

    private PlatformHotelOnboardingService service;

    @BeforeEach
    void setUp() {
        service = new PlatformHotelOnboardingService(hotels, roles, propertyAdmins, encoder, jdbc,
                rlsContext, hotelAudit, platformAudit, businessIds);
    }

    private void stubHotelCreation() {
        when(hotels.saveAndFlush(any(Hotel.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(roles.save(any(Role.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(businessIds.nextRoleId(eq("HTLNEW01"), anyString()))
                .thenAnswer(invocation -> "ROLE-" + invocation.getArgument(1));
    }

    @Test
    void createsHotelGroupOwnerTaxDefaultsAndSupportedRolesAtomically() {
        stubHotelCreation();
        when(propertyAdmins.existsByUsernameIgnoreCase("owner@example.test")).thenReturn(false);
        when(propertyAdmins.saveAndFlush(any(PropertyAdmin.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));
        when(encoder.encode("OwnerPass123")).thenReturn("encoded-owner-password");

        var result = service.onboard(request(new PlatformHotelOnboardingRequest.Owner("NEW", "New Group",
                "owner@example.test", "OwnerPass123", "Hotel Owner", "owner@example.test", null)), "admin-1");

        assertEquals("HTLNEW01", result.hotelId());
        assertEquals("owner@example.test", result.propertyAdminUsername());
        assertEquals(4, result.roleIds().size());
        verify(jdbc).update(eq("INSERT INTO hotel_group (id, name, status) VALUES (?, ?, 'ACTIVE')"),
                anyString(), eq("New Group"));
        verify(jdbc).update(eq("UPDATE hotel SET hotel_group_id = ? WHERE id = ?"),
                eq(result.hotelGroupId()), eq("HTLNEW01"));
        verify(propertyAdmins).saveAndFlush(any(PropertyAdmin.class));
        verify(platformAudit).record(eq("HTLNEW01"), eq("admin-1"), eq("PLATFORM_HOTEL_ONBOARDED"),
                eq("Hotel"), eq("HTLNEW01"), eq(null), anyString());
    }

    @Test
    void addsHotelToSelectedActiveOwnersExistingGroupWithoutCreatingAnotherOwner() {
        stubHotelCreation();
        PropertyAdmin owner = new PropertyAdmin("PA-EXISTING", "HG-EXISTING", "existing-owner",
                "hash", "Existing Owner", null, "admin-1");
        when(propertyAdmins.findById("PA-EXISTING")).thenReturn(Optional.of(owner));
        when(jdbc.queryForObject("SELECT status FROM hotel_group WHERE id = ?", String.class,
                "HG-EXISTING")).thenReturn("ACTIVE");

        var result = service.onboard(request(new PlatformHotelOnboardingRequest.Owner("EXISTING", null,
                null, null, null, null, "PA-EXISTING")), "admin-1");

        assertEquals("HG-EXISTING", result.hotelGroupId());
        assertEquals("PA-EXISTING", result.propertyAdminId());
        assertEquals("existing-owner", result.propertyAdminUsername());
        verify(propertyAdmins, never()).saveAndFlush(any(PropertyAdmin.class));
        verify(jdbc, never()).update(eq("INSERT INTO hotel_group (id, name, status) VALUES (?, ?, 'ACTIVE')"),
                any(), any());
    }

    @Test
    void refusesHotelCreationForSuspendedOwnerGroup() {
        PropertyAdmin owner = new PropertyAdmin("PA-EXISTING", "HG-EXISTING", "existing-owner",
                "hash", "Existing Owner", null, "admin-1");
        when(propertyAdmins.findById("PA-EXISTING")).thenReturn(Optional.of(owner));
        when(jdbc.queryForObject("SELECT status FROM hotel_group WHERE id = ?", String.class,
                "HG-EXISTING")).thenReturn("SUSPENDED");

        assertThrows(ResponseStatusException.class, () -> service.onboard(request(
                new PlatformHotelOnboardingRequest.Owner("EXISTING", null, null, null, null, null,
                        "PA-EXISTING")), "admin-1"));
        verify(hotels, never()).saveAndFlush(any(Hotel.class));
    }

    private static PlatformHotelOnboardingRequest request(PlatformHotelOnboardingRequest.Owner owner) {
        return new PlatformHotelOnboardingRequest("New Hotel", "HTLNEW01", "Asia/Kolkata", "INR", owner,
                new PlatformHotelOnboardingRequest.InitialSettings(new BigDecimal("2.50"),
                        new BigDecimal("2.50"), BigDecimal.ZERO));
    }
}
