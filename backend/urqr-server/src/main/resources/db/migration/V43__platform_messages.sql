CREATE TABLE platform_message (
    id UUID PRIMARY KEY,
    subject VARCHAR(160) NOT NULL,
    body VARCHAR(4000) NOT NULL,
    category VARCHAR(24) NOT NULL,
    audience VARCHAR(16) NOT NULL,
    created_by VARCHAR(254) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    valid_until TIMESTAMPTZ,
    CONSTRAINT ck_platform_message_category
        CHECK (category IN ('GENERAL', 'SUBSCRIPTION', 'FESTIVAL', 'OFFER')),
    CONSTRAINT ck_platform_message_audience
        CHECK (audience IN ('ALL', 'SELECTED')),
    CONSTRAINT ck_platform_message_valid_until
        CHECK (valid_until IS NULL OR valid_until > created_at)
);

CREATE INDEX ix_platform_message_created_desc
    ON platform_message (created_at DESC, id DESC);

CREATE TABLE platform_message_recipient (
    message_id UUID NOT NULL REFERENCES platform_message (id) ON DELETE CASCADE,
    hotel_id VARCHAR(64) NOT NULL REFERENCES hotel (id) ON DELETE CASCADE,
    read_at TIMESTAMPTZ,
    PRIMARY KEY (message_id, hotel_id)
);

CREATE INDEX ix_platform_message_recipient_hotel_message
    ON platform_message_recipient (hotel_id, message_id);

CREATE INDEX ix_platform_message_recipient_unread
    ON platform_message_recipient (hotel_id, message_id)
    WHERE read_at IS NULL;

ALTER TABLE platform_message ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_message FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_message_admin_insert ON platform_message
    FOR INSERT
    WITH CHECK (current_setting('app.platform_admin', true) = 'true');
CREATE POLICY platform_message_admin_or_recipient_read ON platform_message
    FOR SELECT
    USING (
        current_setting('app.platform_admin', true) = 'true'
        OR EXISTS (
            SELECT 1
              FROM platform_message_recipient recipient
             WHERE recipient.message_id = platform_message.id
               AND recipient.hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        )
    );

ALTER TABLE platform_message_recipient ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_message_recipient FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON platform_message_recipient
    USING (
        current_setting('app.platform_admin', true) = 'true'
        OR hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
    )
    WITH CHECK (
        current_setting('app.platform_admin', true) = 'true'
        OR hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
    );

GRANT SELECT, INSERT ON platform_message TO urqr_app;
GRANT SELECT, INSERT ON platform_message_recipient TO urqr_app;
GRANT UPDATE (read_at) ON platform_message_recipient TO urqr_app;
