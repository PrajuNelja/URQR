-- Multi-hotel owner (PROPERTY_ADMIN) accounts scoped to a hotel_group.

CREATE TABLE property_admin (
    id VARCHAR(64) PRIMARY KEY,
    hotel_group_id VARCHAR(96) NOT NULL REFERENCES hotel_group (id),
    username VARCHAR(80) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(120),
    email VARCHAR(254),
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_by VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_property_admin_username UNIQUE (username),
    CONSTRAINT ck_property_admin_username_nonblank CHECK (length(btrim(username)) > 0),
    CONSTRAINT ck_property_admin_status CHECK (status IN ('ACTIVE', 'SUSPENDED'))
);

CREATE INDEX ix_property_admin_group_id
    ON property_admin (hotel_group_id);

GRANT SELECT, INSERT, UPDATE ON property_admin TO urqr_app;
