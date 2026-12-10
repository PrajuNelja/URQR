-- Add platform hotel grouping, kitchen station assignments, and device health.
-- Existing hotels, menu items, and staff default to the all-stations behavior.

CREATE TABLE hotel_group (
    id VARCHAR(96) PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_hotel_group_name_nonblank CHECK (length(btrim(name)) > 0)
);

ALTER TABLE hotel
    ADD COLUMN hotel_group_id VARCHAR(96),
    ADD CONSTRAINT fk_hotel_group FOREIGN KEY (hotel_group_id)
        REFERENCES hotel_group (id) ON DELETE SET NULL;

ALTER TABLE menu_item
    ADD COLUMN kitchen_station VARCHAR(32) NOT NULL DEFAULT 'ALL',
    ADD CONSTRAINT ck_menu_item_kitchen_station
        CHECK (kitchen_station IN ('ALL', 'HOT_KITCHEN', 'GRILL', 'BEVERAGES', 'DESSERTS'));

ALTER TABLE staff_user
    ADD COLUMN kitchen_station VARCHAR(32) NOT NULL DEFAULT 'ALL',
    ADD CONSTRAINT ck_staff_user_kitchen_station
        CHECK (kitchen_station IN ('ALL', 'HOT_KITCHEN', 'GRILL', 'BEVERAGES', 'DESSERTS'));

CREATE TABLE device_heartbeat (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel (id) ON DELETE CASCADE,
    device_type VARCHAR(32) NOT NULL,
    label VARCHAR(80) NOT NULL,
    bridge_online BOOLEAN NOT NULL DEFAULT FALSE,
    app_version VARCHAR(64),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_device_heartbeat_hotel_device_label UNIQUE (hotel_id, device_type, label),
    CONSTRAINT ck_device_heartbeat_type_nonblank CHECK (length(btrim(device_type)) > 0),
    CONSTRAINT ck_device_heartbeat_label_nonblank CHECK (length(btrim(label)) > 0)
);

CREATE INDEX ix_device_heartbeat_hotel_last_seen
    ON device_heartbeat (hotel_id, last_seen_at DESC);

ALTER TABLE device_heartbeat ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_heartbeat FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_isolation ON device_heartbeat;
CREATE POLICY hotel_isolation ON device_heartbeat
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE ON hotel_group, device_heartbeat TO urqr_app;
