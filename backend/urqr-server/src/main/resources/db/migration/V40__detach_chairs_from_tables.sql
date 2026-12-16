-- Chairs are independent ordering locations. Preserve historical order and payment table IDs,
-- but stop requiring a table relationship for chairs or new chair payment groups.
ALTER TABLE dining_chair DROP CONSTRAINT IF EXISTS fk_dining_chair_table;
ALTER TABLE dining_chair DROP CONSTRAINT IF EXISTS uk_dining_chair_table_number;
DROP INDEX IF EXISTS ix_dining_chair_table_active;
ALTER TABLE dining_chair DROP COLUMN IF EXISTS dining_table_id;
ALTER TABLE dining_chair
    ADD CONSTRAINT uk_dining_chair_section_number
    UNIQUE (hotel_id, section_code, chair_number);

ALTER TABLE customer_payment_group
    ALTER COLUMN dining_table_id DROP NOT NULL,
    ADD COLUMN chair_id VARCHAR(96);
ALTER TABLE customer_payment_group
    ADD CONSTRAINT fk_customer_payment_group_chair
    FOREIGN KEY (hotel_id, chair_id) REFERENCES dining_chair (hotel_id, id) ON DELETE RESTRICT;
ALTER TABLE customer_payment_group
    ADD CONSTRAINT ck_customer_payment_group_scope
    CHECK (num_nonnulls(dining_table_id, chair_id) = 1);
