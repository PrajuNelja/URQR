package com.nelja.urqr.auth.access.propertyadmin;

import com.nelja.urqr.auth.audit.PlatformAuditService;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Platform-admin endpoints to provision and manage multi-hotel owners (PROPERTY_ADMIN). */
@RestController
@RequestMapping("/api/v1/platform/hotel-groups/{groupId}/admins")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@Transactional
@SecurityRequirement(name = "bearerAuth")
public class PlatformPropertyAdminController {

    private final PropertyAdminRepository admins;
    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;
    private final RedisAuthStateService authState;
    private final PlatformAuditService platformAudit;

    public PlatformPropertyAdminController(
            PropertyAdminRepository admins,
            JdbcTemplate jdbc,
            PasswordEncoder encoder,
            RedisAuthStateService authState,
            PlatformAuditService platformAudit) {
        this.admins = admins;
        this.jdbc = jdbc;
        this.encoder = encoder;
        this.authState = authState;
        this.platformAudit = platformAudit;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create a PROPERTY_ADMIN owner account for a hotel group")
    public PropertyAdminDto create(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String groupId,
            @Valid @RequestBody CreatePropertyAdminRequest request) {
        requireGroupExists(groupId);
        requireGroupActive(groupId);
        if (request.password().length() < 8) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be at least 8 characters");
        }
        String username = request.username().trim().toLowerCase(Locale.ROOT);
        if (admins.existsByUsernameIgnoreCase(username)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Username is already in use");
        }
        String actorId = actorId(jwt);
        PropertyAdmin created;
        try {
            created = admins.saveAndFlush(new PropertyAdmin(
                    "PA-" + UUID.randomUUID(),
                    groupId,
                    username,
                    encoder.encode(request.password()),
                    request.fullName(),
                    request.email(),
                    actorId));
        } catch (DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Username is already in use", ex);
        }
        platformAudit.record(null, actorId, "PROPERTY_ADMIN_CREATED", "PropertyAdmin",
                created.getId(), null, groupId + ":" + created.getUsername());
        return dto(created);
    }

    @GetMapping
    @Transactional(readOnly = true)
    @Operation(summary = "List PROPERTY_ADMIN accounts assigned to a hotel group")
    public List<PropertyAdminDto> list(@PathVariable String groupId) {
        requireGroupExists(groupId);
        return admins.findByHotelGroupIdOrderByCreatedAtDescIdAsc(groupId).stream()
                .map(PlatformPropertyAdminController::dto)
                .toList();
    }

    @PatchMapping("/{adminId}/status")
    @Operation(summary = "Activate or suspend a PROPERTY_ADMIN account")
    public PropertyAdminDto updateStatus(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String groupId,
            @PathVariable String adminId,
            @Valid @RequestBody StatusRequest request) {
        requireGroupExists(groupId);
        PropertyAdmin admin = admins.findByIdAndHotelGroupId(adminId, groupId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Property admin not found"));
        String nextStatus = request.status().trim().toUpperCase(Locale.ROOT);
        String previous = admin.getStatus();
        if (!previous.equals(nextStatus)) {
            admin.setStatus(nextStatus);
            admins.save(admin);
            if ("SUSPENDED".equals(nextStatus)) {
                authState.revokePropertyAdminTokens(admin.getId());
            }
            platformAudit.record(null, actorId(jwt), "PROPERTY_ADMIN_STATUS_CHANGED",
                    "PropertyAdmin", admin.getId(), previous, nextStatus);
        }
        return dto(admin);
    }

    @PatchMapping("/{adminId}/password")
    @Operation(summary = "Reset a PROPERTY_ADMIN password and revoke active sessions")
    public PropertyAdminDto resetPassword(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String groupId,
            @PathVariable String adminId,
            @Valid @RequestBody ResetPasswordRequest request) {
        requireGroupExists(groupId);
        if (request.password().length() < 8) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be at least 8 characters");
        }
        PropertyAdmin admin = admins.findByIdAndHotelGroupId(adminId, groupId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Property admin not found"));
        admin.setPasswordHash(encoder.encode(request.password()));
        admins.save(admin);
        authState.revokePropertyAdminTokens(admin.getId());
        platformAudit.record(null, actorId(jwt), "PROPERTY_ADMIN_PASSWORD_RESET",
                "PropertyAdmin", admin.getId(), null, "revoked_all_sessions");
        return dto(admin);
    }

    private void requireGroupExists(String groupId) {
        Integer found = jdbc.query("SELECT 1 FROM hotel_group WHERE id = ?",
                rs -> rs.next() ? 1 : null, groupId);
        if (found == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel group not found");
        }
    }

    private void requireGroupActive(String groupId) {
        String status = jdbc.query(
                "SELECT status FROM hotel_group WHERE id = ?",
                rs -> rs.next() ? rs.getString(1) : null,
                groupId);
        if (!"ACTIVE".equals(status)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Cannot create property admin in a suspended hotel group");
        }
    }

    private static String actorId(Jwt jwt) {
        return jwt == null || jwt.getSubject() == null ? "PLATFORM_ADMIN" : jwt.getSubject();
    }

    private static PropertyAdminDto dto(PropertyAdmin admin) {
        return new PropertyAdminDto(
                admin.getId(),
                admin.getHotelGroupId(),
                admin.getUsername(),
                admin.getFullName(),
                admin.getEmail(),
                admin.getStatus(),
                admin.getCreatedAt(),
                admin.getUpdatedAt());
    }

    public record CreatePropertyAdminRequest(
            @NotBlank @Size(max = 80) String username,
            @NotBlank String password,
            @Size(max = 120) String fullName,
            @Email @Size(max = 254) String email) { }

    public record StatusRequest(
            @NotBlank @Pattern(regexp = "ACTIVE|SUSPENDED") String status) { }

    public record ResetPasswordRequest(@NotBlank String password) { }

    public record PropertyAdminDto(
            String id,
            String hotelGroupId,
            String username,
            String fullName,
            String email,
            String status,
            Instant createdAt,
            Instant updatedAt) { }
}
