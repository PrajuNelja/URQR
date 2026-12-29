-- Feature 1: Chair-level Split Bill sessions, item-unit claims, multi-share gateway refunds,
-- late overpay protection, pay-only split join passes, and walk-out write-offs.

CREATE TABLE IF NOT EXISTS chair_split_session (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    chair_id VARCHAR(96) NOT NULL,
    chair_session_locked_at TIMESTAMPTZ,
    split_mode VARCHAR(16) NOT NULL DEFAULT 'FULL'
        CHECK (split_mode IN ('FULL', 'EQUAL', 'ITEM_UNIT', 'CUSTOM')),
    mode_locked BOOLEAN NOT NULL DEFAULT FALSE,
    total_shares INTEGER NOT NULL DEFAULT 1 CHECK (total_shares >= 1 AND total_shares <= 20),
    split_join_token_hash VARCHAR(64),
    status VARCHAR(24) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'PARTIALLY_PAID', 'SETTLED', 'CANCELLED')),
    overpaid_credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (overpaid_credit_paise >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_chair_split_session_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT fk_chair_split_session_chair FOREIGN KEY (hotel_id, chair_id)
        REFERENCES dining_chair (hotel_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_chair_split_session_active
    ON chair_split_session (hotel_id, chair_id)
    WHERE status IN ('OPEN', 'PARTIALLY_PAID');

CREATE INDEX IF NOT EXISTS ix_chair_split_session_token
    ON chair_split_session (hotel_id, split_join_token_hash)
    WHERE split_join_token_hash IS NOT NULL;

DROP TRIGGER IF EXISTS trg_chair_split_session_updated_at ON chair_split_session;
CREATE TRIGGER trg_chair_split_session_updated_at
    BEFORE UPDATE ON chair_split_session FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE chair_split_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE chair_split_session FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_isolation ON chair_split_session;
CREATE POLICY hotel_isolation ON chair_split_session
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');
GRANT SELECT, INSERT, UPDATE ON chair_split_session TO urqr_app;

-- Extend customer_payment_group for split shares, zero-rupee shares, and per-share refunds.
DO $$
DECLARE
    constraint_row RECORD;
BEGIN
    FOR constraint_row IN
        SELECT conname
          FROM pg_constraint
         WHERE conrelid = 'customer_payment_group'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ~ 'amount_paise|payment_method|status'
    LOOP
        EXECUTE format('ALTER TABLE customer_payment_group DROP CONSTRAINT IF EXISTS %I', constraint_row.conname);
    END LOOP;

    FOR constraint_row IN
        SELECT conname
          FROM pg_constraint
         WHERE conrelid = 'customer_payment_group_order'::regclass
           AND contype = 'c'
           AND pg_get_constraintdef(oid) ~ 'amount_paise'
    LOOP
        EXECUTE format('ALTER TABLE customer_payment_group_order DROP CONSTRAINT IF EXISTS %I', constraint_row.conname);
    END LOOP;
END;
$$;

ALTER TABLE customer_payment_group
    ADD COLUMN IF NOT EXISTS split_session_id VARCHAR(96),
    ADD COLUMN IF NOT EXISTS split_mode VARCHAR(16),
    ADD COLUMN IF NOT EXISTS share_index INTEGER,
    ADD COLUMN IF NOT EXISTS total_shares INTEGER,
    ADD COLUMN IF NOT EXISTS loyalty_applied_paise BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS provider_refund_id VARCHAR(120),
    ADD COLUMN IF NOT EXISTS refund_status VARCHAR(24) NOT NULL DEFAULT 'NONE',
    ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS late_overpay_at TIMESTAMPTZ;

ALTER TABLE customer_payment_group
    ADD CONSTRAINT ck_customer_payment_group_amount_nonnegative CHECK (amount_paise >= 0),
    ADD CONSTRAINT ck_customer_payment_group_loyalty_nonnegative CHECK (loyalty_applied_paise >= 0),
    ADD CONSTRAINT ck_customer_payment_group_method
        CHECK (payment_method IN ('CASH', 'UPI', 'CARD', 'ZERO')),
    ADD CONSTRAINT ck_customer_payment_group_status CHECK (status IN (
        'PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH', 'CAPTURED',
        'CASH_CONFIRMED', 'REFUNDED', 'EXPIRED', 'LATE_OVERPAY', 'CANCELLED'
    )),
    ADD CONSTRAINT ck_customer_payment_group_split_mode
        CHECK (split_mode IS NULL OR split_mode IN ('FULL', 'EQUAL', 'ITEM_UNIT', 'CUSTOM')),
    ADD CONSTRAINT ck_customer_payment_group_refund_status
        CHECK (refund_status IN ('NONE', 'PENDING', 'REFUNDED', 'FAILED')),
    ADD CONSTRAINT fk_customer_payment_group_split_session
        FOREIGN KEY (hotel_id, split_session_id)
        REFERENCES chair_split_session (hotel_id, id) ON DELETE RESTRICT;

ALTER TABLE customer_payment_group_order
    ADD CONSTRAINT ck_customer_payment_group_order_amount_nonnegative CHECK (amount_paise >= 0);

CREATE INDEX IF NOT EXISTS ix_customer_payment_group_split_session
    ON customer_payment_group (hotel_id, split_session_id, share_index)
    WHERE split_session_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS chair_split_unit_claim (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    split_session_id VARCHAR(96) NOT NULL,
    payment_group_id VARCHAR(96) NOT NULL,
    order_id VARCHAR(96) NOT NULL,
    order_item_id VARCHAR(96) NOT NULL,
    unit_index INTEGER NOT NULL CHECK (unit_index >= 1),
    unit_total_paise BIGINT NOT NULL CHECK (unit_total_paise >= 0),
    unit_pre_tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_pre_tax_paise >= 0),
    unit_discount_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_discount_paise >= 0),
    unit_cgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_cgst_paise >= 0),
    unit_sgst_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_sgst_paise >= 0),
    unit_vat_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_vat_paise >= 0),
    status VARCHAR(16) NOT NULL CHECK (status IN ('CLAIMED', 'PAID', 'RELEASED', 'CANCELLED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_chair_split_unit_claim_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT fk_chair_split_unit_claim_session FOREIGN KEY (hotel_id, split_session_id)
        REFERENCES chair_split_session (hotel_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_chair_split_unit_claim_group FOREIGN KEY (hotel_id, payment_group_id)
        REFERENCES customer_payment_group (hotel_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_chair_split_unit_claim_order FOREIGN KEY (hotel_id, order_id)
        REFERENCES pos_order (hotel_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_chair_split_unit_claim_item FOREIGN KEY (hotel_id, order_item_id)
        REFERENCES order_item (hotel_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_chair_split_unit_active
    ON chair_split_unit_claim (hotel_id, order_item_id, unit_index)
    WHERE status IN ('CLAIMED', 'PAID');

CREATE INDEX IF NOT EXISTS ix_chair_split_unit_claim_group
    ON chair_split_unit_claim (hotel_id, payment_group_id);

ALTER TABLE chair_split_unit_claim ENABLE ROW LEVEL SECURITY;
ALTER TABLE chair_split_unit_claim FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_isolation ON chair_split_unit_claim;
CREATE POLICY hotel_isolation ON chair_split_unit_claim
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');
GRANT SELECT, INSERT, UPDATE ON chair_split_unit_claim TO urqr_app;

-- Track walk-out remaining balance write-offs cleanly without corrupting cash drawer sums or GST totals.
ALTER TABLE pos_order
    ADD COLUMN IF NOT EXISTS write_off_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (write_off_amount >= 0),
    ADD COLUMN IF NOT EXISTS write_off_reason VARCHAR(500),
    ADD COLUMN IF NOT EXISTS write_off_by VARCHAR(96),
    ADD COLUMN IF NOT EXISTS write_off_at TIMESTAMPTZ;
