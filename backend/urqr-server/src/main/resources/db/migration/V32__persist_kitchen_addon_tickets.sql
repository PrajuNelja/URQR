-- Keep additional kitchen rounds separate from the original order ticket.
CREATE TABLE kitchen_addon_ticket (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel (id) ON DELETE CASCADE,
    order_id VARCHAR(96) NOT NULL,
    round_number INTEGER NOT NULL CHECK (round_number > 1),
    kitchen_status VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    kitchen_updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uq_kitchen_addon_ticket_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT uq_kitchen_addon_ticket_round UNIQUE (hotel_id, order_id, round_number),
    CONSTRAINT ck_kitchen_addon_ticket_status
        CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED')),
    CONSTRAINT fk_kitchen_addon_ticket_order
        FOREIGN KEY (hotel_id, order_id) REFERENCES pos_order (hotel_id, id) ON DELETE CASCADE
);

CREATE TABLE kitchen_addon_ticket_item (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL,
    ticket_id VARCHAR(96) NOT NULL,
    menu_item_id VARCHAR(96) NOT NULL,
    name_snapshot VARCHAR(160) NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    customer_note VARCHAR(500),
    addons JSONB NOT NULL DEFAULT '[]'::jsonb,
    CONSTRAINT uq_kitchen_addon_ticket_item_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT fk_kitchen_addon_ticket_item_ticket
        FOREIGN KEY (hotel_id, ticket_id)
        REFERENCES kitchen_addon_ticket (hotel_id, id) ON DELETE CASCADE
);

CREATE INDEX ix_kitchen_addon_ticket_queue
    ON kitchen_addon_ticket (hotel_id, kitchen_status, created_at);
CREATE INDEX ix_kitchen_addon_ticket_order
    ON kitchen_addon_ticket (hotel_id, order_id, round_number);
CREATE INDEX ix_kitchen_addon_ticket_item_ticket
    ON kitchen_addon_ticket_item (hotel_id, ticket_id, id);

ALTER TABLE kitchen_addon_ticket ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_addon_ticket FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON kitchen_addon_ticket
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');

ALTER TABLE kitchen_addon_ticket_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_addon_ticket_item FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON kitchen_addon_ticket_item
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE ON kitchen_addon_ticket TO urqr_app;
GRANT SELECT, INSERT ON kitchen_addon_ticket_item TO urqr_app;
