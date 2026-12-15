ALTER TABLE pos_order
    DROP CONSTRAINT ck_pos_order_kitchen_status,
    ADD CONSTRAINT ck_pos_order_kitchen_status
        CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'));

ALTER TABLE order_item
    ADD COLUMN cancel_reason VARCHAR(500),
    ADD COLUMN cancelled_at TIMESTAMPTZ,
    DROP CONSTRAINT ck_order_item_kitchen_status,
    ADD CONSTRAINT ck_order_item_kitchen_status
        CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'));

ALTER TABLE kitchen_addon_ticket
    DROP CONSTRAINT ck_kitchen_addon_ticket_status,
    ADD CONSTRAINT ck_kitchen_addon_ticket_status
        CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'));

ALTER TABLE kitchen_addon_ticket_item
    ADD COLUMN cancel_reason VARCHAR(500),
    ADD COLUMN cancelled_at TIMESTAMPTZ,
    DROP CONSTRAINT ck_kitchen_addon_ticket_item_status,
    ADD CONSTRAINT ck_kitchen_addon_ticket_item_status
        CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'));
