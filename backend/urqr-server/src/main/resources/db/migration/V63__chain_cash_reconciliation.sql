-- Daily cash close records supply the counted-cash side of the chain variance.
-- Expected cash stays derived from settled CASH tender rows.
CREATE TABLE chain_cash_reconciliation (
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    business_date DATE NOT NULL,
    counted_cash NUMERIC(14,2) NOT NULL,
    recorded_by VARCHAR(96) NOT NULL,
    note VARCHAR(500),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (hotel_id, business_date),
    CONSTRAINT ck_chain_cash_count_nonnegative CHECK (counted_cash >= 0)
);

ALTER TABLE chain_cash_reconciliation ENABLE ROW LEVEL SECURITY;
ALTER TABLE chain_cash_reconciliation FORCE ROW LEVEL SECURITY;
CREATE POLICY chain_cash_group_scope ON chain_cash_reconciliation
    USING (current_setting('app.platform_admin', true) = 'true' OR EXISTS (
        SELECT 1 FROM hotel h WHERE h.id = chain_cash_reconciliation.hotel_id
          AND h.hotel_group_id = NULLIF(current_setting('app.hotel_group_id', true), '')
    ))
    WITH CHECK (current_setting('app.platform_admin', true) = 'true' OR EXISTS (
        SELECT 1 FROM hotel h WHERE h.id = chain_cash_reconciliation.hotel_id
          AND h.hotel_group_id = NULLIF(current_setting('app.hotel_group_id', true), '')
    ));
GRANT SELECT, INSERT, UPDATE ON chain_cash_reconciliation TO urqr_app;
