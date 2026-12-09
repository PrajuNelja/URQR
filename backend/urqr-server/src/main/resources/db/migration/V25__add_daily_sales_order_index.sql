-- Speed up DailySalesRepository aggregation queries filtering by hotel_id, status, and payment_status.
CREATE INDEX IF NOT EXISTS ix_pos_order_hotel_status_payment
    ON pos_order (hotel_id, status, payment_status);
