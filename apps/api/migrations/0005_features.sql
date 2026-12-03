CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sms_logs (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL REFERENCES organizations(id),
  party_id     TEXT REFERENCES parties(id),
  recipient    TEXT NOT NULL,
  message      TEXT NOT NULL,
  channel      TEXT NOT NULL CHECK (channel IN ('webhook','native_composer')),
  status       TEXT NOT NULL CHECK (status IN ('sent','failed','opened')),
  related_type TEXT,
  related_id   TEXT,
  error        TEXT,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_sms_logs_org_party ON sms_logs(org_id, party_id, created_at DESC);
