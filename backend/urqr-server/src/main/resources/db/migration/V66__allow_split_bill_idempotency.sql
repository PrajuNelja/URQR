ALTER TABLE chair_operation_idempotency
    DROP CONSTRAINT IF EXISTS ck_chair_operation_kind;

ALTER TABLE chair_operation_idempotency
    ADD CONSTRAINT ck_chair_operation_kind
    CHECK (operation IN ('TRANSFER', 'MERGE', 'SPLIT', 'SPLIT_BILL_GROUP'));
