package com.nelja.urqr.auth.hotel;

import com.nelja.urqr.auth.access.propertyadmin.PropertyAdmin;
import com.nelja.urqr.auth.access.propertyadmin.PropertyAdminRepository;
import com.nelja.urqr.auth.access.role.HotelStaffRole;
import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.audit.PlatformAuditService;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelOnboardingRequest;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** Atomically creates the hotel, its owner/group relationship, and supported staff roles. */
@Service
public class PlatformHotelOnboardingService {

    private static final List<String> DEFAULT_ROLES = List.of("MANAGER", "CASHIER", "COOK", "WAITER");

    private final HotelRepository hotels;
    private final RoleRepository roles;
    private final PropertyAdminRepository propertyAdmins;
    private final PasswordEncoder encoder;
    private final JdbcTemplate jdbc;
    private final HotelRlsContext rlsContext;
    private final AuditService hotelAudit;
    private final PlatformAuditService platformAudit;
    private final BusinessIdGenerator businessIds;

    public PlatformHotelOnboardingService(HotelRepository hotels, RoleRepository roles,
            PropertyAdminRepository propertyAdmins, PasswordEncoder encoder, JdbcTemplate jdbc,
            HotelRlsContext rlsContext, AuditService hotelAudit, PlatformAuditService platformAudit,
            BusinessIdGenerator businessIds) {
        this.hotels = hotels;
        this.roles = roles;
        this.propertyAdmins = propertyAdmins;
        this.encoder = encoder;
        this.jdbc = jdbc;
        this.rlsContext = rlsContext;
        this.hotelAudit = hotelAudit;
        this.platformAudit = platformAudit;
        this.businessIds = businessIds;
    }

    @Transactional
    public OnboardingResult onboard(PlatformHotelOnboardingRequest request, String requestedActorId) {
        rlsContext.allowPlatformAdministration();
        String hotelName = request.name().trim();
        String hotelId = request.code().trim().toUpperCase(Locale.ROOT);
        String actorId = requestedActorId == null || requestedActorId.isBlank()
                ? "PLATFORM_ADMIN" : requestedActorId;
        if (hotels.existsById(hotelId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A hotel with this code already exists");
        }
        var initialSettings = request.initialSettings();
        validateTaxRates(initialSettings.cgstRate(), initialSettings.sgstRate(), initialSettings.vatRate());

        OwnerResolution owner = resolveOwner(request.owner(), hotelName, actorId);
        try {
            Map<String, Object> settings = Map.of(
                    "cgstRate", initialSettings.cgstRate(),
                    "sgstRate", initialSettings.sgstRate(),
                    "vatRate", initialSettings.vatRate());
            Hotel hotel = hotels.saveAndFlush(Hotel.create(hotelId, hotelName, request.currency(),
                    request.timezone(), LocalTime.of(4, 0), settings));
            jdbc.update("UPDATE hotel SET hotel_group_id = ? WHERE id = ?", owner.hotelGroupId(), hotelId);

            Map<String, String> roleIds = new LinkedHashMap<>();
            for (String roleName : DEFAULT_ROLES) {
                Role role = new Role(businessIds.nextRoleId(hotelId, roleName), hotelId, roleName);
                roles.save(role);
                roleIds.put(roleName, role.getId());
            }

            hotelAudit.recordSystem(hotelId, "PLATFORM_HOTEL_ONBOARDED", "Hotel", hotelId,
                    "name=" + hotel.getName() + ";propertyAdmin=" + owner.username());
            platformAudit.record(hotelId, actorId, "PLATFORM_HOTEL_ONBOARDED", "Hotel", hotelId,
                    null, "group=" + owner.hotelGroupId() + ";propertyAdmin=" + owner.propertyAdminId());
            return new OnboardingResult(hotelId, owner.hotelGroupId(), owner.propertyAdminId(),
                    owner.username(), Map.copyOf(roleIds));
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Hotel code, hotel group, or Property Admin username already exists", exception);
        } catch (IllegalArgumentException | java.time.DateTimeException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid hotel configuration", exception);
        }
    }

    private OwnerResolution resolveOwner(PlatformHotelOnboardingRequest.Owner owner,
            String hotelName, String actorId) {
        String mode = owner.mode().trim().toUpperCase(Locale.ROOT);
        if ("EXISTING".equals(mode)) {
            if (owner.propertyAdminId() == null || owner.propertyAdminId().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Select an existing Property Admin");
            }
            PropertyAdmin admin = propertyAdmins.findById(owner.propertyAdminId().trim())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                            "Property Admin not found"));
            if (!admin.isActive()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "The selected Property Admin is suspended");
            }
            requireActiveGroup(admin.getHotelGroupId());
            return new OwnerResolution(admin.getHotelGroupId(), admin.getId(), admin.getUsername());
        }
        if (!"NEW".equals(mode)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Owner mode must be NEW or EXISTING");
        }

        String username = owner.username() == null ? "" : owner.username().trim().toLowerCase(Locale.ROOT);
        String password = owner.password() == null ? "" : owner.password();
        if (username.isBlank() || username.length() > 80) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Property Admin username must contain 1 to 80 characters");
        }
        if (password.length() < 8 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Property Admin password must be at least 8 characters and at most 72 UTF-8 bytes");
        }
        if (propertyAdmins.existsByUsernameIgnoreCase(username)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Property Admin username is already in use");
        }

        String groupName = owner.groupName() == null || owner.groupName().isBlank()
                ? hotelName : owner.groupName().trim();
        if (groupName.length() > 120) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Hotel group name must be at most 120 characters");
        }
        String groupId = "HG-" + UUID.randomUUID();
        String adminId = "PA-" + UUID.randomUUID();
        jdbc.update("INSERT INTO hotel_group (id, name, status) VALUES (?, ?, 'ACTIVE')", groupId, groupName);
        PropertyAdmin admin;
        try {
            admin = propertyAdmins.saveAndFlush(new PropertyAdmin(adminId, groupId, username,
                    encoder.encode(password), owner.fullName(), owner.email(), actorId));
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Property Admin username is already in use", exception);
        }
        platformAudit.record(null, actorId, "HOTEL_GROUP_CREATED", "HotelGroup", groupId, null, groupName);
        platformAudit.record(null, actorId, "PROPERTY_ADMIN_CREATED", "PropertyAdmin", admin.getId(), null,
                groupId + ":" + admin.getUsername());
        return new OwnerResolution(groupId, admin.getId(), admin.getUsername());
    }

    private void requireActiveGroup(String groupId) {
        String status;
        try {
            status = jdbc.queryForObject("SELECT status FROM hotel_group WHERE id = ?",
                    String.class, groupId);
        } catch (org.springframework.dao.EmptyResultDataAccessException exception) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Property Admin hotel group not found");
        }
        if (!"ACTIVE".equals(status)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Cannot add a hotel to a suspended Property Admin group");
        }
    }

    private static void validateTaxRates(BigDecimal cgst, BigDecimal sgst, BigDecimal vat) {
        if (cgst.add(sgst).signum() > 0 && vat.signum() > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "GST (CGST/SGST) and VAT cannot both be non-zero");
        }
    }

    private record OwnerResolution(String hotelGroupId, String propertyAdminId, String username) { }

    public record OnboardingResult(String hotelId, String hotelGroupId, String propertyAdminId,
            String propertyAdminUsername, Map<String, String> roleIds) { }
}
