package com.nelja.urqr.auth.access.user;

import com.nelja.urqr.auth.access.role.HotelStaffRole;
import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import com.nelja.urqr.common.access.SaasCapacityGuard;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.dao.DataIntegrityViolationException;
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
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/users")
@PreAuthorize("hasAnyRole('MANAGER', 'PROPERTY_ADMIN', 'PLATFORM_ADMIN')")
@Transactional
@SecurityRequirement(name = "bearerAuth")
public class StaffUserController {
    private static final Set<String> KITCHEN_STATIONS = Set.of("ALL", "HOT_KITCHEN", "GRILL", "BEVERAGES", "DESSERTS");
    private final StaffUserRepository users;
    private final RoleRepository roles;
    private final CurrentHotel tenant;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final RedisAuthStateService authState;
    private final BusinessIdGenerator ids;
    private final com.nelja.urqr.common.access.HotelKitchenStationService stationService;
    private final SaasCapacityGuard saasCapacity;

    public StaffUserController(StaffUserRepository users, RoleRepository roles, CurrentHotel tenant,
            PasswordEncoder encoder, AuditService audit, RedisAuthStateService authState, BusinessIdGenerator ids) {
        this(users, roles, tenant, encoder, audit, authState, ids, null, null);
    }

    public StaffUserController(StaffUserRepository users, RoleRepository roles, CurrentHotel tenant,
            PasswordEncoder encoder, AuditService audit, RedisAuthStateService authState, BusinessIdGenerator ids,
            com.nelja.urqr.common.access.HotelKitchenStationService stationService) {
        this(users, roles, tenant, encoder, audit, authState, ids, stationService, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public StaffUserController(StaffUserRepository users, RoleRepository roles, CurrentHotel tenant,
            PasswordEncoder encoder, AuditService audit, RedisAuthStateService authState, BusinessIdGenerator ids,
            com.nelja.urqr.common.access.HotelKitchenStationService stationService, SaasCapacityGuard saasCapacity) {
        this.users = users;
        this.roles = roles;
        this.tenant = tenant;
        this.encoder = encoder;
        this.audit = audit;
        this.authState = authState;
        this.ids = ids;
        this.stationService = stationService;
        this.saasCapacity = saasCapacity;
    }

    @PostMapping
    @org.springframework.web.bind.annotation.ResponseStatus(HttpStatus.CREATED)
    public UserDto create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateUser request) {
        String hotelId = tenant.hotelId(jwt);
        Role role = requestedRole(request.roleId(), hotelId);
        checkCanCreateRole(jwt, role);
        if (saasCapacity != null) saasCapacity.assertCanAddStaff(hotelId, role.getName(), 1);
        if (request.password().length() < 8) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be at least 8 characters");
        }
        String username = request.username().trim().toLowerCase(java.util.Locale.ROOT);
        if (users.existsByHotelIdAndUsernameIgnoreCase(hotelId, username)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email is already used by a staff account");
        }

        StaffUser user;
        try {
            user = new StaffUser(ids.nextStaffId(hotelId, role.getName()), hotelId, role.getId(), username,
                    encoder.encode(request.password()));
            user.setKitchenStation(station(hotelId, request.kitchenStation(), role.getName()));
            user = users.saveAndFlush(user);
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Email is already used by a hotel staff account", exception);
        }
        audit.record(hotelId, tenant.userId(jwt), "USER_CREATED", "User", user.getId().toString(), null,
                user.getUsername());
        return dto(user, role);
    }

    @GetMapping
    public List<UserDto> list(@AuthenticationPrincipal Jwt jwt) {
        String hotelId = tenant.hotelId(jwt);
        Map<String, Role> roleById = new HashMap<>();
        roles.findAllByHotelIdOrderByName(hotelId).forEach(role -> roleById.put(role.getId(), role));
        return users.findAllByHotelIdOrderByUsername(hotelId).stream()
                .map(user -> dto(user, Optional.ofNullable(roleById.get(user.getRoleId()))
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT,
                                "User role is not configured"))))
                .toList();
    }

    @GetMapping("/{id}")
    public UserDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable String id) {
        String hotelId = tenant.hotelId(jwt);
        StaffUser user = findUser(id, hotelId);
        return dto(user, findRole(user.getRoleId(), hotelId));
    }

    @PatchMapping("/{id}")
    public UserDto update(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @Valid @RequestBody UpdateUser request) {
        String hotelId = tenant.hotelId(jwt);
        StaffUser user = findUser(id, hotelId);
        Role previousRole = findRole(user.getRoleId(), hotelId);
        Role nextRole = request.roleId() == null ? previousRole : requestedRole(request.roleId(), hotelId);
        if (request.roleId() != null) {
            checkCanCreateRole(jwt, nextRole);
            if (user.isActive()
                    && (HotelStaffRole.MANAGER.name().equals(previousRole.getName())
                            != HotelStaffRole.MANAGER.name().equals(nextRole.getName()))
                    && saasCapacity != null) {
                saasCapacity.assertCanAddStaff(hotelId, nextRole.getName(), 1);
            }
        }

        if (!previousRole.getId().equals(nextRole.getId())
                && HotelStaffRole.MANAGER.name().equals(previousRole.getName())
                && users.countByHotelIdAndRoleIdAndStatus(hotelId, previousRole.getId(), "ACTIVE") <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The last active manager cannot be reassigned");
        }
        if (request.roleId() != null) {
            user.setRoleId(nextRole.getId());
        }
        if (request.kitchenStation() != null) {
            user.setKitchenStation(station(hotelId, request.kitchenStation(), nextRole.getName()));
        } else if (!HotelStaffRole.COOK.name().equals(nextRole.getName())) {
            user.setKitchenStation("ALL");
        }
        boolean passwordChanged = request.password() != null && !request.password().isBlank();
        if (request.password() != null && !request.password().isBlank()) {
            if (request.password().length() < 8) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password must be at least 8 characters");
            }
            user.setPasswordHash(encoder.encode(request.password()));
        }

        users.save(user);
        authState.invalidateStaffAuthorization(hotelId, user.getId());
        if (passwordChanged) authState.revokeStaffTokens(hotelId, user.getId());
        audit.record(hotelId, tenant.userId(jwt), "USER_UPDATED", "User", id.toString(),
                "role=" + previousRole.getName(), "role=" + nextRole.getName());
        return dto(user, nextRole);
    }

    @PatchMapping("/{id}/status")
    public UserDto status(@AuthenticationPrincipal Jwt jwt, @PathVariable String id, @RequestBody Status request) {
        String hotelId = tenant.hotelId(jwt);
        StaffUser user = findUser(id, hotelId);
        Role role = findRole(user.getRoleId(), hotelId);
        String principalType = jwt.getClaimAsString("principal_type");
        boolean isAdmin = "PROPERTY_ADMIN".equals(principalType) || "PLATFORM_ADMIN".equals(principalType);
        if (!isAdmin && HotelStaffRole.MANAGER.name().equals(role.getName())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Managers cannot activate or suspend Manager accounts");
        }
        if (!request.active() && user.isActive() && HotelStaffRole.MANAGER.name().equals(role.getName())
                && users.countByHotelIdAndRoleIdAndStatus(hotelId, role.getId(), "ACTIVE") <= 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The last active manager cannot be deactivated");
        }

        String oldStatus = user.getStatus();
        boolean active = request.isActive();
        if (active && !user.isActive() && saasCapacity != null) {
            saasCapacity.assertCanAddStaff(hotelId, role.getName(), 1);
        }
        user.setStatus(active ? "ACTIVE" : "SUSPENDED");
        users.save(user);
        authState.invalidateStaffAuthorization(hotelId, user.getId());
        if (!active) authState.revokeStaffTokens(hotelId, user.getId());
        audit.record(hotelId, tenant.userId(jwt), "USER_STATUS_CHANGED", "User", id.toString(), oldStatus,
                user.getStatus());
        return dto(user, role);
    }

    private StaffUser findUser(String id, String hotelId) {
        return users.findByIdAndHotelId(id, hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
    }

    private Role requestedRole(String id, String hotelId) {
        Role role = findRole(id, hotelId);
        if (!HotelStaffRole.supports(role.getName())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported hotel staff role");
        }
        return role;
    }

    private Role findRole(String id, String hotelId) {
        return roles.findByIdAndHotelId(id, hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Role not found in this hotel"));
    }

    private void checkCanCreateRole(Jwt jwt, Role role) {
        String principalType = jwt.getClaimAsString("principal_type");
        String roleName = role.getName();
        if ("PROPERTY_ADMIN".equals(principalType)) {
            if (!HotelStaffRole.propertyAdminCanCreateRole(roleName)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Property Owner cannot assign unsupported role '" + roleName + "'");
            }
        } else if ("PLATFORM_ADMIN".equals(principalType)) {
            if (!HotelStaffRole.supports(roleName)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Platform Admin cannot assign unsupported role '" + roleName + "'");
            }
        } else if (!HotelStaffRole.managerCanCreateRole(roleName)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Manager cannot create or assign the role '" + roleName + "'");
        }
    }

    private String station(String hotelId, String requested, String roleName) {
        String station;
        if (stationService != null) {
            station = stationService.requireValidStation(hotelId, requested, false);
        } else {
            station = requested == null || requested.isBlank()
                    ? "ALL" : requested.trim().toUpperCase(java.util.Locale.ROOT);
            if (!KITCHEN_STATIONS.contains(station)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported kitchen station");
            }
        }
        if (!HotelStaffRole.COOK.name().equals(roleName) && !"ALL".equals(station)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only cooks can be assigned to a kitchen station");
        }
        return station;
    }

    private static UserDto dto(StaffUser user, Role role) {
        return new UserDto(user.getId(), user.getUsername(), user.getStatus(), role.getId(), role.getName(),
                user.getKitchenStation(), user.getCreatedAt());
    }

    public record CreateUser(@NotBlank @jakarta.validation.constraints.Email @Size(max = 254) String username,
            @NotBlank String password,
            @NotNull String roleId, String kitchenStation) {
        public CreateUser(String username, String password, String roleId) {
            this(username, password, roleId, "ALL");
        }
    }
    public record UpdateUser(String roleId, String password, String kitchenStation) {
        public UpdateUser(String roleId, String password) { this(roleId, password, null); }
    }
    public record Status(Boolean active, String status) {
        public Status(Boolean active) { this(active, null); }
        public boolean isActive() {
            if (active != null) return active;
            if (status != null && "ACTIVE".equalsIgnoreCase(status.trim())) return true;
            if (status != null && "SUSPENDED".equalsIgnoreCase(status.trim())) return false;
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Provide active or a status of ACTIVE or SUSPENDED");
        }
    }
    public record UserDto(String id, String username, String status, String roleId, String role,
            String kitchenStation, Instant createdAt) { }
}
