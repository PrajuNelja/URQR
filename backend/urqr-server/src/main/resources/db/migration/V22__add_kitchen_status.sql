ALTER TABLE pos_order
    ADD COLUMN kitchen_status VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    ADD COLUMN kitchen_updated_at TIMESTAMPTZ DEFAULT now();

ALTER TABLE pos_order
    ADD CONSTRAINT ck_pos_order_kitchen_status
        CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED'));

UPDATE pos_order
   SET kitchen_updated_at = created_at;

CREATE INDEX ix_pos_order_hotel_kitchen_status_created
    ON pos_order (hotel_id, kitchen_status, created_at);
