ALTER TABLE pos_order DROP CONSTRAINT IF EXISTS ck_pos_order_source;
ALTER TABLE pos_order ADD CONSTRAINT ck_pos_order_source
    CHECK (order_source IN ('POS', 'QR_CUSTOMER', 'WAITER'));

ALTER TABLE pos_order DROP CONSTRAINT IF EXISTS ck_pos_order_customer_qr_fields;
ALTER TABLE pos_order ADD CONSTRAINT ck_pos_order_customer_qr_fields CHECK (
    (order_source IN ('POS', 'WAITER') AND tracking_token_hash IS NULL
        AND idempotency_key_hash IS NULL AND idempotency_request_hash IS NULL)
    OR (order_source = 'QR_CUSTOMER' AND (table_id IS NOT NULL OR chair_id IS NOT NULL)
        AND tracking_token_hash IS NOT NULL AND idempotency_key_hash IS NOT NULL
        AND idempotency_request_hash IS NOT NULL)
);
