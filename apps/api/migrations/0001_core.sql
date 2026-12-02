-- 0001_core: organisations, identity, permissions, settings, audit, idempotency, sequences
-- Conventions: TEXT UUID ids, *_cents INTEGER money, *_g grams, *_milli 1/1000 units,
-- *_bp basis points, *_at UTC ISO-8601 timestamps, *_date YYYY-MM-DD (Asia/Colombo).

CREATE TABLE organizations (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  base_currency TEXT NOT NULL DEFAULT 'LKR',
  timezone      TEXT NOT NULL DEFAULT 'Asia/Colombo',
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Cost centres / business units. "farms" in the brief = business_units of kind 'farm'.
CREATE TABLE business_units (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id),
  kind       TEXT NOT NULL CHECK (kind IN ('farm','household','shop','other')),
  code       TEXT NOT NULL,
  name       TEXT NOT NULL,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, code)
);

CREATE TABLE users (
  id                  TEXT PRIMARY KEY,
  email               TEXT NOT NULL COLLATE NOCASE UNIQUE,
  full_name           TEXT NOT NULL,
  phone               TEXT,
  password_hash       TEXT NOT NULL,
  password_salt       TEXT NOT NULL,
  password_iterations INTEGER NOT NULL,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE permissions (
  key         TEXT PRIMARY KEY,
  description TEXT NOT NULL
);

CREATE TABLE roles (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id),
  key        TEXT NOT NULL,
  name       TEXT NOT NULL,
  is_system  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, key)
);

CREATE TABLE role_permissions (
  role_id        TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES permissions(key),
  PRIMARY KEY (role_id, permission_key)
);

-- user_roles in the brief: one membership per user per organisation.
CREATE TABLE memberships (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  role_id    TEXT NOT NULL REFERENCES roles(id),
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, user_id)
);
CREATE INDEX idx_memberships_user ON memberships(user_id);

CREATE TABLE refresh_tokens (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id),
  token_hash   TEXT NOT NULL UNIQUE,
  device_label TEXT,
  expires_at   TEXT NOT NULL,
  revoked_at   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id);

-- Configurable business rules. needs_confirmation=1 means "assumption, owner must confirm".
CREATE TABLE settings (
  org_id             TEXT NOT NULL REFERENCES organizations(id),
  key                TEXT NOT NULL,
  value_json         TEXT NOT NULL,
  needs_confirmation INTEGER NOT NULL DEFAULT 0 CHECK (needs_confirmation IN (0,1)),
  confirmed_by       TEXT REFERENCES users(id),
  confirmed_at       TEXT,
  updated_by         TEXT REFERENCES users(id),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (org_id, key)
);

CREATE TABLE audit_logs (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id),
  user_id     TEXT REFERENCES users(id),
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  data_json   TEXT,
  request_id  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_audit_org_time ON audit_logs(org_id, created_at);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id);
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'AUDIT_LOG_IMMUTABLE'); END;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'AUDIT_LOG_IMMUTABLE'); END;

CREATE TABLE idempotency_records (
  org_id        TEXT NOT NULL REFERENCES organizations(id),
  key           TEXT NOT NULL,
  command       TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  response_json TEXT NOT NULL,
  user_id       TEXT REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (org_id, key)
);

-- Offline sync log: one row per command received from a device.
CREATE TABLE sync_events (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL REFERENCES organizations(id),
  user_id         TEXT REFERENCES users(id),
  device_id       TEXT,
  command         TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  outcome         TEXT NOT NULL CHECK (outcome IN ('applied','replayed','rejected','conflict')),
  error_code      TEXT,
  client_created_at TEXT,
  received_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_sync_events_org ON sync_events(org_id, received_at);

CREATE TABLE ref_sequences (
  org_id     TEXT NOT NULL REFERENCES organizations(id),
  prefix     TEXT NOT NULL,
  next_value INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (org_id, prefix)
);

INSERT INTO permissions (key, description) VALUES
 ('parties.read','View vendors and buyers'),
 ('parties.write','Create and edit vendors and buyers'),
 ('purchases.create','Record purchases'),
 ('sales.create','Record sales'),
 ('settlements.create','Record payments and collections'),
 ('cheques.manage','Change cheque status (deposit, clear, bounce)'),
 ('transactions.reverse','Reverse posted transactions'),
 ('poultry.read','View batches and cages'),
 ('poultry.write','Allocate and transfer birds, manage batches'),
 ('cages.manage','Create and edit cages, record maintenance'),
 ('mortality.record','Record mortality'),
 ('feed.record','Record feed consumption'),
 ('processing.record','Record processing sessions'),
 ('pricing.manage','Set daily prices and pricing rules'),
 ('inventory.read','View inventory'),
 ('inventory.write','Create items, consume and transfer stock'),
 ('inventory.adjust','Post stock adjustments'),
 ('expenses.farm','Record farm expenses'),
 ('expenses.household','Record household expenses'),
 ('workers.manage','Manage workers and salaries'),
 ('money.read','View cash and bank balances'),
 ('money.manage','Manage cash/bank accounts, transfers, reconciliation'),
 ('reports.farm','Farm reports'),
 ('reports.financial','Financial reports'),
 ('reports.household','Household reports'),
 ('settings.manage','Change business rules and settings'),
 ('users.manage','Invite users and assign roles'),
 ('audit.read','Read audit logs');
