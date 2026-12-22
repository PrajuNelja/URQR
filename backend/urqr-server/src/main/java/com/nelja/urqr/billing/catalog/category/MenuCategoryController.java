package com.nelja.urqr.billing.catalog.category;

import com.nelja.urqr.billing.catalog.item.MenuCatalogCache;
import com.nelja.urqr.billing.catalog.item.MenuItemRepository;
import com.nelja.urqr.billing.outbox.OutboxWriter;
import com.nelja.urqr.auth.audit.AuditService;
import com.nelja.urqr.auth.security.CurrentHotel;
import com.nelja.urqr.common.id.BusinessIdGenerator;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/menu/categories")
@Transactional
@SecurityRequirement(name = "bearerAuth")
public class MenuCategoryController {
    private final MenuCategoryRepository categories;
    private final CurrentHotel tenant;
    private final AuditService audit;
    private final MenuCatalogCache catalog;
    private final MenuItemRepository items;
    private final OutboxWriter outbox;
    private final BusinessIdGenerator ids;

    public MenuCategoryController(MenuCategoryRepository categories, CurrentHotel tenant,
            AuditService audit, MenuCatalogCache catalog, MenuItemRepository items, OutboxWriter outbox,
            BusinessIdGenerator ids) {
        this.categories = categories;
        this.tenant = tenant;
        this.audit = audit;
        this.catalog = catalog;
        this.items = items;
        this.outbox = outbox;
        this.ids = ids;
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public CategoryDto create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CategoryRequest request) {
        String hotelId = tenant.hotelId(jwt);
        String name = request.name().trim();
        ensureUniqueName(hotelId, name, null);
        MenuCategory category;
        try {
            category = categories.save(new MenuCategory(ids.nextCategoryId(hotelId), hotelId, name));
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Menu category already exists in this hotel");
        }
        audit.record(hotelId, tenant.userId(jwt), "CATEGORY_CREATED", "MenuCategory",
                category.getId().toString(), null, category.getName());
        enqueueCatalogUpdated(category, "CATEGORY_CREATED");
        catalog.evictAfterCommit(hotelId);
        return dto(category);
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public List<CategoryDto> list(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "true") boolean activeOnly) {
        String hotelId = tenant.hotelId(jwt);
        var rows = activeOnly ? categories.findAllByHotelIdAndActiveTrueOrderByName(hotelId)
                : categories.findAllByHotelIdOrderByName(hotelId);
        return rows.stream().map(MenuCategoryController::dto).toList();
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('MANAGER','CASHIER','COOK','WAITER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Get one menu category for the authenticated hotel")
    public CategoryDto get(@AuthenticationPrincipal Jwt jwt, @PathVariable String id) {
        return dto(find(id, tenant.hotelId(jwt)));
    }

    @PatchMapping("/{id}")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public CategoryDto update(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @Valid @RequestBody CategoryRequest request) {
        String hotelId = tenant.hotelId(jwt);
        MenuCategory category = find(id, hotelId);
        String previousName = category.getName();
        String name = request.name().trim();
        ensureUniqueName(hotelId, name, id);
        category.rename(name);
        try {
            categories.save(category);
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Menu category already exists in this hotel");
        }
        audit.record(hotelId, tenant.userId(jwt), "CATEGORY_RENAMED", "MenuCategory",
                id.toString(), previousName, category.getName());
        enqueueCatalogUpdated(category, "CATEGORY_UPDATED");
        catalog.evictAfterCommit(hotelId);
        return dto(category);
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    public CategoryDto status(@AuthenticationPrincipal Jwt jwt, @PathVariable String id,
            @Valid @RequestBody StatusRequest request) {
        String hotelId = tenant.hotelId(jwt);
        MenuCategory category = find(id, hotelId);
        if (!request.active()) ensureNoActiveItems(category, hotelId);
        category.setActive(request.active());
        categories.save(category);
        audit.record(hotelId, tenant.userId(jwt), "CATEGORY_STATUS_CHANGED", "MenuCategory",
                id.toString(), null, Boolean.toString(request.active()));
        enqueueCatalogUpdated(category, request.active() ? "CATEGORY_ACTIVATED" : "CATEGORY_DEACTIVATED");
        catalog.evictAfterCommit(hotelId);
        return dto(category);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('MANAGER','PROPERTY_ADMIN','PLATFORM_ADMIN')")
    @Operation(summary = "Deactivate a menu category without removing historical references")
    public void deactivate(@AuthenticationPrincipal Jwt jwt, @PathVariable String id) {
        String hotelId = tenant.hotelId(jwt);
        MenuCategory category = find(id, hotelId);
        ensureNoActiveItems(category, hotelId);
        category.setActive(false);
        categories.save(category);
        audit.record(hotelId, tenant.userId(jwt), "CATEGORY_STATUS_CHANGED", "MenuCategory",
                id.toString(), "true", "false");
        enqueueCatalogUpdated(category, "CATEGORY_DEACTIVATED");
        catalog.evictAfterCommit(hotelId);
    }

    private void ensureNoActiveItems(MenuCategory category, String hotelId) {
        if (items.existsByHotelIdAndCategoryIdAndActiveTrue(hotelId, category.getId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Cannot deactivate a category while active menu items reference it");
        }
    }

    private void ensureUniqueName(String hotelId, String name, String excludeId) {
        boolean duplicate = excludeId == null
                ? categories.existsByHotelIdAndNameIgnoreCase(hotelId, name)
                : categories.existsByHotelIdAndNameIgnoreCaseAndIdNot(hotelId, name, excludeId);
        if (duplicate) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A category with this name already exists");
        }
    }

    private void enqueueCatalogUpdated(MenuCategory category, String operation) {
        outbox.enqueue(category.getHotelId(), "CATALOG_UPDATED", "MenuCategory", category.getId(),
                Map.of("categoryId", category.getId(), "operation", operation, "active", category.isActive()));
    }

    private MenuCategory find(String id, String hotelId) {
        return categories.findByIdAndHotelId(id, hotelId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Category not found"));
    }

    private static CategoryDto dto(MenuCategory category) {
        return new CategoryDto(category.getId(), category.getName(), category.isActive());
    }

    public record CategoryRequest(
            @NotBlank
            @Size(max = 120)
            @Pattern(regexp = "^(?=(?:.*\\p{L}){3,})[\\p{L}\\p{N} .,&'()/+_-]+$",
                    message = "Name must contain at least three letters and use only valid menu characters")
            String name) { }
    public record StatusRequest(@jakarta.validation.constraints.NotNull Boolean active) { }
    public record CategoryDto(String id, String name, boolean active) { }
}
