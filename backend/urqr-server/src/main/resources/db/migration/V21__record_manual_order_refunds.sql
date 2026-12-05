ALTER TABLE pos_order
    ADD COLUMN refund_status VARCHAR(20) NOT NULL DEFAULT 'NONE',
    ADD COLUMN refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN refund_confirmed_by VARCHAR(96),
    ADD COLUMN refund_confirmed_at TIMESTAMPTZ;

ALTER TABLE payment
    ADD COLUMN refund_status VARCHAR(20) NOT NULL DEFAULT 'NONE',
    ADD COLUMN refunded_at TIMESTAMPTZ;

ALTER TABLE pos_order
    ADD CONSTRAINT ck_pos_order_refund_state
        CHECK (
            refund_status IN ('NONE', 'REFUNDED')
            AND refunded_amount >= 0
            AND (
                (refund_status = 'NONE' AND refunded_amount = 0
                    AND refund_confirmed_by IS NULL AND refund_confirmed_at IS NULL)
                OR
                (refund_status = 'REFUNDED' AND refunded_amount > 0
                    AND refund_confirmed_by IS NOT NULL AND refund_confirmed_at IS NOT NULL)
            )
        ) NOT VALID;

ALTER TABLE payment
    ADD CONSTRAINT ck_payment_refund_state
        CHECK (
            refund_status IN ('NONE', 'REFUNDED')
            AND (
                (refund_status = 'NONE' AND refunded_at IS NULL)
                OR
                (refund_status = 'REFUNDED' AND refunded_at IS NOT NULL)
            )
        ) NOT VALID;
