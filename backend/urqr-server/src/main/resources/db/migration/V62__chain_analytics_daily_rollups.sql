-- Keep historical group analytics off the live order tables. Today remains a
-- live delta in the report; these rows are refreshed asynchronously.
CREATE TABLE chain_analytics_rollup_queue (
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    business_date DATE NOT NULL,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    attempts INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (hotel_id, business_date),
    CONSTRAINT ck_chain_analytics_rollup_attempts CHECK (attempts >= 0)
);

CREATE TABLE chain_analytics_daily_rollup (
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    business_date DATE NOT NULL,
    paid_order_count BIGINT NOT NULL DEFAULT 0,
    cancelled_order_count BIGINT NOT NULL DEFAULT 0,
    gross_sales NUMERIC(14,2) NOT NULL DEFAULT 0,
    refunded_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    net_sales NUMERIC(14,2) NOT NULL DEFAULT 0,
    tax_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    discount_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    chair_turns BIGINT NOT NULL DEFAULT 0,
    average_chair_turn_seconds NUMERIC(14,2) NOT NULL DEFAULT 0,
    refreshed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (hotel_id, business_date)
);

CREATE TABLE chain_analytics_tender_rollup (
    hotel_id VARCHAR(64) NOT NULL,
    business_date DATE NOT NULL,
    method VARCHAR(24) NOT NULL,
    amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    order_count BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (hotel_id, business_date, method),
    FOREIGN KEY (hotel_id, business_date)
        REFERENCES chain_analytics_daily_rollup(hotel_id, business_date) ON DELETE CASCADE
);

CREATE TABLE chain_analytics_item_rollup (
    hotel_id VARCHAR(64) NOT NULL,
    business_date DATE NOT NULL,
    item_key VARCHAR(200) NOT NULL,
    item_name VARCHAR(160) NOT NULL,
    quantity BIGINT NOT NULL DEFAULT 0,
    sales_ex_tax NUMERIC(14,2) NOT NULL DEFAULT 0,
    tax_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    PRIMARY KEY (hotel_id, business_date, item_key),
    FOREIGN KEY (hotel_id, business_date)
        REFERENCES chain_analytics_daily_rollup(hotel_id, business_date) ON DELETE CASCADE
);

CREATE INDEX ix_chain_analytics_rollup_requested
    ON chain_analytics_rollup_queue (requested_at, hotel_id, business_date);

DO $$
DECLARE table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'chain_analytics_daily_rollup', 'chain_analytics_tender_rollup', 'chain_analytics_item_rollup'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format(
            'CREATE POLICY chain_analytics_group_scope ON %I USING ('
            || 'current_setting(''app.platform_admin'', true) = ''true'' OR EXISTS ('
            || 'SELECT 1 FROM hotel h WHERE h.id = %I.hotel_id AND '
            || 'h.hotel_group_id = NULLIF(current_setting(''app.hotel_group_id'', true), ''''))) '
            || 'WITH CHECK (current_setting(''app.platform_admin'', true) = ''true'' OR EXISTS ('
            || 'SELECT 1 FROM hotel h WHERE h.id = %I.hotel_id AND '
            || 'h.hotel_group_id = NULLIF(current_setting(''app.hotel_group_id'', true), '''')))',
            table_name, table_name, table_name);
    END LOOP;
END;
$$;

ALTER TABLE chain_analytics_rollup_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE chain_analytics_rollup_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY chain_analytics_queue_write_hotel ON chain_analytics_rollup_queue
    FOR INSERT WITH CHECK (
        hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');
CREATE POLICY chain_analytics_queue_read_hotel ON chain_analytics_rollup_queue
    FOR SELECT USING (
        hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');
CREATE POLICY chain_analytics_queue_update_hotel ON chain_analytics_rollup_queue
    FOR UPDATE USING (
        hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (
        hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');
CREATE POLICY chain_analytics_queue_worker ON chain_analytics_rollup_queue
    FOR ALL USING (current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE, DELETE ON chain_analytics_daily_rollup,
    chain_analytics_tender_rollup, chain_analytics_item_rollup TO urqr_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON chain_analytics_rollup_queue TO urqr_app;

CREATE OR REPLACE FUNCTION enqueue_chain_analytics_rollup(p_hotel_id VARCHAR, p_at TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE business_day DATE;
BEGIN
    SELECT (p_at AT TIME ZONE h.timezone - COALESCE(h.day_cutoff, TIME '00:00'))::date
      INTO business_day FROM hotel h WHERE h.id = p_hotel_id;
    IF business_day IS NOT NULL THEN
        INSERT INTO chain_analytics_rollup_queue (hotel_id, business_date, requested_at)
        VALUES (p_hotel_id, business_day, clock_timestamp())
        ON CONFLICT (hotel_id, business_date)
        DO UPDATE SET requested_at = EXCLUDED.requested_at;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION enqueue_chain_analytics_order_change()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    PERFORM enqueue_chain_analytics_rollup(NEW.hotel_id, NEW.created_at);
    IF NEW.status = 'CANCELLED' THEN
        PERFORM enqueue_chain_analytics_rollup(NEW.hotel_id, COALESCE(NEW.cancelled_at, NEW.updated_at));
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enqueue_chain_analytics_payment_change()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE order_created_at TIMESTAMPTZ;
BEGIN
    SELECT created_at INTO order_created_at FROM pos_order
     WHERE hotel_id = NEW.hotel_id AND id = NEW.order_id;
    IF order_created_at IS NOT NULL THEN
        PERFORM enqueue_chain_analytics_rollup(NEW.hotel_id, order_created_at);
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enqueue_chain_analytics_item_change()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE order_created_at TIMESTAMPTZ;
BEGIN
    SELECT created_at INTO order_created_at FROM pos_order
     WHERE hotel_id = NEW.hotel_id AND id = NEW.order_id;
    IF order_created_at IS NOT NULL THEN
        PERFORM enqueue_chain_analytics_rollup(NEW.hotel_id, order_created_at);
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_chain_analytics_order_queue
    AFTER INSERT OR UPDATE OF status, payment_status, refund_status, refunded_amount, grand_total,
        tax_total, discount_total, cancelled_at, vacated_at ON pos_order
    FOR EACH ROW EXECUTE FUNCTION enqueue_chain_analytics_order_change();
CREATE TRIGGER trg_chain_analytics_payment_queue
    AFTER INSERT OR UPDATE OF amount, refund_status, refunded_at ON payment
    FOR EACH ROW EXECUTE FUNCTION enqueue_chain_analytics_payment_change();
CREATE TRIGGER trg_chain_analytics_item_queue
    AFTER INSERT OR UPDATE OF quantity, line_total, tax_cgst, tax_sgst, tax_vat,
        canonical_sku_snapshot, name_snapshot, kitchen_status ON order_item
    FOR EACH ROW EXECUTE FUNCTION enqueue_chain_analytics_item_change();

-- Seed the supported 90-day reporting window without making request handlers
-- perform the first historical aggregation.
INSERT INTO chain_analytics_rollup_queue (hotel_id, business_date)
SELECT DISTINCT h.id, (o.created_at AT TIME ZONE h.timezone - COALESCE(h.day_cutoff, TIME '00:00'))::date
  FROM pos_order o JOIN hotel h ON h.id = o.hotel_id
 WHERE o.created_at >= clock_timestamp() - INTERVAL '91 days'
ON CONFLICT (hotel_id, business_date) DO NOTHING;
