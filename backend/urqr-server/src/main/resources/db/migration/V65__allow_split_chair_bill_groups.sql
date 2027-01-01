ALTER TABLE chair_bill_group
    DROP CONSTRAINT IF EXISTS ck_chair_bill_group_status;

ALTER TABLE chair_bill_group
    ADD CONSTRAINT ck_chair_bill_group_status
    CHECK (status IN ('OPEN', 'SETTLED', 'CANCELLED', 'SPLIT'));
