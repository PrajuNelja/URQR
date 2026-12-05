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
import com.nelja.urqr.auth.security.HotelRlsContext;
import com.nelja.urqr.auth.security.RedisAuthStateService;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.crypto.password.PasswordEncoder;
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

/** Hotel provisioning is restricted to the separately authenticated platform administrator. */
@RestController
@RequestMapping("/api/v1/platform/hotels")
@PreAuthorize("hasRole('PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
public class PlatformHotelController {
    private final HotelRepository hotels;
    private final RoleRepository roles;
    private final StaffUserRepository users;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final RedisAuthStateService authState;
    private final HotelRlsContext rlsContext;
    private final HotelIdGenerator hotelIdGenerator;
    private final BusinessIdGenerator businessIds;

    public PlatformHotelController(HotelRepository hotels, RoleRepository roles, StaffUserRepository users,
            PasswordEncoder encoder, AuditService audit, RedisAuthStateService authState,
            HotelRlsContext rlsContext, HotelIdGenerator hotelIdGenerator, BusinessIdGenerator businessIds) {
        this.hotels = hotels;
        this.roles = roles;
        this.users = users;
        this.encoder = encoder;
        this.audit = audit;
        this.authState = authState;
        this.rlsContext = rlsContext;
        this.hotelIdGenerator = hotelIdGenerator;
        this.businessIds = businessIds;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    @Operation(summary = "Create a hotel and its first Manager account")
    public CreateHotelResponse create(@Valid @RequestBody CreateHotelRequest request) {
        rlsContext.allowPlatformAdministration();
        String managerUsername = request.managerUsername().trim().toLowerCase(java.util.Locale.ROOT);
        if (users.existsByUsernameIgnoreCase(managerUsername)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This email is already assigned to a staff login");
        }

        String hotelId;
        try {
            hotelId = hotelIdGenerator.nextId(request.hotelName(), request.countryCode(), request.stateCode());
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, exception.getMessage(), exception);
        }
        Hotel hotel = hotels.save(Hotel.create(hotelId, request.hotelName(), request.currency(), request.timezone(),
                request.dayCutoff(), request.receiptDetails()));
        Role manager = roles.save(new Role(businessIds.nextRoleId(hotel.getId(), "MANAGER"), hotel.getId(), "MANAGER"));
        roles.save(new Role(businessIds.nextRoleId(hotel.getId(), "CASHIER"), hotel.getId(), "CASHIER"));
        StaffUser managerUser;
        try {
            managerUser = users.saveAndFlush(new StaffUser(businessIds.nextStaffId(hotel.getId(), "MANAGER"), hotel.getId(), manager.getId(),
                    managerUsername, encoder.encode(request.managerPassword())));
        } catch (DataIntegrityViolationException exception) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This email is already assigned to a staff login", exception);
        }
        audit.recordSystem(hotel.getId(), "HOTEL_PROVISIONED", "Hotel", hotel.getId(),
                "Platform administrator provisioned hotel and initial Manager");
        return new CreateHotelResponse(hotel.getId(), managerUser.getId(), managerUser.getUsername());
    }

    @GetMapping
    @Operation(summary = "List provisioned hotels")
    public Page<HotelResponse> list(@PageableDefault(size = 20) Pageable pageable) {
        int page = Math.max(0, pageable.getPageNumber());
        int size = Math.max(1, Math.min(pageable.getPageSize(), 100));
        Pageable bounded = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt"));
        return hotels.findAll(bounded).map(HotelResponse::from);
    }

    @PatchMapping("/{hotelId}/status")
    @Transactional
    @Operation(summary = "Activate or deactivate a hotel")
    public HotelResponse status(@PathVariable String hotelId, @Valid @RequestBody HotelStatusRequest request) {
        Hotel hotel = hotels.findById(hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Hotel not found"));
        String previousStatus = hotel.getStatus();
        hotel.setStatus(request.active() ? "ACTIVE" : "INACTIVE");
        hotels.save(hotel);
        authState.invalidateHotelAuthorization(hotelId);
        if (!request.active()) authState.revokeHotelTokens(hotelId);
        audit.recordSystem(hotelId, "HOTEL_STATUS_CHANGED", "Hotel", hotelId,
                previousStatus + " -> " + hotel.getStatus());
        return HotelResponse.from(hotel);
    }
}
