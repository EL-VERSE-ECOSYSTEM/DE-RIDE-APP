-- Single-use WebSocket handshake tickets. Access tokens stay session-bound;
-- these short-lived tickets are consumed atomically by the API so a leaked
-- query-string ticket cannot be replayed on another connection or instance.
CREATE TABLE IF NOT EXISTS ws_tickets (
    jti VARCHAR(64) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(25) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ws_tickets_user_created_idx ON ws_tickets(user_id, created_at DESC);

-- Keep the table bounded without a second scheduler: rows are inserted by the
-- API and older used/expired tickets are removed opportunistically on issue.
DELETE FROM ws_tickets WHERE expires_at < now() - interval '1 hour';
