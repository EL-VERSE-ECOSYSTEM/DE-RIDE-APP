-- Bank payouts: verified recipients, idempotent withdrawal requests, admin review
-- and auditable Paystack transfer settlement. Full account numbers are never stored;
-- only a salted-looking SHA-256 digest and last four digits are kept for matching.

ALTER TABLE payment_intents DROP CONSTRAINT IF EXISTS payment_intents_intent_type_check;
ALTER TABLE payment_intents ADD CONSTRAINT payment_intents_intent_type_check
  CHECK (intent_type IN ('WALLET_FUNDING','TICKET_CHECKOUT','SUBSCRIPTION','VTU_DATA','AMEBO_TOKENS','RIDER_ORDER','WALLET_WITHDRAWAL'));

CREATE TABLE IF NOT EXISTS bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank_code text NOT NULL,
  bank_name text NOT NULL,
  account_number_last4 text NOT NULL CHECK (account_number_last4 ~ '^[0-9]{4}$'),
  account_number_hash text NOT NULL,
  account_name text NOT NULL,
  recipient_code text UNIQUE,
  status text NOT NULL DEFAULT 'VERIFIED' CHECK (status IN ('PENDING','VERIFIED','INACTIVE')),
  is_default boolean NOT NULL DEFAULT false,
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, bank_code, account_number_hash)
);

CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_intent_id uuid NOT NULL REFERENCES payment_intents(id),
  bank_account_id uuid NOT NULL REFERENCES bank_accounts(id),
  amount_ngn bigint NOT NULL CHECK (amount_ngn > 0),
  fee_ngn bigint NOT NULL DEFAULT 0 CHECK (fee_ngn >= 0),
  net_amount_ngn bigint NOT NULL CHECK (net_amount_ngn > 0),
  status text NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN ('PENDING_REVIEW','APPROVED','PROCESSING','SUCCEEDED','FAILED','REJECTED','REVERSED')),
  idempotency_key text NOT NULL UNIQUE,
  provider_reference text NOT NULL UNIQUE,
  transfer_code text,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  review_note text,
  failure_reason text,
  ledger_entry_id uuid REFERENCES ledger_entries(id),
  reversal_ledger_entry_id uuid REFERENCES ledger_entries(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);

CREATE INDEX IF NOT EXISTS withdrawal_requests_user_idx ON withdrawal_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS withdrawal_requests_queue_idx ON withdrawal_requests(status, created_at) WHERE status IN ('PENDING_REVIEW','APPROVED','PROCESSING');
CREATE INDEX IF NOT EXISTS withdrawal_requests_reference_idx ON withdrawal_requests(provider_reference);

CREATE TABLE IF NOT EXISTS withdrawal_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  withdrawal_id uuid NOT NULL REFERENCES withdrawal_requests(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id),
  action text NOT NULL CHECK (action IN ('REQUESTED','APPROVED','REJECTED','SUBMITTED','SUCCEEDED','FAILED','REVERSED')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS withdrawal_audit_log_withdrawal_idx ON withdrawal_audit_log(withdrawal_id, created_at);
