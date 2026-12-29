-- Group-scoped SaaS billing. Existing per-hotel packages stay as the fallback
-- for groups that have not opted into a SaaS subscription.
CREATE TABLE saas_plan (
    plan_code VARCHAR(32) PRIMARY KEY,
    display_name VARCHAR(80) NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    monthly_price_paise BIGINT,
    annual_price_paise BIGINT,
    max_hotels INTEGER,
    max_active_chairs_per_hotel INTEGER,
    trial_days INTEGER NOT NULL DEFAULT 0,
    enabled_modules JSONB NOT NULL DEFAULT '["CUSTOMER_QR","WAITER_MOBILE","WAITER_TABLET","KITCHEN_KDS","MANAGER_POS"]'::jsonb,
    razorpay_monthly_plan_id VARCHAR(80),
    razorpay_annual_plan_id VARCHAR(80),
    published BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_saas_plan_code CHECK (plan_code ~ '^[A-Z][A-Z0-9_]{1,31}$'),
    CONSTRAINT ck_saas_plan_prices CHECK (
        (monthly_price_paise IS NULL OR monthly_price_paise >= 0)
        AND (annual_price_paise IS NULL OR annual_price_paise >= 0)),
    CONSTRAINT ck_saas_plan_quotas CHECK (
        (max_hotels IS NULL OR max_hotels > 0)
        AND (max_active_chairs_per_hotel IS NULL OR max_active_chairs_per_hotel > 0)),
    CONSTRAINT ck_saas_plan_trial CHECK (trial_days BETWEEN 0 AND 90)
);

INSERT INTO saas_plan (plan_code, display_name, description, trial_days)
VALUES ('STARTER', 'Starter', 'For a single outlet getting started.', 14),
       ('PRO', 'Pro', 'For growing hospitality teams.', 14),
       ('ENTERPRISE', 'Enterprise', 'For multi-outlet hotel groups.', 14)
ON CONFLICT (plan_code) DO NOTHING;

-- Razorpay plan identifiers are immutable. Keep historical mappings so delayed
-- webhook events for subscriptions on an older price can still be resolved.
CREATE TABLE saas_plan_provider_price (
    provider_plan_id VARCHAR(80) PRIMARY KEY,
    plan_code VARCHAR(32) NOT NULL REFERENCES saas_plan(plan_code),
    billing_interval VARCHAR(12) NOT NULL,
    base_amount_paise BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_saas_provider_price_interval CHECK (billing_interval IN ('MONTHLY', 'ANNUAL')),
    CONSTRAINT ck_saas_provider_price_amount CHECK (base_amount_paise > 0)
);
CREATE INDEX ix_saas_provider_price_plan ON saas_plan_provider_price (plan_code, billing_interval);

CREATE TABLE saas_subscription (
    hotel_group_id VARCHAR(96) PRIMARY KEY REFERENCES hotel_group(id) ON DELETE CASCADE,
    plan_code VARCHAR(32) NOT NULL REFERENCES saas_plan(plan_code),
    billing_interval VARCHAR(12) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING_PAYMENT',
    provider_subscription_id VARCHAR(80),
    checkout_url TEXT,
    checkout_operation_id UUID,
    base_amount_paise BIGINT NOT NULL,
    current_period_start TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    trial_started_at TIMESTAMPTZ,
    trial_ends_at TIMESTAMPTZ,
    grace_ends_at TIMESTAMPTZ,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    pending_plan_code VARCHAR(32) REFERENCES saas_plan(plan_code),
    pending_interval VARCHAR(12),
    pending_change_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    version BIGINT NOT NULL DEFAULT 0,
    last_provider_event_at TIMESTAMPTZ,
    last_provider_event_id VARCHAR(100),
    last_provider_event_rank INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_saas_subscription_provider_id UNIQUE (provider_subscription_id),
    CONSTRAINT ck_saas_subscription_interval CHECK (billing_interval IN ('MONTHLY', 'ANNUAL')),
    CONSTRAINT ck_saas_subscription_pending_interval CHECK (
        pending_interval IS NULL OR pending_interval IN ('MONTHLY', 'ANNUAL')),
    CONSTRAINT ck_saas_subscription_status CHECK (status IN (
        'PENDING_PAYMENT', 'TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'SUSPENDED')),
    CONSTRAINT ck_saas_subscription_amount CHECK (base_amount_paise >= 0),
    CONSTRAINT ck_saas_subscription_version CHECK (version >= 0)
);

CREATE TABLE saas_billing_profile (
    hotel_group_id VARCHAR(96) PRIMARY KEY REFERENCES hotel_group(id) ON DELETE CASCADE,
    legal_name VARCHAR(160) NOT NULL,
    billing_email VARCHAR(254) NOT NULL,
    phone_e164 VARCHAR(20) NOT NULL,
    gstin VARCHAR(15),
    provider_customer_id VARCHAR(80),
    address_line VARCHAR(300),
    state_code VARCHAR(2),
    postal_code VARCHAR(12),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_saas_billing_profile_email CHECK (position('@' IN billing_email) > 1),
    CONSTRAINT ck_saas_billing_profile_phone CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    CONSTRAINT ck_saas_billing_profile_gstin CHECK (
        gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$')
);

-- Optional outlet-specific chair allowance multiplier. The plan's chair quota
-- remains the base; a multiplier of 1.0 preserves the normal allowance.
CREATE TABLE saas_hotel_quota (
    hotel_id VARCHAR(64) PRIMARY KEY REFERENCES hotel(id) ON DELETE CASCADE,
    hotel_group_id VARCHAR(96) NOT NULL REFERENCES hotel_group(id) ON DELETE CASCADE,
    chair_quota_multiplier NUMERIC(6,2) NOT NULL DEFAULT 1.00,
    updated_by VARCHAR(96) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_saas_hotel_quota_multiplier CHECK (chair_quota_multiplier BETWEEN 0.25 AND 10.00)
);
CREATE INDEX ix_saas_hotel_quota_group ON saas_hotel_quota (hotel_group_id, hotel_id);

CREATE TABLE saas_invoice (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    hotel_group_id VARCHAR(96) NOT NULL REFERENCES hotel_group(id) ON DELETE CASCADE,
    invoice_number VARCHAR(48) NOT NULL UNIQUE,
    provider_invoice_id VARCHAR(80),
    provider_payment_id VARCHAR(80) UNIQUE,
    billing_interval VARCHAR(12) NOT NULL,
    period_start TIMESTAMPTZ,
    period_end TIMESTAMPTZ,
    taxable_amount_paise BIGINT NOT NULL,
    gst_rate_basis_points INTEGER NOT NULL DEFAULT 1800,
    gst_amount_paise BIGINT NOT NULL,
    total_amount_paise BIGINT NOT NULL,
    sac_code VARCHAR(6) NOT NULL DEFAULT '998314',
    buyer_gstin VARCHAR(15),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_saas_invoice_interval CHECK (billing_interval IN ('MONTHLY', 'ANNUAL')),
    CONSTRAINT ck_saas_invoice_amounts CHECK (
        taxable_amount_paise >= 0 AND gst_amount_paise >= 0
        AND total_amount_paise = taxable_amount_paise + gst_amount_paise),
    CONSTRAINT ck_saas_invoice_gst CHECK (gst_rate_basis_points = 1800),
    CONSTRAINT ck_saas_invoice_sac CHECK (sac_code = '998314')
);

CREATE TABLE saas_webhook_event (
    razorpay_event_id VARCHAR(100) PRIMARY KEY,
    provider_subscription_id VARCHAR(80),
    event_type VARCHAR(80) NOT NULL,
    provider_created_at TIMESTAMPTZ NOT NULL,
    processing_status VARCHAR(16) NOT NULL DEFAULT 'RECEIVED',
    processed_at TIMESTAMPTZ,
    failure_reason VARCHAR(500),
    payload JSONB NOT NULL,
    CONSTRAINT ck_saas_webhook_status CHECK (processing_status IN ('RECEIVED', 'APPLIED', 'STALE', 'IGNORED'))
);

CREATE TABLE saas_trial_identity (
    identity_hash CHAR(64) PRIMARY KEY,
    identity_kind VARCHAR(12) NOT NULL,
    hotel_group_id VARCHAR(96) NOT NULL REFERENCES hotel_group(id) ON DELETE CASCADE,
    claim_token UUID NOT NULL,
    claimed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_saas_trial_identity_kind CHECK (identity_kind IN ('PHONE', 'GSTIN'))
);

CREATE TABLE saas_dunning_notice (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    hotel_group_id VARCHAR(96) NOT NULL REFERENCES hotel_group(id) ON DELETE CASCADE,
    stage VARCHAR(4) NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    displayed_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    delivery_status VARCHAR(16) NOT NULL DEFAULT 'QUEUED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_saas_dunning_group_stage UNIQUE (hotel_group_id, stage),
    CONSTRAINT ck_saas_dunning_stage CHECK (stage IN ('D0', 'D1', 'D3', 'D7')),
    CONSTRAINT ck_saas_dunning_delivery CHECK (delivery_status IN ('QUEUED', 'SENT', 'FAILED', 'READ'))
);

CREATE TABLE saas_audit_record (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    hotel_group_id VARCHAR(96) NOT NULL REFERENCES hotel_group(id) ON DELETE CASCADE,
    actor_id VARCHAR(96) NOT NULL,
    action VARCHAR(64) NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE saas_platform_audit_record (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id VARCHAR(96) NOT NULL,
    action VARCHAR(64) NOT NULL,
    entity_type VARCHAR(48) NOT NULL,
    entity_id VARCHAR(96) NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE dining_chair
    ADD COLUMN saas_plan_locked BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX ix_dining_chair_saas_plan_locked
    ON dining_chair (hotel_id, saas_plan_locked, chair_code)
    WHERE active AND saas_plan_locked;

-- Group-level RLS uses only the trusted group claim installed transaction-locally.
DO $$
DECLARE table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'saas_subscription', 'saas_billing_profile', 'saas_hotel_quota', 'saas_invoice',
        'saas_dunning_notice', 'saas_audit_record'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format('CREATE POLICY saas_group_scope ON %I USING '
            || '(hotel_group_id = NULLIF(current_setting(''app.hotel_group_id'', true), '''') '
            || 'OR current_setting(''app.platform_admin'', true) = ''true'') WITH CHECK '
            || '(hotel_group_id = NULLIF(current_setting(''app.hotel_group_id'', true), '''') '
            || 'OR current_setting(''app.platform_admin'', true) = ''true'')', table_name);
    END LOOP;
END;
$$;

ALTER TABLE saas_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_plan FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_plan_read ON saas_plan FOR SELECT
    USING (published OR current_setting('app.platform_admin', true) = 'true');
CREATE POLICY saas_plan_platform_manage ON saas_plan FOR ALL
    USING (current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (current_setting('app.platform_admin', true) = 'true');

ALTER TABLE saas_plan_provider_price ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_plan_provider_price FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_provider_price_read ON saas_plan_provider_price FOR SELECT
    USING (current_setting('app.platform_admin', true) = 'true'
        OR EXISTS (SELECT 1 FROM saas_plan plan
                    WHERE plan.plan_code = saas_plan_provider_price.plan_code AND plan.published));
CREATE POLICY saas_provider_price_platform_manage ON saas_plan_provider_price FOR ALL
    USING (current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (current_setting('app.platform_admin', true) = 'true');

ALTER TABLE saas_webhook_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_webhook_event FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_webhook_platform_only ON saas_webhook_event FOR ALL
    USING (current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (current_setting('app.platform_admin', true) = 'true');

ALTER TABLE saas_trial_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_trial_identity FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_trial_group_scope ON saas_trial_identity FOR ALL
    USING (hotel_group_id = NULLIF(current_setting('app.hotel_group_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_group_id = NULLIF(current_setting('app.hotel_group_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');

ALTER TABLE saas_platform_audit_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_platform_audit_record FORCE ROW LEVEL SECURITY;
CREATE POLICY saas_platform_audit_only ON saas_platform_audit_record FOR ALL
    USING (current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE, DELETE ON
    saas_plan, saas_plan_provider_price, saas_subscription, saas_billing_profile, saas_hotel_quota, saas_invoice,
    saas_webhook_event, saas_trial_identity, saas_dunning_notice,
    saas_audit_record TO urqr_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON saas_platform_audit_record TO urqr_app;
GRANT SELECT, UPDATE ON dining_chair TO urqr_app;
