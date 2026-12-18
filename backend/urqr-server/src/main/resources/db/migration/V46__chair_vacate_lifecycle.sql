ALTER TABLE pos_order
    ADD COLUMN IF NOT EXISTS vacated_at TIMESTAMPTZ NULL;

UPDATE pos_order
   SET vacated_at = COALESCE(updated_at, created_at, NOW())
 WHERE vacated_at IS NULL
   AND status = 'COMPLETED'
   AND payment_status = 'PAID'
   AND kitchen_status IN ('SERVED', 'CANCELLED');

CREATE INDEX IF NOT EXISTS idx_pos_order_hotel_chair_unvacated
    ON pos_order (hotel_id, chair_id, created_at DESC)
    WHERE chair_id IS NOT NULL AND vacated_at IS NULL;
