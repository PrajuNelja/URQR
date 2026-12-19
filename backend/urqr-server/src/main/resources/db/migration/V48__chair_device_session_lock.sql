ALTER TABLE dining_chair
    ADD COLUMN IF NOT EXISTS active_session_token_hash VARCHAR(64) NULL,
    ADD COLUMN IF NOT EXISTS session_locked_at TIMESTAMPTZ NULL;
