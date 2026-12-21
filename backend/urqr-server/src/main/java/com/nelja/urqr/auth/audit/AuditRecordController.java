package com.nelja.urqr.auth.audit;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import java.time.Instant;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/audit-records")
@PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
@SecurityRequirement(name = "bearerAuth")
@Transactional(readOnly = true)
public class AuditRecordController {

    private final AuditRecordRepository audit;
    private final CurrentHotel tenant;

    public AuditRecordController(AuditRecordRepository audit, CurrentHotel tenant) {
        this.audit = audit;
        this.tenant = tenant;
    }

    @GetMapping
    @Operation(summary = "Search audit records for the authenticated hotel")
    public Page<AuditController.AuditDto> list(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) String action,
            @RequestParam(required = false) String entityType,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        if (from != null && to != null && from.isAfter(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "'from' must be before or equal to 'to'");
        }
        Pageable pageable = PageRequest.of(Math.max(0, page), Math.max(1, Math.min(size, 100)));
        return audit.searchHotelRecords(tenant.hotelId(jwt), clean(action), clean(entityType), from, to, pageable)
                .map(AuditController.AuditDto::from);
    }

    private static String clean(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
