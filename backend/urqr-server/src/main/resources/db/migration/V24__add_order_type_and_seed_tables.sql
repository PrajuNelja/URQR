-- Stable development tables for the seeded Grand Horizon hotel + order_type column for POS DINE_IN/TAKEAWAY.
INSERT INTO dining_table (id, hotel_id, table_code, label, qr_token, active)
VALUES
    (gen_random_uuid()::text, 'a0000000-0000-0000-0000-000000000001',
     'T01', 'Table 01', gen_random_uuid()::text, TRUE),
    (gen_random_uuid()::text, 'a0000000-0000-0000-0000-000000000001',
     'T04', 'Table 04', gen_random_uuid()::text, TRUE)
ON CONFLICT (hotel_id, table_code) DO UPDATE
    SET active = TRUE, updated_at = now();

ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS order_type VARCHAR(24);
