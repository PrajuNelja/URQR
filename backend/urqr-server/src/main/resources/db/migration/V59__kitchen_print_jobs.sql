-- Isolated, opt-in kitchen print outbox. Existing tables remain unchanged.
CREATE TABLE kitchen_print_job (
    hotel_id varchar(64) NOT NULL,
    job_id varchar(64) NOT NULL,
    order_id varchar(96) NOT NULL,
    ticket_id varchar(96) NOT NULL,
    round_number integer NOT NULL CHECK (round_number > 0),
    station_id varchar(32) NOT NULL,
    printer_id varchar(64),
    node_id varchar(64) NOT NULL,
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    status varchar(16) NOT NULL CHECK (status IN
        ('PENDING','CLAIMED','QUEUED','SENT','UNKNOWN','BLOCKED','CANCELLED')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    last_message varchar(256),
    PRIMARY KEY (hotel_id, job_id),
    UNIQUE (hotel_id, ticket_id, station_id)
);

CREATE INDEX kitchen_print_job_dispatch_idx
    ON kitchen_print_job (hotel_id, node_id, next_attempt_at, created_at)
    WHERE status IN ('PENDING','CLAIMED','QUEUED');

ALTER TABLE kitchen_print_job ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_print_job FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON kitchen_print_job
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');
GRANT SELECT, INSERT, UPDATE ON kitchen_print_job TO urqr_app;
