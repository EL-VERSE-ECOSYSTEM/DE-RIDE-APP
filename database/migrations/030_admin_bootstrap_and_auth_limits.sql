-- Bootstrap identities are allow-listed separately from normal public sign-up.
-- The account password is supplied out of band to cmd/admin-bootstrap and is
-- stored only as an Argon2id hash.
CREATE TABLE IF NOT EXISTS admin_bootstrap_allowlist (
    email citext PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO admin_bootstrap_allowlist(email)
VALUES ('ixoralyon013@gmail.com')
ON CONFLICT (email) DO NOTHING;

-- Store only a keyed digest of a normalized email address, never the address
-- or password. This applies the login limit consistently across API instances.
CREATE TABLE IF NOT EXISTS auth_login_attempts (
    email_hash text PRIMARY KEY,
    window_started_at timestamptz NOT NULL DEFAULT now(),
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)
);

CREATE INDEX IF NOT EXISTS auth_login_attempts_window_idx
    ON auth_login_attempts(window_started_at);

CREATE TABLE IF NOT EXISTS auth_registration_attempts (
    email_hash text PRIMARY KEY,
    window_started_at timestamptz NOT NULL DEFAULT now(),
    attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0)
);

CREATE INDEX IF NOT EXISTS auth_registration_attempts_window_idx
    ON auth_registration_attempts(window_started_at);
