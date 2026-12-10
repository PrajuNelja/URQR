-- Preserve the order-join index already used by databases that applied the
-- original V26 order-joins migration. Recreate it on databases that only have
-- the newer V26 daily-sales aggregate migration.
DROP INDEX IF EXISTS ix_pos_order_hotel_status_payment;

CREATE INDEX IF NOT EXISTS ix_pos_order_hotel_status_payment_id
    ON pos_order (hotel_id, status, payment_status, id);

-- Cover the report's hotel/date payment scan and keep refund lookups selective.
CREATE INDEX IF NOT EXISTS ix_payment_daily_sales_created
    ON payment (hotel_id, created_at, order_id)
    INCLUDE (amount, method);

CREATE INDEX IF NOT EXISTS ix_payment_daily_sales_refunded
    ON payment (hotel_id, refunded_at, order_id)
    INCLUDE (amount)
    WHERE refund_status = 'REFUNDED';

-- Keep the two branches of the cancellation-time predicate indexable.
CREATE INDEX IF NOT EXISTS ix_pos_order_daily_sales_cancelled_at
    ON pos_order (hotel_id, cancelled_at)
    WHERE status = 'CANCELLED' AND cancelled_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_pos_order_daily_sales_cancelled_updated
    ON pos_order (hotel_id, updated_at)
    WHERE status = 'CANCELLED' AND cancelled_at IS NULL;
