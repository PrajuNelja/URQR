-- Idempotent, isolated seed data for Prajval's clean-hotel verification.
-- This uses a dedicated hotel ID and never adds orders or edits Grand Horizon.
BEGIN;

INSERT INTO hotel (id, name, currency_code, timezone, day_cutoff, status, receipt_details, created_at)
VALUES (
    'PRACLEAN001',
    'Prajval Clean Hotel',
    'INR',
    'Asia/Kolkata',
    '04:00:00',
    'ACTIVE',
    '{"gstin":"29AAACQ1234F1Z5","address":"MG Road, Bengaluru, Karnataka","phone":"+91 90000 00001","receiptHeader":"Prajval Clean Hotel","receiptFooter":"Thank you for dining with us"}'::jsonb,
    now()
)
ON CONFLICT DO NOTHING;

INSERT INTO hotel_group (id, name, status)
VALUES ('GROUP_PRACLEAN001', 'Prajval Clean Group', 'ACTIVE')
ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name, status = EXCLUDED.status;

UPDATE hotel
   SET hotel_group_id = 'GROUP_PRACLEAN001'
 WHERE id = 'PRACLEAN001'
   AND hotel_group_id IS DISTINCT FROM 'GROUP_PRACLEAN001';

SET LOCAL app.hotel_id = 'PRACLEAN001';
SET LOCAL app.platform_admin = 'false';

INSERT INTO hotel_role (id, hotel_id, name)
VALUES
    ('ROLE_PRACLEAN_MANAGER', 'PRACLEAN001', 'MANAGER'),
    ('ROLE_PRACLEAN_CASHIER', 'PRACLEAN001', 'CASHIER'),
    ('ROLE_PRACLEAN_COOK', 'PRACLEAN001', 'COOK')
ON CONFLICT DO NOTHING;

-- Manager@123 is the standard local-only development password for this seed.
INSERT INTO staff_user (id, hotel_id, username, password_hash, role_id, status, created_at, kitchen_station)
VALUES
    ('SEED_MANAGER_PRACLEAN', 'PRACLEAN001', 'prajval.clean.manager@urqr.test',
     '$2a$10$dladfa/qEoXK6.9fGP3Rx.H44L6G6BR6MPKK0CRn5fPx9MYZzHBs.',
     'ROLE_PRACLEAN_MANAGER', 'ACTIVE', now(), 'ALL'),
    ('SEED_COOK_HOT_PRACLEAN', 'PRACLEAN001', 'prajval.clean.hotcook@urqr.test',
     '$2a$10$dladfa/qEoXK6.9fGP3Rx.H44L6G6BR6MPKK0CRn5fPx9MYZzHBs.',
     'ROLE_PRACLEAN_COOK', 'ACTIVE', now(), 'HOT_KITCHEN'),
    ('SEED_COOK_BEV_PRACLEAN', 'PRACLEAN001', 'prajval.clean.bevcook@urqr.test',
     '$2a$10$dladfa/qEoXK6.9fGP3Rx.H44L6G6BR6MPKK0CRn5fPx9MYZzHBs.',
     'ROLE_PRACLEAN_COOK', 'ACTIVE', now(), 'BEVERAGES')
ON CONFLICT DO NOTHING;

INSERT INTO menu_category (id, hotel_id, name, active)
VALUES
    ('CAT_PRACLEAN_MAIN', 'PRACLEAN001', 'Main Course', TRUE),
    ('CAT_PRACLEAN_BEV', 'PRACLEAN001', 'Beverages', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO menu_item (id, hotel_id, category_id, name, price, available, active,
                       cgst_rate, sgst_rate, vat_rate, discount_percent,
                       is_vegetarian, description, kitchen_station)
VALUES
    ('ITEM_PRACLEAN001', 'PRACLEAN001', 'CAT_PRACLEAN_MAIN', 'Clean Seed Paneer Bowl',
     180.00, TRUE, TRUE, 2.50, 2.50, 0.00, 0.00, TRUE,
     'Sample hot-kitchen item for station filtering', 'HOT_KITCHEN'),
    ('ITEM_PRACLEAN002', 'PRACLEAN001', 'CAT_PRACLEAN_BEV', 'Clean Seed Filter Coffee',
     60.00, TRUE, TRUE, 2.50, 2.50, 0.00, 0.00, TRUE,
     'Sample beverage item for station filtering', 'BEVERAGES')
ON CONFLICT DO NOTHING;

INSERT INTO dining_table (id, hotel_id, table_code, label, qr_token, active, created_at, updated_at)
SELECT 'TABLE_PRACLEAN_' || lpad(n::text, 2, '0'),
       'PRACLEAN001',
       'T' || lpad(n::text, 2, '0'),
       'Table ' || lpad(n::text, 2, '0'),
       gen_random_uuid()::text,
       TRUE,
       now(),
       now()
  FROM generate_series(1, 10) AS n
ON CONFLICT (hotel_id, table_code) DO NOTHING;

COMMIT;
