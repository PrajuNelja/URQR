-- Publish the existing feature bundles in the property-owner SaaS catalog.
-- Their existing prices have no annual interval defined, so only the monthly
-- taxable price is seeded. Razorpay IDs stay empty; test activation is local.
INSERT INTO saas_plan (
    plan_code, display_name, description,
    monthly_price_paise, annual_price_paise,
    max_hotels, max_active_chairs_per_hotel, trial_days,
    enabled_modules, published
)
VALUES
    ('CUSTOMER_QR_BASIC', 'Customer QR, Menu Display, Rating', 'Customer QR ordering, menu display, and rating.', 799900, NULL, NULL, NULL, 0, '["CUSTOMER_QR"]'::jsonb, TRUE),
    ('CUSTOM', 'Custom', 'Custom feature bundle for this property group.', 1099900, NULL, NULL, NULL, 0, '["CUSTOMER_QR"]'::jsonb, TRUE),
    ('WAITER_SINGLE', 'Waiter', 'Waiter mobile ordering.', 1399900, NULL, NULL, NULL, 0, '["WAITER_MOBILE"]'::jsonb, TRUE),
    ('MANAGER_SINGLE', 'Manager', 'Manager POS.', 1499900, NULL, NULL, NULL, 0, '["MANAGER_POS"]'::jsonb, TRUE),
    ('CUSTOMER_KITCHEN', 'Customer and Kitchen', 'Customer QR ordering and kitchen display.', 1799900, NULL, NULL, NULL, 0, '["CUSTOMER_QR","KITCHEN_KDS"]'::jsonb, TRUE),
    ('KITCHEN_MANAGER', 'Kitchen and Manager', 'Kitchen display and manager POS.', 1849900, NULL, NULL, NULL, 0, '["KITCHEN_KDS","MANAGER_POS"]'::jsonb, TRUE),
    ('CUSTOMER_MANAGER', 'Customer + Manager', 'Customer QR ordering and manager POS.', 1999900, NULL, NULL, NULL, 0, '["CUSTOMER_QR","MANAGER_POS"]'::jsonb, TRUE),
    ('WAITER_DUAL_KITCHEN', 'Waiter Mobile and Tablet, Kitchen', 'Waiter mobile and tablet with kitchen display.', 2699900, NULL, NULL, NULL, 0, '["WAITER_MOBILE","WAITER_TABLET","KITCHEN_KDS"]'::jsonb, TRUE),
    ('WAITER_DUAL_MANAGER', 'Waiter Mobile and Tablet, Manager', 'Waiter mobile and tablet with manager POS.', 2899900, NULL, NULL, NULL, 0, '["WAITER_MOBILE","WAITER_TABLET","MANAGER_POS"]'::jsonb, TRUE),
    ('KITCHEN_WAITER_DUAL_MANAGER', 'Kitchen, Waiter Tablet & Mobile, Manager', 'Kitchen display, waiter mobile and tablet, and manager POS.', 3799900, NULL, NULL, NULL, 0, '["WAITER_MOBILE","WAITER_TABLET","KITCHEN_KDS","MANAGER_POS"]'::jsonb, TRUE),
    ('CUSTOMER_WAITER_DUAL_MANAGER', 'Customer, Waiter Mobile & Tablet, Manager', 'Customer QR, waiter mobile and tablet, and manager POS.', 3999900, NULL, NULL, NULL, 0, '["CUSTOMER_QR","WAITER_MOBILE","WAITER_TABLET","MANAGER_POS"]'::jsonb, TRUE),
    ('ALL_IN_ONE_FLAGSHIP', 'All-In-One Flagship Suite', 'Customer QR, waiter mobile and tablet, kitchen display, and manager POS.', 4999900, NULL, NULL, NULL, 0, '["CUSTOMER_QR","WAITER_MOBILE","WAITER_TABLET","KITCHEN_KDS","MANAGER_POS"]'::jsonb, TRUE)
ON CONFLICT (plan_code) DO NOTHING;
