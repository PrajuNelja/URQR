package com.nelja.urqr.billing.inventory;

import java.io.Serializable;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** Short-lived Redis cache for recipe definitions; stock balances always come from PostgreSQL. */
@Service
public class InventoryRecipeCache {
    private final JdbcTemplate jdbc;

    public InventoryRecipeCache(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Cacheable(cacheNames = "inventoryRecipes", key = "#hotelId + ':' + #menuItemId", sync = true)
    public List<Component> forMenuItem(String hotelId, String menuItemId) {
        return jdbc.query("""
                SELECT ingredient_id, quantity_per_unit
                  FROM recipe_component
                 WHERE hotel_id = ? AND menu_item_id = ? AND active = TRUE
                 ORDER BY ingredient_id
                """, (rs, row) -> new Component(rs.getString("ingredient_id"),
                rs.getBigDecimal("quantity_per_unit")), hotelId, menuItemId);
    }

    @Cacheable(cacheNames = "inventoryRecipes", key = "#hotelId + ':addon:' + #addonId", sync = true)
    public List<Component> forAddon(String hotelId, String addonId) {
        return jdbc.query("""
                SELECT ingredient_id, quantity_per_unit
                  FROM recipe_component
                 WHERE hotel_id = ? AND menu_item_addon_id = ? AND active = TRUE
                 ORDER BY ingredient_id
                """, (rs, row) -> new Component(rs.getString("ingredient_id"),
                rs.getBigDecimal("quantity_per_unit")), hotelId, UUID.fromString(addonId));
    }

    @CacheEvict(cacheNames = "inventoryRecipes", allEntries = true)
    public void evictAll() { }

    public record Component(String ingredientId, BigDecimal quantityPerUnit) implements Serializable { }
}
