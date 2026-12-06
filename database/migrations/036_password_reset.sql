-- Password recovery. Only a SHA-256 digest of the emailed token is stored, the
-- token is single-use, and every reset revokes existing refresh sessions.
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx
    ON password_reset_tokens(user_id, expires_at);

-- Per-address throttle for reset emails so the endpoint cannot be used to
-- flood an inbox. Rows are pruned by the API maintenance worker.
CREATE TABLE IF NOT EXISTS auth_password_reset_attempts (
    email_hash text PRIMARY KEY,
    window_started_at timestamptz NOT NULL DEFAULT now(),
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)
);

CREATE INDEX IF NOT EXISTS auth_password_reset_attempts_window_idx
    ON auth_password_reset_attempts(window_started_at);
