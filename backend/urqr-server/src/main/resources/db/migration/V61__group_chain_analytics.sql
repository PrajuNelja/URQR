-- Group-scoped chain analytics. Property owners receive SELECT access only
-- to rows whose hotel belongs to their authenticated hotel group.
ALTER TABLE menu_item ADD COLUMN IF NOT EXISTS canonical_sku VARCHAR(64);
ALTER TABLE order_item ADD COLUMN IF NOT EXISTS canonical_sku_snapshot VARCHAR(64);

UPDATE order_item oi
   SET canonical_sku_snapshot = NULLIF(btrim(mi.canonical_sku), '')
  FROM menu_item mi
 WHERE mi.hotel_id = oi.hotel_id
   AND mi.id = oi.menu_item_id
   AND oi.canonical_sku_snapshot IS NULL
   AND NULLIF(btrim(mi.canonical_sku), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uk_menu_item_hotel_canonical_sku
    ON menu_item (hotel_id, upper(btrim(canonical_sku)))
    WHERE canonical_sku IS NOT NULL AND btrim(canonical_sku) <> '';

CREATE INDEX IF NOT EXISTS ix_hotel_group_status_id
    ON hotel (hotel_group_id, status, id);
CREATE INDEX IF NOT EXISTS ix_order_item_hotel_order_sku
    ON order_item (hotel_id, order_id, canonical_sku_snapshot);

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['pos_order', 'order_item', 'payment', 'menu_item'] LOOP
        EXECUTE format('DROP POLICY IF EXISTS hotel_group_analytics_read ON %I', table_name);
        EXECUTE format(
            'CREATE POLICY hotel_group_analytics_read ON %I FOR SELECT USING ('
            || 'current_setting(''app.platform_admin'', true) = ''true'' '
            || 'OR EXISTS (SELECT 1 FROM hotel h '
            || 'WHERE h.id = %I.hotel_id '
            || 'AND h.hotel_group_id = NULLIF(current_setting(''app.hotel_group_id'', true), ''''))) ',
            table_name, table_name);
    END LOOP;
END;
$$;

GRANT SELECT ON pos_order, order_item, payment, menu_item TO urqr_app;
