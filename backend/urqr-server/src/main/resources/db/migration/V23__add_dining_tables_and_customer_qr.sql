-- Customer QR table registry. The migration is safe to rerun against the
-- earlier V23 shape used by local databases as well as a clean database.
CREATE TABLE IF NOT EXISTS dining_table (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel (id) ON DELETE CASCADE,
    table_code VARCHAR(32) NOT NULL,
    label VARCHAR(64) NOT NULL,
    qr_token VARCHAR(128),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_dining_table_hotel_code UNIQUE (hotel_id, table_code),
    CONSTRAINT uk_dining_table_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT ck_dining_table_code_nonblank CHECK (length(btrim(table_code)) > 0),
    CONSTRAINT ck_dining_table_label_nonblank CHECK (length(btrim(label)) > 0)
);

-- Earlier V23 deployments used table_label VARCHAR(80) and table_code
-- VARCHAR(40). Rename the data column, then bring both limits to the contract.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = 'dining_table'
           AND column_name = 'table_label'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = 'dining_table'
           AND column_name = 'label'
    ) THEN
        ALTER TABLE dining_table RENAME COLUMN table_label TO label;
    END IF;
END;
$$;

ALTER TABLE dining_table ADD COLUMN IF NOT EXISTS label VARCHAR(64);
ALTER TABLE dining_table ADD COLUMN IF NOT EXISTS qr_token VARCHAR(128);
ALTER TABLE dining_table ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE dining_table ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE dining_table ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE dining_table ALTER COLUMN table_code TYPE VARCHAR(32) USING table_code::VARCHAR(32);
ALTER TABLE dining_table ALTER COLUMN label TYPE VARCHAR(64) USING label::VARCHAR(64);
ALTER TABLE dining_table ALTER COLUMN active SET DEFAULT TRUE;
ALTER TABLE dining_table ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE dining_table ALTER COLUMN updated_at SET DEFAULT now();

UPDATE dining_table
   SET qr_token = gen_random_uuid()::text
 WHERE qr_token IS NULL OR btrim(qr_token) = '';
ALTER TABLE dining_table ALTER COLUMN qr_token SET NOT NULL;
ALTER TABLE dining_table ALTER COLUMN label SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'dining_table'::regclass
                    AND conname = 'uk_dining_table_hotel_code') THEN
        ALTER TABLE dining_table ADD CONSTRAINT uk_dining_table_hotel_code UNIQUE (hotel_id, table_code);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'dining_table'::regclass
                    AND conname = 'uk_dining_table_hotel_id') THEN
        ALTER TABLE dining_table ADD CONSTRAINT uk_dining_table_hotel_id UNIQUE (hotel_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'dining_table'::regclass
                    AND conname = 'uk_dining_table_qr_token') THEN
        ALTER TABLE dining_table ADD CONSTRAINT uk_dining_table_qr_token UNIQUE (qr_token);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'dining_table'::regclass
                    AND conname = 'ck_dining_table_code_nonblank') THEN
        ALTER TABLE dining_table ADD CONSTRAINT ck_dining_table_code_nonblank
            CHECK (length(btrim(table_code)) > 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'dining_table'::regclass
                    AND conname = 'ck_dining_table_label_nonblank') THEN
        ALTER TABLE dining_table ADD CONSTRAINT ck_dining_table_label_nonblank
            CHECK (length(btrim(label)) > 0);
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS ix_dining_table_hotel_active
    ON dining_table (hotel_id, active, table_code);

ALTER TABLE dining_table ENABLE ROW LEVEL SECURITY;
ALTER TABLE dining_table FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_isolation ON dining_table;
CREATE POLICY hotel_isolation ON dining_table
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
           OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
                OR current_setting('app.platform_admin', true) = 'true');
DROP TRIGGER IF EXISTS trg_dining_table_updated_at ON dining_table;
CREATE TRIGGER trg_dining_table_updated_at
    BEFORE UPDATE ON dining_table FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE ON dining_table TO urqr_app;

-- POS orders retain the POS source by default. Older V23 deployments used
-- dining_table_id, order_source='CUSTOMER', and lacked idempotency hashes.
ALTER TABLE pos_order ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS order_source VARCHAR(24) NOT NULL DEFAULT 'POS';
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS customer_name VARCHAR(120);
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(32);
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS tracking_token_hash VARCHAR(64);
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS idempotency_key_hash VARCHAR(64);
ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS idempotency_request_hash VARCHAR(64);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = 'pos_order'
           AND column_name = 'dining_table_id'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name = 'pos_order'
           AND column_name = 'table_id'
    ) THEN
        ALTER TABLE pos_order RENAME COLUMN dining_table_id TO table_id;
    END IF;
END;
$$;

ALTER TABLE pos_order ADD COLUMN IF NOT EXISTS table_id VARCHAR(96);
ALTER TABLE pos_order ALTER COLUMN order_source TYPE VARCHAR(24) USING order_source::VARCHAR(24);
ALTER TABLE pos_order ALTER COLUMN order_source SET DEFAULT 'POS';
ALTER TABLE pos_order ALTER COLUMN order_source SET NOT NULL;
ALTER TABLE pos_order ALTER COLUMN customer_name TYPE VARCHAR(120) USING customer_name::VARCHAR(120);
ALTER TABLE pos_order ALTER COLUMN customer_phone TYPE VARCHAR(32) USING customer_phone::VARCHAR(32);
ALTER TABLE pos_order DROP CONSTRAINT IF EXISTS ck_pos_order_source;
ALTER TABLE pos_order DROP CONSTRAINT IF EXISTS ck_pos_order_customer_qr_fields;
UPDATE pos_order SET order_source = 'QR_CUSTOMER' WHERE order_source = 'CUSTOMER';
UPDATE pos_order
   SET idempotency_key_hash = COALESCE(idempotency_key_hash,
           md5('legacy-key:' || id) || md5('legacy-key-2:' || id)),
       idempotency_request_hash = COALESCE(idempotency_request_hash,
           md5('legacy-request:' || id) || md5('legacy-request-2:' || id))
 WHERE order_source = 'QR_CUSTOMER'
   AND (idempotency_key_hash IS NULL OR idempotency_request_hash IS NULL);

ALTER TABLE pos_order DROP CONSTRAINT IF EXISTS fk_pos_order_dining_table;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'pos_order'::regclass
                    AND conname = 'fk_pos_order_dining_table') THEN
        ALTER TABLE pos_order ADD CONSTRAINT fk_pos_order_dining_table
            FOREIGN KEY (table_id) REFERENCES dining_table (id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'pos_order'::regclass
                    AND conname = 'ck_pos_order_source') THEN
        ALTER TABLE pos_order ADD CONSTRAINT ck_pos_order_source
            CHECK (order_source IN ('POS', 'QR_CUSTOMER'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'pos_order'::regclass
                    AND conname = 'ck_pos_order_customer_qr_fields') THEN
        ALTER TABLE pos_order ADD CONSTRAINT ck_pos_order_customer_qr_fields CHECK (
            (order_source = 'POS' AND tracking_token_hash IS NULL
                AND idempotency_key_hash IS NULL AND idempotency_request_hash IS NULL)
            OR (order_source = 'QR_CUSTOMER' AND table_id IS NOT NULL
                AND tracking_token_hash IS NOT NULL AND idempotency_key_hash IS NOT NULL
                AND idempotency_request_hash IS NOT NULL)
        );
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS ix_pos_order_hotel_dining_table_created
    ON pos_order (hotel_id, table_id, created_at DESC)
    WHERE table_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uk_pos_order_customer_idempotency
    ON pos_order (hotel_id, table_id, idempotency_key_hash)
    WHERE idempotency_key_hash IS NOT NULL;

-- Customer-facing catalog metadata used by the QR menu response.
ALTER TABLE menu_item
    ADD COLUMN IF NOT EXISTS is_vegetarian BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS description VARCHAR(500);

-- Preserve notes and optional add-on selections with each customer line.
ALTER TABLE order_item
    ADD COLUMN IF NOT EXISTS customer_note VARCHAR(500),
    ADD COLUMN IF NOT EXISTS addons JSONB NOT NULL DEFAULT '[]'::jsonb;
