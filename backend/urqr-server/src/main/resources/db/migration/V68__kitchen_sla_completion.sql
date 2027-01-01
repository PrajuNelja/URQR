-- Existing stations stop the cooking clock when preparation finishes.
ALTER TABLE kitchen_sla_policy ADD COLUMN completion_state VARCHAR(12) NOT NULL DEFAULT 'READY'
    CHECK (completion_state IN ('READY', 'SERVED'));
