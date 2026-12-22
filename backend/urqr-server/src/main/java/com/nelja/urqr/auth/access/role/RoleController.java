package com.nelja.urqr.auth.access.role;

import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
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
@RequestMapping("/api/v1/roles")
@PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
@Transactional
@SecurityRequirement(name = "bearerAuth")
public class RoleController {
    private final RoleRepository roles;
    private final CurrentHotel tenant;
    private final AuditService audit;
    private final RedisAuthStateService authState;
    private final BusinessIdGenerator ids;

    public RoleController(RoleRepository roles, CurrentHotel tenant, AuditService audit,
            RedisAuthStateService authState, BusinessIdGenerator ids) {
        this.roles = roles;
        this.tenant = tenant;
        this.audit = audit;
        this.authState = authState;
        this.ids = ids;
    }

    @PostMapping
    public RoleDto create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody RoleRequest request) {
        String name = HotelStaffRole.normalize(request.name());
        String principalType = jwt.getClaimAsString("principal_type");
        boolean canCreate;
        if ("PROPERTY_ADMIN".equals(principalType)) {
            canCreate = HotelStaffRole.propertyAdminCanCreateRole(name);
            if (!canCreate) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Property Owners can create MANAGER, CASHIER, COOK, or WAITER roles");
            }
        } else if ("PLATFORM_ADMIN".equals(principalType)) {
            canCreate = HotelStaffRole.supports(name);
            if (!canCreate) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Unsupported hotel staff role");
            }
        } else {
            canCreate = HotelStaffRole.managerCanCreateRole(name);
            if (!canCreate) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Managers can only create CASHIER, COOK, or WAITER roles");
            }
        }
        String hotelId = tenant.hotelId(jwt);
        Role existing = roles.findByHotelIdAndName(hotelId, name).orElse(null);
        if (existing != null) return dto(existing);
        Role role;
        try {
            role = roles.save(new Role(ids.nextRoleId(hotelId, name), hotelId, name));
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Role already exists in this hotel");
        }
        audit.record(hotelId, tenant.userId(jwt), "ROLE_CREATED", "Role", role.getId(), null, role.getName());
        return dto(role);
    }

    @GetMapping
    public List<RoleDto> list(@AuthenticationPrincipal Jwt jwt) {
        return roles.findAllByHotelIdOrderByName(tenant.hotelId(jwt)).stream()
                .map(RoleController::dto)
                .toList();
    }

    @PatchMapping("/{id}")
    public RoleDto rename(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @Valid @RequestBody RoleRequest request) {
        String hotelId = tenant.hotelId(jwt);
        Role role = roles.findByIdAndHotelId(id, hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Role not found"));
        String previousName = role.getName();
        if (HotelStaffRole.supports(previousName)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Supported staff roles cannot be renamed");
        }
        String name = HotelStaffRole.normalize(request.name());
        if (!HotelStaffRole.managerCreatedRole(name)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Custom roles can only be renamed to COOK or WAITER");
        }
        if (!name.equals(previousName) && roles.existsByHotelIdAndName(hotelId, name)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Role already exists in this hotel");
        }
        role.rename(name);
        try {
            roles.save(role);
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Role already exists in this hotel");
        }
        authState.invalidateHotelAuthorization(hotelId);
        audit.record(hotelId, tenant.userId(jwt), "ROLE_RENAMED", "Role", id, previousName, role.getName());
        return dto(role);
    }

    private static RoleDto dto(Role role) {
        return new RoleDto(role.getId(), role.getName());
    }

    public record RoleRequest(@NotBlank @Size(max = 50) String name) { }
    public record RoleDto(String id, String name) { }
}
