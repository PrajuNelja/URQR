-- Support hotel-customizable kitchen stations while preserving existing defaults.

ALTER TABLE menu_item
    DROP CONSTRAINT IF EXISTS ck_menu_item_kitchen_station,
    ADD CONSTRAINT ck_menu_item_kitchen_station
        CHECK (kitchen_station ~ '^[A-Z0-9_]{2,32}$');

ALTER TABLE staff_user
    DROP CONSTRAINT IF EXISTS ck_staff_user_kitchen_station,
    ADD CONSTRAINT ck_staff_user_kitchen_station
        CHECK (kitchen_station ~ '^[A-Z0-9_]{2,32}$');

CREATE TABLE hotel_kitchen_station (
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel (id) ON DELETE CASCADE,
    code VARCHAR(32) NOT NULL,
    label VARCHAR(80) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (hotel_id, code),
    CONSTRAINT ck_hotel_kitchen_station_code
        CHECK (code ~ '^[A-Z0-9_]{2,32}$' AND code <> 'ALL'),
    CONSTRAINT ck_hotel_kitchen_station_label
        CHECK (length(btrim(label)) > 0)
);

CREATE INDEX ix_hotel_kitchen_station_hotel_sort
    ON hotel_kitchen_station (hotel_id, active, sort_order, code);

ALTER TABLE hotel_kitchen_station ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel_kitchen_station FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_isolation ON hotel_kitchen_station;
CREATE POLICY hotel_isolation ON hotel_kitchen_station
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE, DELETE ON hotel_kitchen_station TO urqr_app;

INSERT INTO hotel_kitchen_station (hotel_id, code, label, active, sort_order)
SELECT h.id, d.code, d.label, TRUE, d.sort_order
  FROM hotel h
 CROSS JOIN (
     VALUES
         ('HOT_KITCHEN', 'Hot Kitchen', 10),
         ('GRILL', 'Grill', 20),
         ('BEVERAGES', 'Beverages', 30),
         ('DESSERTS', 'Desserts', 40)
 ) AS d(code, label, sort_order)
ON CONFLICT (hotel_id, code) DO NOTHING;
