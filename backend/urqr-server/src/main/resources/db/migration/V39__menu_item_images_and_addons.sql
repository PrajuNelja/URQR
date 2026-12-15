ALTER TABLE menu_item
    ADD COLUMN IF NOT EXISTS image_url VARCHAR(2048);

CREATE TABLE IF NOT EXISTS menu_item_addon (
    id UUID PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL,
    menu_item_id VARCHAR(96) NOT NULL,
    name VARCHAR(80) NOT NULL,
    price_delta NUMERIC(12, 2) NOT NULL DEFAULT 0,
    available BOOLEAN NOT NULL DEFAULT TRUE,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_menu_item_addon_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT fk_menu_item_addon_item FOREIGN KEY (hotel_id, menu_item_id)
        REFERENCES menu_item (hotel_id, id) ON DELETE CASCADE,
    CONSTRAINT ck_menu_item_addon_name_nonblank CHECK (length(btrim(name)) > 0),
    CONSTRAINT ck_menu_item_addon_price_nonnegative CHECK (price_delta >= 0),
    CONSTRAINT ck_menu_item_addon_sort_order_nonnegative CHECK (sort_order >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_item_addon_active_name
    ON menu_item_addon (hotel_id, menu_item_id, lower(btrim(name)))
    WHERE active = TRUE;
CREATE INDEX IF NOT EXISTS ix_menu_item_addon_public
    ON menu_item_addon (hotel_id, menu_item_id, active, available, sort_order);

DROP TRIGGER IF EXISTS trg_menu_item_addon_updated_at ON menu_item_addon;
CREATE TRIGGER trg_menu_item_addon_updated_at
    BEFORE UPDATE ON menu_item_addon FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE UNIQUE INDEX IF NOT EXISTS ux_order_item_hotel_id_id
    ON order_item (hotel_id, id);

CREATE TABLE IF NOT EXISTS order_item_addon (
    id UUID PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL,
    order_item_id VARCHAR(96) NOT NULL,
    menu_item_addon_id UUID,
    name_snapshot VARCHAR(80) NOT NULL,
    unit_price_snapshot NUMERIC(12, 2) NOT NULL DEFAULT 0,
    quantity INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_order_item_addon_item FOREIGN KEY (hotel_id, order_item_id)
        REFERENCES order_item (hotel_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_order_item_addon_option FOREIGN KEY (hotel_id, menu_item_addon_id)
        REFERENCES menu_item_addon (hotel_id, id) ON DELETE SET NULL (menu_item_addon_id),
    CONSTRAINT ck_order_item_addon_name_nonblank CHECK (length(btrim(name_snapshot)) > 0),
    CONSTRAINT ck_order_item_addon_price_nonnegative CHECK (unit_price_snapshot >= 0),
    CONSTRAINT ck_order_item_addon_quantity_positive CHECK (quantity > 0)
);
CREATE INDEX IF NOT EXISTS ix_order_item_addon_order_item
    ON order_item_addon (hotel_id, order_item_id, id);

ALTER TABLE menu_item_addon ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_item_addon FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_isolation ON menu_item_addon;
CREATE POLICY hotel_isolation ON menu_item_addon
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');

ALTER TABLE order_item_addon ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_item_addon FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_isolation ON order_item_addon;
CREATE POLICY hotel_isolation ON order_item_addon
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE, DELETE ON menu_item_addon TO urqr_app;
GRANT SELECT, INSERT ON order_item_addon TO urqr_app;
