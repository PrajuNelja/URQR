-- Persist kitchen progress for each order line and each later-round line item.
ALTER TABLE order_item
    ADD COLUMN kitchen_status VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    ADD COLUMN kitchen_updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp();

UPDATE order_item item
   SET kitchen_status = order_row.kitchen_status,
       kitchen_updated_at = COALESCE(order_row.kitchen_updated_at, order_row.created_at)
  FROM pos_order order_row
 WHERE order_row.hotel_id = item.hotel_id
   AND order_row.id = item.order_id;

ALTER TABLE order_item
    ADD CONSTRAINT ck_order_item_kitchen_status
        CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED'));

CREATE INDEX ix_order_item_hotel_order_kitchen_status
    ON order_item (hotel_id, order_id, kitchen_status);

ALTER TABLE kitchen_addon_ticket_item
    ADD COLUMN kitchen_status VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    ADD COLUMN kitchen_updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp();

UPDATE kitchen_addon_ticket_item item
   SET kitchen_status = ticket.kitchen_status,
       kitchen_updated_at = ticket.kitchen_updated_at
  FROM kitchen_addon_ticket ticket
 WHERE ticket.hotel_id = item.hotel_id
   AND ticket.id = item.ticket_id;

ALTER TABLE kitchen_addon_ticket_item
    ADD CONSTRAINT ck_kitchen_addon_ticket_item_status
        CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED'));

CREATE INDEX ix_kitchen_addon_ticket_item_status
    ON kitchen_addon_ticket_item (hotel_id, ticket_id, kitchen_status);

GRANT UPDATE ON kitchen_addon_ticket_item TO urqr_app;
