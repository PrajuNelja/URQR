-- Keep the production audit and station-filtered kitchen paths index-backed.
CREATE INDEX ix_audit_record_hotel_created_desc
    ON audit_record (hotel_id, created_at DESC);

CREATE INDEX ix_menu_item_hotel_station_available
    ON menu_item (hotel_id, kitchen_station, available);

CREATE INDEX ix_hotel_created_desc
    ON hotel (created_at DESC);

-- Platform actions have no owning hotel (for example, creating an empty group).
-- Keep these records isolated to authenticated platform-admin transactions.
CREATE TABLE platform_audit_record (
    id UUID PRIMARY KEY,
    target_hotel_id VARCHAR(64) REFERENCES hotel (id) ON DELETE SET NULL,
    actor_id VARCHAR(96),
    action VARCHAR(80) NOT NULL,
    entity VARCHAR(80) NOT NULL,
    entity_id VARCHAR(96),
    old_value VARCHAR(2000),
    new_value VARCHAR(2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX ix_platform_audit_record_created_desc
    ON platform_audit_record (created_at DESC);
CREATE INDEX ix_platform_audit_record_hotel_created_desc
    ON platform_audit_record (target_hotel_id, created_at DESC);

ALTER TABLE platform_audit_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_audit_record FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_audit_admin_only ON platform_audit_record
    USING (current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT ON platform_audit_record TO urqr_app;
