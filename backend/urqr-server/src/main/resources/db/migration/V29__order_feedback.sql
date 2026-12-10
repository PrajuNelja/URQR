CREATE TABLE order_feedback (
    id VARCHAR(96) PRIMARY KEY,
    hotel_id VARCHAR(64) NOT NULL,
    order_id VARCHAR(96) NOT NULL UNIQUE,
    rating SMALLINT NOT NULL,
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT ck_order_feedback_rating CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT ck_order_feedback_tags_array CHECK (jsonb_typeof(tags) = 'array'),
    CONSTRAINT fk_order_feedback_hotel_order
        FOREIGN KEY (hotel_id, order_id)
        REFERENCES pos_order (hotel_id, id)
        ON DELETE CASCADE
);

CREATE INDEX ix_order_feedback_hotel_created
    ON order_feedback (hotel_id, created_at DESC);

ALTER TABLE order_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_feedback FORCE ROW LEVEL SECURITY;
CREATE POLICY hotel_isolation ON order_feedback
    USING (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true')
    WITH CHECK (hotel_id = NULLIF(current_setting('app.hotel_id', true), '')
        OR current_setting('app.platform_admin', true) = 'true');

GRANT SELECT, INSERT, UPDATE ON order_feedback TO urqr_app;
