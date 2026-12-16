-- V40 detached chairs from dining tables, so chair-only QR_CUSTOMER orders have chair_id set and table_id NULL.
ALTER TABLE pos_order DROP CONSTRAINT IF EXISTS ck_pos_order_customer_qr_fields;
ALTER TABLE pos_order ADD CONSTRAINT ck_pos_order_customer_qr_fields CHECK (
    (order_source = 'POS' AND tracking_token_hash IS NULL
        AND idempotency_key_hash IS NULL AND idempotency_request_hash IS NULL)
    OR (order_source = 'QR_CUSTOMER' AND (table_id IS NOT NULL OR chair_id IS NOT NULL)
        AND tracking_token_hash IS NOT NULL AND idempotency_key_hash IS NOT NULL
        AND idempotency_request_hash IS NOT NULL)
);
