-- Keep persisted payment methods aligned with the PaymentMethod enum.
ALTER TABLE payment
    DROP CONSTRAINT IF EXISTS payment_method_check;

ALTER TABLE payment
    ADD CONSTRAINT payment_method_check
    CHECK (method IN ('CASH', 'UPI', 'CARD'));
