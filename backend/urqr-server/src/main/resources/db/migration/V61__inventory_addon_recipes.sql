-- Add tenant-safe recipe targeting and independent add-on stock availability.
ALTER TABLE recipe_component
    ALTER COLUMN menu_item_addon_id TYPE uuid
    USING NULLIF(menu_item_addon_id, '')::uuid;

ALTER TABLE recipe_component
    ADD CONSTRAINT fk_recipe_component_addon
    FOREIGN KEY (hotel_id, menu_item_addon_id)
    REFERENCES menu_item_addon (hotel_id, id) ON DELETE RESTRICT;

ALTER TABLE menu_item_addon
    ADD COLUMN IF NOT EXISTS inventory_available boolean NOT NULL DEFAULT true;

DROP INDEX IF EXISTS uk_inventory_reservation_item_ingredient;
CREATE INDEX ix_inventory_reservation_item_ingredient
    ON inventory_reservation (hotel_id, order_item_id, ingredient_id, state);
