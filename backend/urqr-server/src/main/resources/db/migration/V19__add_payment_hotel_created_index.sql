CREATE INDEX IF NOT EXISTS idx_payment_hotel_created
    ON payment (hotel_id, created_at);
