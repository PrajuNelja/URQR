-- Cancellation reason already exists on pos_order. Add its timestamp without
-- rewriting the applied V15 migration or changing existing order records.
ALTER TABLE pos_order
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
