-- Wallet security (v1.1): a withdrawal PIN, per-wallet lock, brute-force
-- lockout state and an email-alert preference. Transaction rows also carry the
-- platform fee and the amount that was actually paid out so the ledger can
-- explain the difference between the debit and the bank payout.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS wallet_pin_hash text,
  ADD COLUMN IF NOT EXISTS wallet_pin_set_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_wallet_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS wallet_locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS wallet_pin_failed_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wallet_pin_locked_until timestamptz,
  ADD COLUMN IF NOT EXISTS email_alerts boolean NOT NULL DEFAULT true;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_wallet_pin_failed_attempts_check;
ALTER TABLE users
  ADD CONSTRAINT users_wallet_pin_failed_attempts_check CHECK (wallet_pin_failed_attempts >= 0);

ALTER TABLE ledger_entries
  ADD COLUMN IF NOT EXISTS platform_fee_ngn bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payout_amount_ngn bigint;

ALTER TABLE ledger_entries
  DROP CONSTRAINT IF EXISTS ledger_entries_platform_fee_ngn_check;
ALTER TABLE ledger_entries
  ADD CONSTRAINT ledger_entries_platform_fee_ngn_check CHECK (platform_fee_ngn >= 0);

CREATE INDEX IF NOT EXISTS users_wallet_pin_lock_idx
  ON users (wallet_pin_locked_until)
  WHERE wallet_pin_locked_until IS NOT NULL;
