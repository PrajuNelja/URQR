CREATE TABLE chair_merge_request (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    requested_by VARCHAR(96) NOT NULL,
    chair_codes JSONB NOT NULL,
    target_chair_code VARCHAR(32) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    state VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    idempotency_key VARCHAR(96) NOT NULL,
    request_digest VARCHAR(64) NOT NULL,
    decided_by VARCHAR(96),
    bill_group_id VARCHAR(96),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_chair_merge_request_hotel_id UNIQUE (hotel_id, id),
    CONSTRAINT uk_chair_merge_request_idempotency UNIQUE (hotel_id, idempotency_key),
    CONSTRAINT fk_chair_merge_request_requester FOREIGN KEY (hotel_id, requested_by)
        REFERENCES staff_user (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_chair_merge_request_decider FOREIGN KEY (hotel_id, decided_by)
        REFERENCES staff_user (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_chair_merge_request_bill_group FOREIGN KEY (hotel_id, bill_group_id)
        REFERENCES chair_bill_group (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_chair_merge_request_state CHECK
        (state IN ('PENDING', 'REJECTED', 'ESCALATED', 'APPROVED', 'EXECUTED', 'EXPIRED', 'CANCELLED')),
    CONSTRAINT ck_chair_merge_request_chairs CHECK
        (jsonb_typeof(chair_codes) = 'array' AND jsonb_array_length(chair_codes) BETWEEN 2 AND 10)
);

CREATE INDEX ix_chair_merge_request_waiter_inbox
    ON chair_merge_request (hotel_id, requested_by, state, created_at DESC);
CREATE INDEX ix_chair_merge_request_expiry
    ON chair_merge_request (hotel_id, expires_at) WHERE state = 'PENDING';

CREATE TABLE chair_merge_approval (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel(id) ON DELETE CASCADE,
    merge_request_id VARCHAR(96) NOT NULL,
    waiter_id VARCHAR(96) NOT NULL,
    state VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT uk_chair_merge_approval_waiter UNIQUE (hotel_id, merge_request_id, waiter_id),
    CONSTRAINT fk_chair_merge_approval_request FOREIGN KEY (hotel_id, merge_request_id)
        REFERENCES chair_merge_request (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_chair_merge_approval_waiter FOREIGN KEY (hotel_id, waiter_id)
        REFERENCES staff_user (hotel_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_chair_merge_approval_state CHECK
        (state IN ('PENDING', 'ACCEPTED', 'REJECTED', 'SUPERSEDED')),
    CONSTRAINT ck_chair_merge_approval_response CHECK
        ((state IN ('PENDING', 'SUPERSEDED') AND responded_at IS NULL)
         OR (state IN ('ACCEPTED', 'REJECTED') AND responded_at IS NOT NULL))
);

CREATE INDEX ix_chair_merge_approval_waiter_inbox
    ON chair_merge_approval (hotel_id, waiter_id, state, created_at DESC);

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['chair_merge_request', 'chair_merge_approval'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format(
            'CREATE POLICY hotel_isolation ON %I USING (hotel_id = NULLIF(current_setting(''app.hotel_id'', true), '''') OR current_setting(''app.platform_admin'', true) = ''true'') WITH CHECK (hotel_id = NULLIF(current_setting(''app.hotel_id'', true), '''') OR current_setting(''app.platform_admin'', true) = ''true'')',
            table_name);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO urqr_app', table_name);
    END LOOP;
END;
$$;
