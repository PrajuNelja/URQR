-- Chair-level QR ordering. Dining tables remain the physical parent; orders and
-- waiter ownership are scoped to a chair. Existing table/order data is retained.

ALTER TABLE hotel ADD COLUMN IF NOT EXISTS chair_code VARCHAR(3);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'hotel'::regclass
                    AND conname = 'uk_hotel_chair_code') THEN
        ALTER TABLE hotel ADD CONSTRAINT uk_hotel_chair_code UNIQUE (chair_code);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'hotel'::regclass
                    AND conname = 'ck_hotel_chair_code_format') THEN
        ALTER TABLE hotel ADD CONSTRAINT ck_hotel_chair_code_format
            CHECK (chair_code IS NULL OR chair_code ~ '^[A-Z]{3}$');
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION prevent_hotel_chair_code_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.chair_code IS NOT NULL AND NEW.chair_code IS DISTINCT FROM OLD.chair_code THEN
        RAISE EXCEPTION 'hotel chair code is immutable once set';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_hotel_chair_code_immutable ON hotel;
CREATE TRIGGER trg_hotel_chair_code_immutable
    BEFORE UPDATE OF chair_code ON hotel
    FOR EACH ROW EXECUTE FUNCTION prevent_hotel_chair_code_change();

CREATE TABLE IF NOT EXISTS dining_chair (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    dining_table_id VARCHAR(96) NOT NULL,
    chair_code VARCHAR(32) NOT NULL,
    section_code VARCHAR(1) NOT NULL,
    chair_number INTEGER NOT NULL,
    qr_token_hash VARCHAR(64) NOT NULL,
    assigned_waiter_id VARCHAR(96),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_dining_chair_hotel_code UNIQUE (hotel_id, chair_code),
    CONSTRAINT uk_dining_chair_table_number UNIQUE (hotel_id, dining_table_id, section_code, chair_number),
    CONSTRAINT uk_dining_chair_qr_token_hash UNIQUE (qr_token_hash),
    CONSTRAINT uk_dining_chair_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT ck_dining_chair_section CHECK (section_code ~ '^[A-Z]$'),
    CONSTRAINT ck_dining_chair_number CHECK (chair_number BETWEEN 1 AND 99999),
    CONSTRAINT ck_dining_chair_code CHECK (chair_code ~ '^[A-Z]{3}[A-Z][1-9][0-9]{0,4}$'),
    CONSTRAINT fk_dining_chair_table FOREIGN KEY (hotel_id, dining_table_id)
        REFERENCES dining_table (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_dining_chair_waiter FOREIGN KEY (hotel_id, assigned_waiter_id)
        REFERENCES staff_user (hotel_id, id) ON DELETE SET NULL (assigned_waiter_id)
);

CREATE INDEX IF NOT EXISTS ix_dining_chair_waiter_active
    ON dining_chair (hotel_id, assigned_waiter_id, active, chair_code);
CREATE INDEX IF NOT EXISTS ix_dining_chair_table_active
    ON dining_chair (hotel_id, dining_table_id, active, chair_code);

ALTER TABLE dining_chair ENABLE ROW LEVEL SECURITY;
ALTER TABLE dining_chair FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_isolation ON dining_chair;
CREATE POLICY hotel_isolation ON dining_chair
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');
DROP TRIGGER IF EXISTS trg_dining_chair_updated_at ON dining_chair;
CREATE TRIGGER trg_dining_chair_updated_at
    BEFORE UPDATE ON dining_chair FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE ON dining_chair TO urqr_app;

ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS chair_id VARCHAR(96);
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS cancelled_by VARCHAR(96);
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS cancelled_from_status VARCHAR(20);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'pos_order'::regclass
                    AND conname = 'fk_pos_order_chair') THEN
        ALTER TABLE pos_order ADD CONSTRAINT fk_pos_order_chair
            FOREIGN KEY (hotel_id, chair_id) REFERENCES dining_chair (hotel_id, id) ON DELETE RESTRICT;
    END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS ix_pos_order_hotel_chair_created
    ON pos_order (hotel_id, chair_id, created_at DESC) WHERE chair_id IS NOT NULL;

-- Keep customer idempotency scoped to a chair once chair-level ordering is enabled.
-- Legacy table orders remain uniquely scoped to their physical table.
DROP INDEX IF EXISTS uk_pos_order_customer_idempotency;
CREATE UNIQUE INDEX uk_pos_order_customer_idempotency
    ON pos_order (hotel_id, (COALESCE(chair_id, table_id)), idempotency_key_hash)
    WHERE idempotency_key_hash IS NOT NULL;

ALTER TABLE order_item ADD COLUMN IF NOT EXISTS cancelled_by VARCHAR(96);
ALTER TABLE order_item ADD COLUMN IF NOT EXISTS cancelled_from_status VARCHAR(20);
ALTER TABLE order_item DROP CONSTRAINT IF EXISTS ck_order_item_kitchen_status;
ALTER TABLE order_item ADD CONSTRAINT ck_order_item_kitchen_status
    CHECK (kitchen_status IN ('QUEUED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'));
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'order_item'::regclass
                    AND conname = 'uk_order_item_hotel_id') THEN
        ALTER TABLE order_item ADD CONSTRAINT uk_order_item_hotel_id UNIQUE (hotel_id, id);
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS payment_item_allocation (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    payment_id VARCHAR(96) NOT NULL,
    order_item_id VARCHAR(96) NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_payment_item_allocation UNIQUE (hotel_id, payment_id, order_item_id),
    CONSTRAINT ck_payment_item_allocation_amount CHECK (amount > 0),
    CONSTRAINT fk_payment_item_allocation_payment FOREIGN KEY (hotel_id, payment_id)
        REFERENCES payment (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_payment_item_allocation_item FOREIGN KEY (hotel_id, order_item_id)
        REFERENCES order_item (hotel_id, id) ON DELETE RESTRICT
);

-- Attribute historical order payments to line balances in FIFO order. This
-- makes paid/unpaid item checks deterministic when the new API is first enabled.
WITH payment_windows AS (
    SELECT p.id AS payment_id, p.hotel_id, p.order_id, p.amount,
           SUM(p.amount) OVER (PARTITION BY p.hotel_id, p.order_id
                               ORDER BY p.created_at, p.id) - p.amount AS starts_at,
           SUM(p.amount) OVER (PARTITION BY p.hotel_id, p.order_id
                               ORDER BY p.created_at, p.id) AS ends_at
      FROM payment p
     WHERE p.refund_status = 'NONE'
), item_windows AS (
    SELECT i.id AS order_item_id, i.hotel_id, i.order_id,
           i.line_total AS amount,
           SUM(i.line_total) OVER (PARTITION BY i.hotel_id, i.order_id ORDER BY i.id) - i.line_total AS starts_at,
           SUM(i.line_total) OVER (PARTITION BY i.hotel_id, i.order_id ORDER BY i.id) AS ends_at
      FROM order_item i
     WHERE i.kitchen_status <> 'CANCELLED'
), payment_item_intersections AS (
    SELECT p.payment_id, p.hotel_id, i.order_item_id,
           LEAST(p.ends_at, i.ends_at) - GREATEST(p.starts_at, i.starts_at) AS amount
      FROM payment_windows p
      JOIN item_windows i ON i.hotel_id = p.hotel_id AND i.order_id = p.order_id
     WHERE LEAST(p.ends_at, i.ends_at) > GREATEST(p.starts_at, i.starts_at)
)
INSERT INTO payment_item_allocation (id, hotel_id, payment_id, order_item_id, amount)
SELECT gen_random_uuid()::text, hotel_id, payment_id, order_item_id, amount
  FROM payment_item_intersections
ON CONFLICT (hotel_id, payment_id, order_item_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS ix_payment_item_allocation_item
    ON payment_item_allocation (hotel_id, order_item_id);
ALTER TABLE payment_item_allocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_item_allocation FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON payment_item_allocation
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');
GRANT SELECT, INSERT ON payment_item_allocation TO urqr_app;

CREATE OR REPLACE FUNCTION unassign_chairs_from_removed_waiter()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.role_id IS DISTINCT FROM NEW.role_id
       OR (OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE') THEN
        UPDATE dining_chair
           SET assigned_waiter_id = NULL
         WHERE hotel_id = OLD.hotel_id AND assigned_waiter_id = OLD.id;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_staff_user_unassign_chairs ON staff_user;
CREATE TRIGGER trg_staff_user_unassign_chairs
    AFTER UPDATE OF role_id, status ON staff_user
    FOR EACH ROW EXECUTE FUNCTION unassign_chairs_from_removed_waiter();
