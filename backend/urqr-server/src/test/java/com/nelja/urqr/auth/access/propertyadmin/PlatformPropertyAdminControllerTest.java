package com.nelja.urqr.auth.access.propertyadmin;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.nelja.urqr.auth.audit.PlatformAuditService;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class PlatformPropertyAdminControllerTest {

    @Mock private PropertyAdminRepository admins;
    @Mock private JdbcTemplate jdbc;
    @Mock private PasswordEncoder encoder;
    @Mock private RedisAuthStateService authState;
    @Mock private PlatformAuditService platformAudit;
    @InjectMocks private PlatformPropertyAdminController controller;

    private static ResultSetExtractor<Integer> anyExistsExtractor() {
        return any();
    }

    private static ResultSetExtractor<String> anyStatusExtractor() {
        return any();
    }

    private void groupExists(String groupId) {
        when(jdbc.query(eq("SELECT 1 FROM hotel_group WHERE id = ?"),
                anyExistsExtractor(), eq(groupId)))
                .thenReturn(1);
    }

    private void groupStatus(String groupId, String status) {
        when(jdbc.query(eq("SELECT status FROM hotel_group WHERE id = ?"),
                anyStatusExtractor(), eq(groupId)))
                .thenReturn(status);
    }

    @Test
    void createRejectsSuspendedGroup() {
        groupExists("HG-SUSPENDED");
        groupStatus("HG-SUSPENDED", "SUSPENDED");

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () ->
                controller.create(null, "HG-SUSPENDED",
                        new PlatformPropertyAdminController.CreatePropertyAdminRequest(
                                "owner1", "Password@123", "Owner One", "owner@example.com")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void createRejectsMissingGroup() {
        when(jdbc.query(eq("SELECT 1 FROM hotel_group WHERE id = ?"),
                anyExistsExtractor(), eq("HG-NOPE")))
                .thenReturn(null);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () ->
                controller.create(null, "HG-NOPE",
                        new PlatformPropertyAdminController.CreatePropertyAdminRequest(
                                "owner1", "Password@123", "Owner One", "owner@example.com")));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void createRejectsShortPassword() {
        groupExists("HG-1");
        groupStatus("HG-1", "ACTIVE");

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () ->
                controller.create(null, "HG-1",
                        new PlatformPropertyAdminController.CreatePropertyAdminRequest(
                                "owner1", "short", "Owner One", "owner@example.com")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void createRejectsDuplicateUsername() {
        groupExists("HG-1");
        groupStatus("HG-1", "ACTIVE");
        when(admins.existsByUsernameIgnoreCase("owner1")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () ->
                controller.create(null, "HG-1",
                        new PlatformPropertyAdminController.CreatePropertyAdminRequest(
                                "owner1", "Password@123", "Owner One", "owner@example.com")));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void createSucceedsForActiveGroup() {
        groupExists("HG-1");
        groupStatus("HG-1", "ACTIVE");
        when(admins.existsByUsernameIgnoreCase("owner1")).thenReturn(false);
        when(encoder.encode("Password@123")).thenReturn("hashed");
        lenient().when(admins.saveAndFlush(any(PropertyAdmin.class))).thenAnswer(inv -> {
            PropertyAdmin a = inv.getArgument(0);
            return new PropertyAdmin("PA-100", a.getHotelGroupId(), a.getUsername(),
                    a.getPasswordHash(), a.getFullName(), a.getEmail(), a.getCreatedBy());
        });

        var result = controller.create(null, "HG-1",
                new PlatformPropertyAdminController.CreatePropertyAdminRequest(
                        "owner1", "Password@123", "Owner One", "owner@example.com"));

        assertEquals("PA-100", result.id());
        assertEquals("HG-1", result.hotelGroupId());
        assertEquals("owner1", result.username());
        assertEquals("ACTIVE", result.status());
        verify(platformAudit).record(null, "PLATFORM_ADMIN", "PROPERTY_ADMIN_CREATED", "PropertyAdmin",
                "PA-100", null, "HG-1:owner1");
    }

    @Test
    void statusChangeToSuspendedRevokesTokens() {
        groupExists("HG-1");
        PropertyAdmin admin = new PropertyAdmin("PA-1", "HG-1", "owner1",
                "hash", "Owner One", "owner@example.com", "platform_admin");
        when(admins.findByIdAndHotelGroupId("PA-1", "HG-1")).thenReturn(Optional.of(admin));

        var result = controller.updateStatus(null, "HG-1", "PA-1",
                new PlatformPropertyAdminController.StatusRequest("SUSPENDED"));

        assertEquals("SUSPENDED", result.status());
        verify(authState).revokePropertyAdminTokens("PA-1");
        verify(platformAudit).record(null, "PLATFORM_ADMIN", "PROPERTY_ADMIN_STATUS_CHANGED",
                "PropertyAdmin", "PA-1", "ACTIVE", "SUSPENDED");
    }

    @Test
    void passwordResetRevokesTokens() {
        groupExists("HG-1");
        PropertyAdmin admin = new PropertyAdmin("PA-1", "HG-1", "owner1",
                "hash", "Owner One", "owner@example.com", "platform_admin");
        when(admins.findByIdAndHotelGroupId("PA-1", "HG-1")).thenReturn(Optional.of(admin));

        var result = controller.resetPassword(null, "HG-1", "PA-1",
                new PlatformPropertyAdminController.ResetPasswordRequest("NewPassword@123"));

        assertEquals("ACTIVE", result.status());
        verify(authState).revokePropertyAdminTokens("PA-1");
        verify(platformAudit).record(null, "PLATFORM_ADMIN", "PROPERTY_ADMIN_PASSWORD_RESET",
                "PropertyAdmin", "PA-1", null, "revoked_all_sessions");
    }

    @Test
    void listReturnsAdminsForGroup() {
        groupExists("HG-1");
        when(admins.findByHotelGroupIdOrderByCreatedAtDescIdAsc("HG-1")).thenReturn(List.of(
                new PropertyAdmin("PA-1", "HG-1", "owner1", "hash", "Owner One", "owner@example.com", "platform_admin")));

        var result = controller.list("HG-1");

        assertEquals(1, result.size());
        assertEquals("PA-1", result.get(0).id());
    }
}
