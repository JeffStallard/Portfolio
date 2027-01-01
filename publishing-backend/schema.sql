CREATE TABLE IF NOT EXISTS oauth_states (
  hash TEXT PRIMARY KEY, verifier TEXT NOT NULL, repo TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  hash TEXT PRIMARY KEY, token TEXT NOT NULL, expires INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('exchange','session')), redeem_by INTEGER
);
CREATE INDEX IF NOT EXISTS oauth_state_expiry ON oauth_states(expires);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
