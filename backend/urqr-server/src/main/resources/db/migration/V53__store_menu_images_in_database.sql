CREATE TABLE IF NOT EXISTS menu_item_image (
    image_name VARCHAR(64) PRIMARY KEY,
    media_type VARCHAR(64) NOT NULL,
    image_data BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_menu_item_image_size CHECK (octet_length(image_data) BETWEEN 1 AND 5242880),
    CONSTRAINT ck_menu_item_image_media_type CHECK (media_type IN ('image/jpeg', 'image/png', 'image/gif'))
);
