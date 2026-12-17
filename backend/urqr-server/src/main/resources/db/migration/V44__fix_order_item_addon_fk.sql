ALTER TABLE order_item_addon DROP CONSTRAINT IF EXISTS fk_order_item_addon_option;
ALTER TABLE order_item_addon
    ADD CONSTRAINT fk_order_item_addon_option
    FOREIGN KEY (hotel_id, menu_item_addon_id)
    REFERENCES menu_item_addon (hotel_id, id) ON DELETE SET NULL (menu_item_addon_id);
