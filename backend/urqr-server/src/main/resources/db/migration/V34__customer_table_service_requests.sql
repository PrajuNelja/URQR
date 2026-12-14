CREATE TABLE customer_service_request (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel (id) ON DELETE CASCADE,
    table_id VARCHAR(96) NOT NULL,
    request_type VARCHAR(32) NOT NULL,
    message VARCHAR(500) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    attended_at TIMESTAMPTZ,
    attended_by VARCHAR(64),
    CONSTRAINT ck_customer_service_request_type
        CHECK (request_type IN ('WAITER_CALL', 'BILL_SETTLEMENT')),
    CONSTRAINT ck_customer_service_request_status
        CHECK (status IN ('OPEN', 'ATTENDED')),
    CONSTRAINT fk_customer_service_request_table
        FOREIGN KEY (hotel_id, table_id)
        REFERENCES dining_table (hotel_id, id) ON DELETE CASCADE
);

CREATE INDEX ix_customer_service_request_open
    ON customer_service_request (hotel_id, created_at)
    WHERE status = 'OPEN';
CREATE INDEX ix_customer_service_request_table
    ON customer_service_request (hotel_id, table_id, created_at DESC);

ALTER TABLE customer_service_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_service_request FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON customer_service_request
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE ON customer_service_request TO urqr_app;
