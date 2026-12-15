ALTER TABLE customer_service_request
    ALTER COLUMN table_id DROP NOT NULL,
    ADD COLUMN chair_id VARCHAR(96);

ALTER TABLE customer_service_request
    ADD CONSTRAINT fk_customer_service_request_chair
        FOREIGN KEY (hotel_id, chair_id)
        REFERENCES dining_chair (hotel_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT ck_customer_service_request_location
        CHECK (num_nonnulls(table_id, chair_id) = 1);

CREATE INDEX ix_customer_service_request_chair
    ON customer_service_request (hotel_id, chair_id, status, created_at DESC);
