-- Persist one provider/cash payment over several guest orders at one table.
CREATE TABLE customer_payment_group (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    dining_table_id VARCHAR(96) NOT NULL REFERENCES dining_table(id) ON DELETE RESTRICT,
    idempotency_digest VARCHAR(64) NOT NULL,
    request_digest VARCHAR(64) NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    currency_code VARCHAR(3) NOT NULL,
    payment_method VARCHAR(8) NOT NULL CHECK (payment_method IN ('CASH', 'UPI', 'CARD')),
    status VARCHAR(24) NOT NULL CHECK (status IN
        ('PENDING', 'PAYMENT_FAILED', 'AWAITING_CASH', 'CAPTURED', 'CASH_CONFIRMED', 'REFUNDED', 'EXPIRED')),
    provider_transaction_id VARCHAR(120),
    provider_payment_id VARCHAR(120),
    payment_url TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    cash_confirmed_by VARCHAR(96),
    cash_confirmed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_customer_payment_group_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT uk_customer_payment_group_idempotency UNIQUE (hotel_id, idempotency_digest)
);

CREATE UNIQUE INDEX uk_customer_payment_group_provider_transaction
    ON customer_payment_group (provider_transaction_id)
    WHERE provider_transaction_id IS NOT NULL;
CREATE UNIQUE INDEX uk_customer_payment_group_provider_payment
    ON customer_payment_group (provider_payment_id)
    WHERE provider_payment_id IS NOT NULL;
CREATE INDEX ix_customer_payment_group_expiry
    ON customer_payment_group (hotel_id, status, expires_at);

CREATE TABLE customer_payment_group_order (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    payment_group_id VARCHAR(96) NOT NULL,
    order_id VARCHAR(96) NOT NULL,
    amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
    payment_reference_no VARCHAR(120) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_customer_payment_group_order UNIQUE (hotel_id, payment_group_id, order_id),
    CONSTRAINT uk_customer_payment_group_order_reference UNIQUE (hotel_id, payment_reference_no),
    CONSTRAINT fk_customer_payment_group_order_group FOREIGN KEY (hotel_id, payment_group_id)
        REFERENCES customer_payment_group (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_customer_payment_group_order_order FOREIGN KEY (hotel_id, order_id)
        REFERENCES pos_order (hotel_id, id) ON DELETE RESTRICT
);

CREATE INDEX ix_customer_payment_group_order_order
    ON customer_payment_group_order (hotel_id, order_id, payment_group_id);

ALTER TABLE customer_payment_group ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_payment_group FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON customer_payment_group
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');
GRANT SELECT, INSERT, UPDATE ON customer_payment_group TO urqr_app;

ALTER TABLE customer_payment_group_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_payment_group_order FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON customer_payment_group_order
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');
GRANT SELECT, INSERT, UPDATE ON customer_payment_group_order TO urqr_app;

ALTER TABLE pos_order ADD COLUMN active_customer_payment_group_id VARCHAR(96);
ALTER TABLE pos_order ADD CONSTRAINT fk_pos_order_active_customer_payment_group
    FOREIGN KEY (hotel_id, active_customer_payment_group_id)
    REFERENCES customer_payment_group (hotel_id, id) ON DELETE RESTRICT;
CREATE INDEX ix_pos_order_active_customer_payment_group
    ON pos_order (hotel_id, active_customer_payment_group_id)
    WHERE active_customer_payment_group_id IS NOT NULL;
