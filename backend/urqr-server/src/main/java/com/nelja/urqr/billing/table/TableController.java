package com.nelja.urqr.billing.table;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/tables")
@SecurityRequirement(name = "bearerAuth")
public class TableController {

    private final TableService service;
    private final CurrentHotel currentHotel;

    public TableController(TableService service, CurrentHotel currentHotel) {
        this.service = service;
        this.currentHotel = currentHotel;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "List dining tables for the authenticated hotel")
    public List<TableService.TableResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return service.list(currentHotel.hotelId(jwt));
    }

    @GetMapping("/live")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "List active dining tables with their latest live order status",
            description = "Managers, cashiers, and waiters can read the active table floor for their authenticated hotel. "
                    + "Chair-level waiter status is also provided by GET /api/v1/chairs/live.")
    public List<TableService.LiveTableStatusDto> live(@AuthenticationPrincipal Jwt jwt) {
        return service.live(currentHotel.hotelId(jwt));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create a dining table and its customer QR URL")
    public TableService.TableResponse create(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateTableRequest request) {
        return service.create(currentHotel.hotelId(jwt),
                new TableService.CreateTableRequest(request.tableCode(), request.label()));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Activate or deactivate a dining table")
    public TableService.TableResponse setStatus(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @Valid @RequestBody StatusRequest request) {
        return service.setActive(currentHotel.hotelId(jwt), id, request.active());
    }

    @PostMapping("/{id}/rotate-qr")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Rotate a dining table QR token")
    public TableService.TableResponse rotateQr(@AuthenticationPrincipal Jwt jwt, @PathVariable String id) {
        return service.rotateQr(currentHotel.hotelId(jwt), id);
    }

    @GetMapping("/qr-batch")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Return printable customer QR paths for all hotel tables")
    public List<TableService.QrBatchItem> qrBatch(@AuthenticationPrincipal Jwt jwt) {
        return service.qrBatch(currentHotel.hotelId(jwt));
    }

    public record CreateTableRequest(
            @NotBlank @Size(max = 32) @Pattern(regexp = "[A-Za-z0-9][A-Za-z0-9_-]*") String tableCode,
            @NotBlank @Size(max = 64) String label) { }

    public record StatusRequest(@NotNull Boolean active) { }
}
