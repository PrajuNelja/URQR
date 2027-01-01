package com.nelja.urqr.billing.inventory;

import com.nelja.urqr.auth.security.CurrentHotel;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Manager-only ingredient and recipe administration. */
@RestController
@RequestMapping("/api/v1/inventory")
@SecurityRequirement(name = "bearerAuth")
@PreAuthorize("hasRole('MANAGER')")
public class InventoryController {
    private final InventoryService inventory;
    private final CurrentHotel tenant;

    public InventoryController(InventoryService inventory, CurrentHotel tenant) {
        this.inventory = inventory;
        this.tenant = tenant;
    }

    @Operation(summary = "List hotel ingredients and current stock")
    @GetMapping("/ingredients")
    public List<InventoryService.IngredientView> ingredients(@AuthenticationPrincipal Jwt jwt) {
        return inventory.listIngredients(tenant.hotelId(jwt));
    }

    @Operation(summary = "Create an ingredient with opening stock")
    @PostMapping("/ingredients")
    public InventoryService.IngredientView createIngredient(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateIngredientRequest request) {
        return inventory.createIngredient(tenant.hotelId(jwt), tenant.userId(jwt), request.name(),
                request.baseUnit(), request.initialQuantity());
    }

    @Operation(summary = "Adjust ingredient on-hand stock with an idempotent ledger entry")
    @PostMapping("/ingredients/{ingredientId}/adjustments")
    public InventoryService.IngredientView adjust(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String ingredientId,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 96) String key,
            @Valid @RequestBody AdjustStockRequest request) {
        return inventory.adjustStock(tenant.hotelId(jwt), tenant.userId(jwt), ingredientId,
                request.quantityDelta(), request.reason(), key);
    }

    @Operation(summary = "Read a menu item recipe")
    @GetMapping("/menu-items/{menuItemId}/recipe")
    public List<InventoryService.RecipeLine> recipe(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String menuItemId) {
        return inventory.listRecipe(tenant.hotelId(jwt), menuItemId);
    }

    @Operation(summary = "Replace a menu item recipe")
    @PutMapping("/menu-items/{menuItemId}/recipe")
    public List<InventoryService.RecipeLine> replaceRecipe(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String menuItemId, @Valid @RequestBody ReplaceRecipeRequest request) {
        List<InventoryService.RecipeLine> components = request.components().stream()
                .map(component -> new InventoryService.RecipeLine(component.ingredientId(), component.quantityPerUnit(), component.unit()))
                .toList();
        return inventory.replaceRecipe(tenant.hotelId(jwt), tenant.userId(jwt), menuItemId, components);
    }

    @Operation(summary = "Read an add-on ingredient recipe")
    @GetMapping("/menu-item-addons/{addonId}/recipe")
    public List<InventoryService.RecipeLine> addonRecipe(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String addonId) {
        return inventory.listAddonRecipe(tenant.hotelId(jwt), addonId);
    }

    @Operation(summary = "Replace an add-on ingredient recipe")
    @PutMapping("/menu-item-addons/{addonId}/recipe")
    public List<InventoryService.RecipeLine> replaceAddonRecipe(@AuthenticationPrincipal Jwt jwt,
            @PathVariable String addonId, @Valid @RequestBody ReplaceRecipeRequest request) {
        List<InventoryService.RecipeLine> components = request.components().stream()
                .map(component -> new InventoryService.RecipeLine(component.ingredientId(), component.quantityPerUnit(), component.unit()))
                .toList();
        return inventory.replaceAddonRecipe(tenant.hotelId(jwt), tenant.userId(jwt), addonId, components);
    }

    public record CreateIngredientRequest(@NotBlank @Size(max = 120) String name,
            @NotBlank @Size(max = 16) String baseUnit,
            @NotNull @DecimalMin("0.000") BigDecimal initialQuantity) { }
    public record AdjustStockRequest(@NotNull BigDecimal quantityDelta,
            @NotBlank @Size(max = 500) String reason) { }
    public record ReplaceRecipeRequest(@NotNull @Size(max = 100) List<@Valid RecipeComponentRequest> components) { }
    public record RecipeComponentRequest(@NotBlank @Size(max = 96) String ingredientId,
            @NotNull @DecimalMin(value = "0.001") BigDecimal quantityPerUnit, @Size(max = 16) String unit) { }
}
