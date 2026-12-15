-- Commission & Intermediary Management

INSERT OR IGNORE INTO permissions (key, description) VALUES
  ('commissions.read', 'View commission agents, ledgers and reports'),
  ('commissions.manage', 'Manage commission agents, rules, commissions and payouts');

-- Grant new permissions to existing owner, manager, and accountant roles
INSERT OR IGNORE INTO role_permissions (role_id, permission_key)
SELECT id, 'commissions.read' FROM roles WHERE key IN ('owner', 'manager', 'accountant');

INSERT OR IGNORE INTO role_permissions (role_id, permission_key)
SELECT id, 'commissions.manage' FROM roles WHERE key IN ('owner', 'accountant');

CREATE TABLE commission_agents (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL REFERENCES organizations(id),
  name                TEXT NOT NULL,
  phone               TEXT,
  address             TEXT,
  notes               TEXT,
  default_calc_method TEXT NOT NULL DEFAULT 'fixed_tx' CHECK (default_calc_method IN ('fixed_tx','fixed_unit','percent','manual')),
  default_rate_cents  INTEGER NOT NULL DEFAULT 0 CHECK (default_rate_cents >= 0),
  default_rate_bp     INTEGER NOT NULL DEFAULT 0 CHECK (default_rate_bp >= 0 AND default_rate_bp <= 10000),
  default_payer       TEXT NOT NULL DEFAULT 'seller' CHECK (default_payer IN ('seller','buyer','shared','third_party')),
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_by          TEXT REFERENCES users(id),
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_commission_agents_org ON commission_agents(org_id, status);

CREATE TABLE commission_rules (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  agent_id         TEXT REFERENCES commission_agents(id),
  name             TEXT NOT NULL,
  transaction_type TEXT NOT NULL DEFAULT 'all' CHECK (transaction_type IN ('all','sale','purchase')),
  product_category TEXT NOT NULL DEFAULT 'all' CHECK (product_category IN ('all','live_chicken','dressed_chicken','egg','feed','chicks','other')),
  calc_method      TEXT NOT NULL CHECK (calc_method IN ('fixed_tx','fixed_unit','percent','manual')),
  rate_cents       INTEGER NOT NULL DEFAULT 0 CHECK (rate_cents >= 0),
  rate_bp          INTEGER NOT NULL DEFAULT 0 CHECK (rate_bp >= 0 AND rate_bp <= 10000),
  default_payer    TEXT NOT NULL DEFAULT 'seller' CHECK (default_payer IN ('seller','buyer','shared','third_party')),
  seller_share_bp  INTEGER NOT NULL DEFAULT 5000 CHECK (seller_share_bp >= 0 AND seller_share_bp <= 10000),
  is_active        INTEGER NOT NULL DEFAULT 1,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_commission_rules_org ON commission_rules(org_id, is_active);

CREATE TABLE transaction_commissions (
  id                     TEXT PRIMARY KEY,
  org_id                 TEXT NOT NULL REFERENCES organizations(id),
  ref_no                 TEXT NOT NULL,
  agent_id               TEXT NOT NULL REFERENCES commission_agents(id),
  rule_id                TEXT REFERENCES commission_rules(id),
  source_type            TEXT NOT NULL CHECK (source_type IN ('sale','purchase','adjustment')),
  source_id              TEXT,
  party_id               TEXT REFERENCES parties(id),
  product_category       TEXT NOT NULL DEFAULT 'other',
  transaction_date       TEXT NOT NULL,
  gross_amount_cents     INTEGER NOT NULL DEFAULT 0,
  calc_method            TEXT NOT NULL CHECK (calc_method IN ('fixed_tx','fixed_unit','percent','manual','adjustment')),
  rate_cents             INTEGER NOT NULL DEFAULT 0,
  rate_bp                INTEGER NOT NULL DEFAULT 0,
  quantity_milli         INTEGER NOT NULL DEFAULT 0,
  commission_cents       INTEGER NOT NULL CHECK (commission_cents <> 0),
  is_override            INTEGER NOT NULL DEFAULT 0,
  payer                  TEXT NOT NULL CHECK (payer IN ('seller','buyer','shared','third_party')),
  seller_share_cents     INTEGER NOT NULL DEFAULT 0,
  buyer_share_cents      INTEGER NOT NULL DEFAULT 0,
  third_party_id         TEXT REFERENCES parties(id),
  third_party_share_cents INTEGER NOT NULL DEFAULT 0,
  journal_entry_id       TEXT REFERENCES journal_entries(id),
  notes                  TEXT,
  created_by             TEXT REFERENCES users(id),
  created_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_tx_commissions_org_agent ON transaction_commissions(org_id, agent_id, transaction_date);
CREATE INDEX idx_tx_commissions_source ON transaction_commissions(source_type, source_id);

CREATE TRIGGER trg_tc_immutable BEFORE UPDATE ON transaction_commissions BEGIN
  SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE');
END;
CREATE TRIGGER trg_tc_nodelete BEFORE DELETE ON transaction_commissions BEGIN
  SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE');
END;

CREATE TABLE commission_payments (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  ref_no           TEXT NOT NULL,
  agent_id         TEXT NOT NULL REFERENCES commission_agents(id),
  payment_date     TEXT NOT NULL,
  method           TEXT NOT NULL CHECK (method IN ('cash','bank')),
  money_account_id TEXT NOT NULL REFERENCES money_accounts(id),
  amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
  reference        TEXT,
  notes            TEXT,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_commission_payments_org_agent ON commission_payments(org_id, agent_id, payment_date);

CREATE TRIGGER trg_cp_immutable BEFORE UPDATE ON commission_payments BEGIN
  SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE');
END;
CREATE TRIGGER trg_cp_nodelete BEFORE DELETE ON commission_payments BEGIN
  SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE');
END;

CREATE TABLE commission_payment_allocations (
  id            TEXT PRIMARY KEY,
  payment_id    TEXT NOT NULL REFERENCES commission_payments(id),
  commission_id TEXT NOT NULL REFERENCES transaction_commissions(id),
  amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
  UNIQUE (payment_id, commission_id)
);

CREATE TRIGGER trg_cpa_immutable BEFORE UPDATE ON commission_payment_allocations BEGIN
  SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE');
END;
CREATE TRIGGER trg_cpa_nodelete BEFORE DELETE ON commission_payment_allocations BEGIN
  SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE');
END;
