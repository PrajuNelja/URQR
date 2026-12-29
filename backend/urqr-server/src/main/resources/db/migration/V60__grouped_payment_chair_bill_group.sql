-- Let grouped payments bind to a Manager-created chair bill group.
ALTER TABLE customer_payment_group
    ADD COLUMN IF NOT EXISTS chair_bill_group_id VARCHAR(96);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'customer_payment_group'::regclass
                      AND conname = 'fk_customer_payment_group_chair_bill_group') THEN
        ALTER TABLE customer_payment_group
            ADD CONSTRAINT fk_customer_payment_group_chair_bill_group
            FOREIGN KEY (hotel_id, chair_bill_group_id)
            REFERENCES chair_bill_group (hotel_id, id) ON DELETE RESTRICT;
    END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS ix_customer_payment_group_chair_bill_group
    ON customer_payment_group (hotel_id, chair_bill_group_id, created_at DESC)
    WHERE chair_bill_group_id IS NOT NULL;
