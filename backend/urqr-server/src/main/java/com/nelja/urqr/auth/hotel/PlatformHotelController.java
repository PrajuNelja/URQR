package com.nelja.urqr.auth.hotel;

import com.nelja.urqr.auth.access.role.Role;
import com.nelja.urqr.auth.access.role.RoleRepository;
import com.nelja.urqr.auth.access.user.StaffUser;
import com.nelja.urqr.auth.access.user.StaffUserRepository;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.hotel.dto.CreateHotelRequest;
import com.nelja.urqr.auth.hotel.dto.CreateHotelResponse;
import com.nelja.urqr.auth.hotel.dto.HotelResponse;
import com.nelja.urqr.auth.hotel.dto.HotelStatusRequest;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.HotelSummary;
import com.nelja.urqr.auth.hotel.dto.PlatformHotelDtos.RenewalConfirmation;
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import com.nelja.urqr.common.access.HotelEntitlementService;
import com.nelja.urqr.common.access.HotelEntitlementService.HotelEntitlements;
import com.nelja.urqr.common.access.HotelPackage;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Hotel provisioning and overview are restricted to the platform administrator. */
@RestController
@RequestMapping("/api/v1/platform/hotels")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PlatformHotelController {

    private static final List<String> DEFAULT_ROLES = List.of("MANAGER", "CASHIER", "COOK", "WAITER");

    private final HotelRepository hotels;
    private final RoleRepository roles;
    private final StaffUserRepository users;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final RedisAuthStateService authState;
    private final HotelRlsContext rlsContext;
    private final BusinessIdGenerator businessIds;
    private final JdbcTemplate jdbc;
    private final HotelEntitlementService entitlements;

    @org.springframework.beans.factory.annotation.Autowired
    public PlatformHotelController(HotelRepository hotels, RoleRepository roles, StaffUserRepository users,
            PasswordEncoder encoder, AuditService audit, RedisAuthStateService authState,
            HotelRlsContext rlsContext, BusinessIdGenerator businessIds, JdbcTemplate jdbc,
            HotelEntitlementService entitlements) {
        this.hotels = hotels;
        this.roles = roles;
        this.users = users;
        this.encoder = encoder;
        this.audit = audit;
        this.authState = authState;
        this.rlsContext = rlsContext;
        this.businessIds = businessIds;
        this.jdbc = jdbc;
        this.entitlements = entitlements;
    }

    public PlatformHotelController(HotelRepository hotels, RoleRepository roles, StaffUserRepository users,
            PasswordEncoder encoder, AuditService audit, RedisAuthStateService authState,
            HotelRlsContext rlsContext, BusinessIdGenerator businessIds, JdbcTemplate jdbc) {
        this(hotels, roles, users, encoder, audit, authState, rlsContext, businessIds, jdbc, null);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    @Operation(summary = "Atomically onboard a hotel and its default staff roles")
    public CreateHotelResponse create(@Valid @RequestBody CreateHotelRequest request) {
        rlsContext.allowPlatformAdministration();
        String hotelId = request.code().trim().toUpperCase(Locale.ROOT);
        String username = request.managerUsername().trim().toLowerCase(Locale.ROOT);
        if (hotels.existsById(hotelId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A hotel with this code already exists");
        }
        if (users.existsByUsernameIgnoreCase(username)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This email is already assigned to a staff login");
        }
        if (request.managerPassword().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Password must be at most 72 UTF-8 bytes for BCrypt");
        }

        try {
            Hotel hotel = hotels.saveAndFlush(Hotel.create(hotelId, request.name(), request.currency(),
                    request.timezone(), LocalTime.of(4, 0), Map.of()));

            Map<String, Role> roleByName = new LinkedHashMap<>();
            for (String roleName : DEFAULT_ROLES) {
                Role role = new Role(businessIds.nextRoleId(hotelId, roleName), hotelId, roleName);
                roleByName.put(roleName, role);
            }
            roles.saveAllAndFlush(roleByName.values());

            StaffUser manager = users.saveAndFlush(new StaffUser(
                    businessIds.nextStaffId(hotelId, "MANAGER"), hotelId, roleByName.get("MANAGER").getId(),
                    username, encoder.encode(request.managerPassword())));
            Map<String, String> roleIds = new LinkedHashMap<>();
            roleByName.forEach((name, role) -> roleIds.put(name, role.getId()));

            audit.recordSystem(hotelId, "PLATFORM_HOTEL_ONBOARDED", "Hotel", hotelId,
                    "name=" + hotel.getName() + ";manager=" + username);
            return new CreateHotelResponse(hotelId, manager.getId(), Map.copyOf(roleIds));
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Hotel code or manager username already exists", exception);
        } catch (IllegalArgumentException | java.time.DateTimeException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid hotel configuration", exception);
        }
    }

    @GetMapping
    @Transactional(readOnly = true)
    @Operation(summary = "Search hotels with active chair and today's order counts")
    public Page<HotelSummary> list(@RequestParam(required = false) String search,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        rlsContext.allowPlatformAdministration();
        String normalizedSearch = search == null || search.isBlank() ? "" : search.trim();
        String normalizedStatus = status == null || status.isBlank() ? "" : status.trim().toUpperCase(Locale.ROOT);
        if (!normalizedStatus.isEmpty() && !List.of("ACTIVE", "INACTIVE").contains(normalizedStatus)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported hotel status filter");
        }
        int boundedPage = Math.max(page, 0);
        int boundedSize = Math.max(1, Math.min(size, 100));
        PageRequest pageable = PageRequest.of(boundedPage, boundedSize, Sort.by(Sort.Direction.DESC, "createdAt"));
        Page<Hotel> result = hotels.searchHotels(normalizedSearch, normalizedStatus, pageable);
        List<Hotel> records = result.getContent();
        if (records.isEmpty()) return new PageImpl<>(List.of(), pageable, result.getTotalElements());

        String placeholders = String.join(",", java.util.Collections.nCopies(records.size(), "?"));
        Object[] hotelIds = records.stream().map(Hotel::getId).toArray();
        String countsSql = """
                WITH page_hotels AS MATERIALIZED (
                    SELECT id, timezone FROM hotel WHERE id IN (%s)
                ), active_chair_counts AS (
                    SELECT chair.hotel_id, count(*) AS active_chair_count
                      FROM dining_chair chair
                      JOIN page_hotels page ON page.id = chair.hotel_id
                     WHERE chair.active
                     GROUP BY chair.hotel_id
                ), today_order_counts AS (
                    SELECT page.id AS hotel_id, count(o.id) AS today_order_count
                      FROM page_hotels page
                      LEFT JOIN pos_order o
                        ON o.hotel_id = page.id
                       AND o.created_at >= (date_trunc('day', now() AT TIME ZONE page.timezone)
                                            AT TIME ZONE page.timezone)
                       AND o.created_at < ((date_trunc('day', now() AT TIME ZONE page.timezone)
                                            + interval '1 day') AT TIME ZONE page.timezone)
                     GROUP BY page.id
                )
                SELECT page.id,
                       COALESCE(chairs.active_chair_count, 0) AS active_chair_count,
                       COALESCE(orders.today_order_count, 0) AS today_order_count
                  FROM page_hotels page
                  LEFT JOIN active_chair_counts chairs ON chairs.hotel_id = page.id
                  LEFT JOIN today_order_counts orders ON orders.hotel_id = page.id
                """.formatted(placeholders);
        Map<String, Counts> counts = new LinkedHashMap<>();
        jdbc.query(countsSql, (org.springframework.jdbc.core.RowCallbackHandler) rs -> {
            counts.put(rs.getString("id"),
                    new Counts(rs.getLong("active_chair_count"), rs.getLong("today_order_count")));
        }, hotelIds);

        List<HotelSummary> content = records.stream().map(hotel -> {
            Counts hotelCounts = counts.getOrDefault(hotel.getId(), new Counts(0, 0));
            return new HotelSummary(hotel.getId(), hotel.getName(), hotel.getCurrencyCode(), hotel.getTimezone(),
                    hotel.getStatus(), hotel.getCreatedAt(), hotelCounts.activeChairs(), hotelCounts.todayOrders());
        }).toList();
        return new PageImpl<>(content, pageable, result.getTotalElements());
    }

    @PatchMapping("/{hotelId}/status")
    @Transactional
    @Operation(summary = "Activate or deactivate a hotel")
    public HotelResponse status(@PathVariable String hotelId, @Valid @RequestBody HotelStatusRequest request) {
        rlsContext.allowPlatformAdministration();
        Hotel hotel = hotels.findById(hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
        String previousStatus = hotel.getStatus();
        hotel.setStatus(request.active() ? "ACTIVE" : "INACTIVE");
        hotels.save(hotel);
        authState.invalidateHotelAuthorization(hotelId);
        if (!request.active()) authState.revokeHotelTokens(hotelId);
        if (request.active()) {
            int clearedNotices = clearSubscriptionNotices(hotelId);
            if (clearedNotices > 0) {
                audit.recordSystem(hotelId, "PLATFORM_HOTEL_SUBSCRIPTION_NOTICES_CLEARED", "Hotel", hotelId,
                        "reason=REACTIVATED;count=" + clearedNotices);
            }
        }
        audit.recordSystem(hotelId, "HOTEL_STATUS_CHANGED", "Hotel", hotelId,
                previousStatus + " -> " + hotel.getStatus());
        return HotelResponse.from(hotel);
    }

    @PostMapping("/{hotelId}/renewal-confirmation")
    @Transactional
    @Operation(summary = "Confirm an off-platform hotel renewal, restore access, and clear subscription notices")
    public RenewalConfirmation confirmRenewal(@PathVariable String hotelId) {
        rlsContext.allowPlatformAdministration();
        Hotel hotel = hotels.findById(hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
        String previousStatus = hotel.getStatus();
        hotel.setStatus("ACTIVE");
        hotels.save(hotel);

        int clearedNotices = clearSubscriptionNotices(hotelId);
        authState.invalidateHotelAuthorization(hotelId);
        audit.recordSystem(hotelId, "PLATFORM_HOTEL_RENEWAL_CONFIRMED", "Hotel", hotelId,
                previousStatus + " -> ACTIVE;clearedSubscriptionNotices=" + clearedNotices);
        return new RenewalConfirmation(hotelId, hotel.getStatus(), clearedNotices, Instant.now());
    }

    private int clearSubscriptionNotices(String hotelId) {
        return jdbc.update("""
                UPDATE platform_message_recipient recipient
                   SET resolved_at = clock_timestamp(), resolution_reason = 'RENEWED'
                  FROM platform_message message
                 WHERE message.id = recipient.message_id
                   AND recipient.hotel_id = ?
                   AND message.category = 'SUBSCRIPTION'
                   AND recipient.resolved_at IS NULL
                """, hotelId);
    }

    @GetMapping("/packages")
    @Operation(summary = "List available Nelja Tech URQR commercial packages")
    public List<PackageOption> listPackages() {
        return java.util.Arrays.stream(HotelPackage.values())
                .map(p -> new PackageOption(p.code(), p.displayName(), p.priceInr(), p.moduleNames()))
                .toList();
    }

    @GetMapping("/{hotelId}/package")
    @Transactional(readOnly = true)
    @Operation(summary = "Get the active commercial package and enabled modules for a hotel")
    public HotelPackageState getPackage(@PathVariable String hotelId) {
        rlsContext.allowPlatformAdministration();
        if (!hotels.existsById(hotelId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found");
        }
        HotelEntitlements e = entitlements != null ? entitlements.getEntitlements(hotelId)
                : new HotelEntitlements(HotelPackage.ALL_IN_ONE_FLAGSHIP.code(),
                        HotelPackage.ALL_IN_ONE_FLAGSHIP.displayName(),
                        HotelPackage.ALL_IN_ONE_FLAGSHIP.priceInr(),
                        HotelPackage.ALL_IN_ONE_FLAGSHIP.modules());
        return new HotelPackageState(hotelId, e.packageCode(), e.packageName(), e.packagePriceInr(), e.moduleNames());
    }

    @org.springframework.web.bind.annotation.PutMapping("/{hotelId}/package")
    @Transactional
    @Operation(summary = "Assign or upgrade a hotel's commercial package without downtime")
    public HotelPackageState updatePackage(@PathVariable String hotelId,
            @Valid @RequestBody PackageUpdateRequest request) {
        rlsContext.allowPlatformAdministration();
        HotelPackage pkg;
        try {
            pkg = HotelPackage.fromCode(request.packageCode());
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage());
        }
        if (entitlements == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Entitlement service unavailable");
        }
        java.util.Set<com.nelja.urqr.common.access.HotelModule> customModules = null;
        if (pkg == HotelPackage.CUSTOM && request.enabledModules() != null && !request.enabledModules().isEmpty()) {
            java.util.EnumSet<com.nelja.urqr.common.access.HotelModule> parsed =
                    java.util.EnumSet.noneOf(com.nelja.urqr.common.access.HotelModule.class);
            for (String rawMod : request.enabledModules()) {
                if (rawMod == null || rawMod.isBlank()) {
                    continue;
                }
                try {
                    parsed.add(com.nelja.urqr.common.access.HotelModule.valueOf(rawMod.trim().toUpperCase(java.util.Locale.ROOT)));
                } catch (IllegalArgumentException ex) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown module: " + rawMod);
                }
            }
            if (parsed.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Select at least one module for CUSTOM package");
            }
            customModules = parsed;
        }
        HotelEntitlements updated = entitlements.updatePackage(hotelId, pkg, customModules);
        audit.recordSystem(hotelId, "HOTEL_PACKAGE_CHANGED", "Hotel", hotelId,
                "packageCode=" + updated.packageCode() + ";priceInr=" + updated.packagePriceInr());
        return new HotelPackageState(hotelId, updated.packageCode(), updated.packageName(),
                updated.packagePriceInr(), updated.moduleNames());
    }

    public record PackageOption(String packageCode, String packageName, int priceInr, List<String> enabledModules) { }
    public record HotelPackageState(String hotelId, String packageCode, String packageName,
            int packagePriceInr, List<String> enabledModules) { }
    public record PackageUpdateRequest(
            @jakarta.validation.constraints.NotBlank String packageCode,
            List<String> enabledModules) { }

    private record Counts(long activeChairs, long todayOrders) { }
}
