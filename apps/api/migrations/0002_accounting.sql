-- 0002_accounting: parties, chart of accounts, journal, documents, settlements, cheques,
-- expenses, workers, cash/bank.
-- Posted business documents are IMMUTABLE (no UPDATE/DELETE). A document's "reversed" state is
-- derived from the reversals table, which also prevents double reversal (UNIQUE).

-------------------------------------------------------------------------------- parties
CREATE TABLE parties (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL REFERENCES organizations(id),
  name            TEXT NOT NULL,
  phone           TEXT,
  address         TEXT,
  id_number       TEXT,
  business_reg_no TEXT,
  notes           TEXT,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_by      TEXT REFERENCES users(id),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_parties_org_name ON parties(org_id, name);

CREATE TABLE party_roles (
  party_id TEXT NOT NULL REFERENCES parties(id),
  role     TEXT NOT NULL CHECK (role IN ('vendor','buyer')),
  PRIMARY KEY (party_id, role)
);

CREATE TABLE party_contacts (
  id       TEXT PRIMARY KEY,
  party_id TEXT NOT NULL REFERENCES parties(id),
  label    TEXT,
  phone    TEXT,
  email    TEXT,
  notes    TEXT
);

-------------------------------------------------------------------------------- ledger
CREATE TABLE accounts (
  id         TEXT PRIMARY KEY,
  org_id     TEXT NOT NULL REFERENCES organizations(id),
  code       TEXT NOT NULL,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income','expense')),
  system_key TEXT,
  is_active  INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, code),
  UNIQUE (org_id, system_key)
);

-- cash_accounts + bank_accounts of the brief, unified. Each owns one ledger asset account.
CREATE TABLE money_accounts (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL REFERENCES organizations(id),
  kind              TEXT NOT NULL CHECK (kind IN ('cash','bank')),
  name              TEXT NOT NULL,
  bank_name         TEXT,
  account_last4     TEXT,
  business_unit_id  TEXT NOT NULL REFERENCES business_units(id),
  ledger_account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id),
  is_active         INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE journal_entries (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id),
  ref_no      TEXT NOT NULL,
  entry_date  TEXT NOT NULL,
  memo        TEXT,
  source_type TEXT NOT NULL,
  source_id   TEXT,
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted')),
  reversal_of_id TEXT REFERENCES journal_entries(id),
  created_by  TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  posted_at   TEXT,
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_je_org_date ON journal_entries(org_id, entry_date);
CREATE INDEX idx_je_source ON journal_entries(source_type, source_id);

CREATE TABLE journal_lines (
  id               TEXT PRIMARY KEY,
  entry_id         TEXT NOT NULL REFERENCES journal_entries(id),
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  line_no          INTEGER NOT NULL,
  account_id       TEXT NOT NULL REFERENCES accounts(id),
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  party_id         TEXT REFERENCES parties(id),
  worker_id        TEXT,
  debit_cents      INTEGER NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents     INTEGER NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
  memo             TEXT,
  CHECK ((debit_cents > 0 AND credit_cents = 0) OR (credit_cents > 0 AND debit_cents = 0)),
  UNIQUE (entry_id, line_no)
);
CREATE INDEX idx_jl_account ON journal_lines(org_id, account_id);
CREATE INDEX idx_jl_party ON journal_lines(party_id, account_id);
CREATE INDEX idx_jl_worker ON journal_lines(worker_id, account_id);

CREATE TRIGGER trg_jl_entry_must_be_draft BEFORE INSERT ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE id = NEW.entry_id) IS NOT 'draft'
BEGIN SELECT RAISE(ABORT, 'JOURNAL_ENTRY_NOT_DRAFT'); END;

CREATE TRIGGER trg_jl_no_update BEFORE UPDATE ON journal_lines
BEGIN SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_jl_no_delete BEFORE DELETE ON journal_lines
BEGIN SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE'); END;

-- Only allowed update: draft -> posted, and only when balanced with >= 2 lines.
CREATE TRIGGER trg_je_update_guard BEFORE UPDATE ON journal_entries
BEGIN
  SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE')
   WHERE OLD.status <> 'draft' OR NEW.status <> 'posted'
      OR NEW.ref_no IS NOT OLD.ref_no OR NEW.entry_date IS NOT OLD.entry_date
      OR NEW.org_id IS NOT OLD.org_id OR NEW.source_type IS NOT OLD.source_type
      OR NEW.source_id IS NOT OLD.source_id OR NEW.reversal_of_id IS NOT OLD.reversal_of_id;
  SELECT RAISE(ABORT, 'JOURNAL_UNBALANCED')
   WHERE (SELECT COUNT(*) FROM journal_lines WHERE entry_id = NEW.id) < 2
      OR (SELECT SUM(debit_cents) - SUM(credit_cents) FROM journal_lines WHERE entry_id = NEW.id) <> 0;
END;
CREATE TRIGGER trg_je_no_delete BEFORE DELETE ON journal_entries
BEGIN SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE'); END;

-- One row per reversed source record. UNIQUE prevents reversing twice.
CREATE TABLE reversals (
  id                 TEXT PRIMARY KEY,
  org_id             TEXT NOT NULL REFERENCES organizations(id),
  source_type        TEXT NOT NULL,
  source_id          TEXT NOT NULL,
  reversal_entry_id  TEXT REFERENCES journal_entries(id),
  reason             TEXT NOT NULL,
  reversed_by        TEXT REFERENCES users(id),
  reversed_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (source_type, source_id)
);
CREATE TRIGGER trg_rev_no_update BEFORE UPDATE ON reversals
BEGIN SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_rev_no_delete BEFORE DELETE ON reversals
BEGIN SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE'); END;

-------------------------------------------------------------------------------- purchases
CREATE TABLE purchases (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  ref_no           TEXT NOT NULL,
  vendor_ref       TEXT,
  party_id         TEXT NOT NULL REFERENCES parties(id),
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  purchase_date    TEXT NOT NULL,
  due_date         TEXT,
  subtotal_cents   INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_cents   INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  charges_cents    INTEGER NOT NULL DEFAULT 0 CHECK (charges_cents >= 0),
  total_cents      INTEGER NOT NULL CHECK (total_cents >= 0),
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  notes            TEXT,
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (total_cents = subtotal_cents - discount_cents + charges_cents),
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_purchases_party ON purchases(party_id, purchase_date);
CREATE INDEX idx_purchases_date ON purchases(org_id, purchase_date);

CREATE TABLE purchase_items (
  id                  TEXT PRIMARY KEY,
  purchase_id         TEXT NOT NULL REFERENCES purchases(id),
  line_no             INTEGER NOT NULL,
  line_type           TEXT NOT NULL CHECK (line_type IN ('chicks','inventory','expense')),
  inventory_item_id   TEXT,
  expense_category_id TEXT,
  batch_id            TEXT,
  description         TEXT,
  quantity_milli      INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit_price_cents    INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents    INTEGER NOT NULL CHECK (line_total_cents >= 0),
  UNIQUE (purchase_id, line_no)
);

-------------------------------------------------------------------------------- sales / invoices
CREATE TABLE sales (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  ref_no           TEXT NOT NULL,          -- invoice number
  party_id         TEXT NOT NULL REFERENCES parties(id),
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  sale_date        TEXT NOT NULL,
  due_date         TEXT,
  payment_terms    TEXT NOT NULL DEFAULT 'immediate' CHECK (payment_terms IN ('immediate','credit')),
  subtotal_cents   INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_cents   INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  charges_cents    INTEGER NOT NULL DEFAULT 0 CHECK (charges_cents >= 0),
  total_cents      INTEGER NOT NULL CHECK (total_cents >= 0),
  cost_cents       INTEGER NOT NULL DEFAULT 0,   -- COGS snapshot
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  notes            TEXT,
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (total_cents = subtotal_cents - discount_cents + charges_cents),
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_sales_party ON sales(party_id, sale_date);
CREATE INDEX idx_sales_date ON sales(org_id, sale_date);

CREATE TABLE sale_items (
  id                TEXT PRIMARY KEY,
  sale_id           TEXT NOT NULL REFERENCES sales(id),
  line_no           INTEGER NOT NULL,
  product_type      TEXT NOT NULL CHECK (product_type IN ('live_chicken','inventory')),
  inventory_item_id TEXT,
  batch_id          TEXT,
  cage_id           TEXT,
  head_count        INTEGER,
  quantity_milli    INTEGER NOT NULL CHECK (quantity_milli > 0),
  weight_g          INTEGER,
  price_basis       TEXT NOT NULL CHECK (price_basis IN ('per_unit','per_kg')),
  unit_price_cents  INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents  INTEGER NOT NULL CHECK (line_total_cents >= 0),
  cost_cents        INTEGER NOT NULL DEFAULT 0,
  daily_price_id    TEXT,
  UNIQUE (sale_id, line_no)
);

-------------------------------------------------------------------------------- cheques
CREATE TABLE cheques (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL REFERENCES organizations(id),
  direction         TEXT NOT NULL CHECK (direction IN ('received','issued')),
  party_id          TEXT REFERENCES parties(id),
  cheque_no         TEXT NOT NULL,
  bank_name         TEXT NOT NULL,
  cheque_date       TEXT NOT NULL,
  amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
  status            TEXT NOT NULL CHECK (status IN ('pending','deposited','cleared','bounced','cancelled')),
  money_account_id  TEXT REFERENCES money_accounts(id),  -- bank account for deposit / issuing
  created_by        TEXT REFERENCES users(id),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, direction, bank_name, cheque_no)
);

CREATE TABLE cheque_status_history (
  id               TEXT PRIMARY KEY,
  cheque_id        TEXT NOT NULL REFERENCES cheques(id),
  from_status      TEXT,
  to_status        TEXT NOT NULL,
  status_date      TEXT NOT NULL,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  notes            TEXT,
  changed_by       TEXT REFERENCES users(id),
  changed_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TRIGGER trg_cheque_amount_immutable BEFORE UPDATE ON cheques
WHEN NEW.amount_cents IS NOT OLD.amount_cents OR NEW.direction IS NOT OLD.direction
  OR NEW.cheque_no IS NOT OLD.cheque_no OR NEW.party_id IS NOT OLD.party_id
BEGIN SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE'); END;

-------------------------------------------------------------------------------- workers
CREATE TABLE workers (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL REFERENCES organizations(id),
  name              TEXT NOT NULL,
  phone             TEXT,
  address           TEXT,
  role_title        TEXT,
  start_date        TEXT,
  pay_type          TEXT NOT NULL CHECK (pay_type IN ('monthly','weekly','daily','piece')),
  pay_rate_cents    INTEGER NOT NULL DEFAULT 0 CHECK (pay_rate_cents >= 0),
  status            TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  notes             TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Cost-centre split of a worker's pay. share_bp across a worker's active rows should sum to 10000.
CREATE TABLE worker_assignments (
  id               TEXT PRIMARY KEY,
  worker_id        TEXT NOT NULL REFERENCES workers(id),
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  share_bp         INTEGER NOT NULL CHECK (share_bp > 0 AND share_bp <= 10000),
  effective_from   TEXT NOT NULL,
  UNIQUE (worker_id, business_unit_id, effective_from)
);

CREATE TABLE salary_records (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  ref_no           TEXT NOT NULL,
  worker_id        TEXT NOT NULL REFERENCES workers(id),
  period_start     TEXT NOT NULL,
  period_end       TEXT NOT NULL,
  gross_cents      INTEGER NOT NULL CHECK (gross_cents > 0),
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  notes            TEXT,
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, ref_no),
  UNIQUE (worker_id, period_start, period_end)
);

-------------------------------------------------------------------------------- expenses
CREATE TABLE expense_categories (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL REFERENCES organizations(id),
  name              TEXT NOT NULL,
  scope             TEXT NOT NULL CHECK (scope IN ('farm','household','shared')),
  ledger_account_id TEXT NOT NULL REFERENCES accounts(id),
  is_active         INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, scope, name)
);

CREATE TABLE expenses (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL REFERENCES organizations(id),
  ref_no              TEXT NOT NULL,
  expense_date        TEXT NOT NULL,
  category_id         TEXT NOT NULL REFERENCES expense_categories(id),
  description         TEXT,
  total_cents         INTEGER NOT NULL CHECK (total_cents > 0),
  money_account_id    TEXT REFERENCES money_accounts(id), -- NULL = unpaid (credit from party)
  party_id            TEXT REFERENCES parties(id),
  worker_id           TEXT REFERENCES workers(id),
  person_responsible  TEXT,
  attachment_key      TEXT,                               -- R2 object key
  recurring_id        TEXT,
  journal_entry_id    TEXT NOT NULL REFERENCES journal_entries(id),
  notes               TEXT,
  created_by          TEXT REFERENCES users(id),
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (money_account_id IS NOT NULL OR party_id IS NOT NULL),
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_expenses_date ON expenses(org_id, expense_date);

CREATE TABLE expense_allocations (
  id               TEXT PRIMARY KEY,
  expense_id       TEXT NOT NULL REFERENCES expenses(id),
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
  UNIQUE (expense_id, business_unit_id)
);

CREATE TABLE recurring_expenses (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL REFERENCES organizations(id),
  category_id   TEXT NOT NULL REFERENCES expense_categories(id),
  description   TEXT NOT NULL,
  amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
  frequency     TEXT NOT NULL CHECK (frequency IN ('weekly','monthly','quarterly','yearly')),
  next_due_date TEXT NOT NULL,
  split_json    TEXT NOT NULL,      -- [{businessUnitId, shareBp}]
  is_active     INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-------------------------------------------------------------------------------- settlements
CREATE TABLE settlements (
  id                    TEXT PRIMARY KEY,
  org_id                TEXT NOT NULL REFERENCES organizations(id),
  ref_no                TEXT NOT NULL,
  direction             TEXT NOT NULL CHECK (direction IN ('in','out')),  -- in = collection, out = payment
  party_id              TEXT REFERENCES parties(id),
  worker_id             TEXT REFERENCES workers(id),
  method                TEXT NOT NULL CHECK (method IN ('cash','bank','cheque','barter')),
  amount_cents          INTEGER NOT NULL CHECK (amount_cents > 0),
  settlement_date       TEXT NOT NULL,
  money_account_id      TEXT REFERENCES money_accounts(id),
  cheque_id             TEXT REFERENCES cheques(id),
  barter_item_id        TEXT,
  barter_quantity_milli INTEGER,
  barter_valuation      TEXT CHECK (barter_valuation IN ('market','cost','agreed')),
  barter_destination    TEXT CHECK (barter_destination IN ('farm_inventory','household_expense','household_inventory')),
  journal_entry_id      TEXT NOT NULL REFERENCES journal_entries(id),
  notes                 TEXT,
  created_by            TEXT REFERENCES users(id),
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((party_id IS NOT NULL) + (worker_id IS NOT NULL) = 1),
  CHECK (method NOT IN ('cash','bank') OR money_account_id IS NOT NULL),
  CHECK (method <> 'cheque' OR cheque_id IS NOT NULL),
  CHECK (method <> 'barter' OR (barter_item_id IS NOT NULL AND barter_quantity_milli > 0 AND barter_valuation IS NOT NULL)),
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_settlements_party ON settlements(party_id, settlement_date);
CREATE INDEX idx_settlements_date ON settlements(org_id, settlement_date);

CREATE TABLE settlement_allocations (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL REFERENCES organizations(id),
  settlement_id TEXT NOT NULL REFERENCES settlements(id),
  document_type TEXT NOT NULL CHECK (document_type IN ('purchase','sale','salary','expense')),
  document_id   TEXT NOT NULL,
  amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (settlement_id, document_type, document_id)
);
CREATE INDEX idx_alloc_doc ON settlement_allocations(document_type, document_id);

CREATE TRIGGER trg_alloc_rules AFTER INSERT ON settlement_allocations
BEGIN
  SELECT RAISE(ABORT, 'ALLOCATION_DIRECTION_MISMATCH')
   WHERE (SELECT direction FROM settlements WHERE id = NEW.settlement_id)
         <> CASE NEW.document_type WHEN 'sale' THEN 'in' ELSE 'out' END;
  SELECT RAISE(ABORT, 'ALLOCATION_PARTY_MISMATCH')
   WHERE (SELECT COALESCE(party_id, worker_id) FROM settlements WHERE id = NEW.settlement_id)
         IS NOT CASE NEW.document_type
           WHEN 'sale'     THEN (SELECT party_id  FROM sales          WHERE id = NEW.document_id)
           WHEN 'purchase' THEN (SELECT party_id  FROM purchases      WHERE id = NEW.document_id)
           WHEN 'salary'   THEN (SELECT worker_id FROM salary_records WHERE id = NEW.document_id)
           WHEN 'expense'  THEN (SELECT party_id  FROM expenses       WHERE id = NEW.document_id) END;
  SELECT RAISE(ABORT, 'DOCUMENT_REVERSED')
   WHERE EXISTS (SELECT 1 FROM reversals WHERE source_type = NEW.document_type AND source_id = NEW.document_id);
  SELECT RAISE(ABORT, 'ALLOCATION_EXCEEDS_SETTLEMENT')
   WHERE (SELECT SUM(amount_cents) FROM settlement_allocations WHERE settlement_id = NEW.settlement_id)
       > (SELECT amount_cents FROM settlements WHERE id = NEW.settlement_id);
  SELECT RAISE(ABORT, 'ALLOCATION_EXCEEDS_DOCUMENT')
   WHERE (SELECT SUM(a.amount_cents) FROM settlement_allocations a
           WHERE a.document_type = NEW.document_type AND a.document_id = NEW.document_id
             AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'settlement' AND r.source_id = a.settlement_id))
       > CASE NEW.document_type
           WHEN 'sale'     THEN (SELECT total_cents FROM sales          WHERE id = NEW.document_id)
           WHEN 'purchase' THEN (SELECT total_cents FROM purchases      WHERE id = NEW.document_id)
           WHEN 'salary'   THEN (SELECT gross_cents FROM salary_records WHERE id = NEW.document_id)
           WHEN 'expense'  THEN (SELECT total_cents FROM expenses       WHERE id = NEW.document_id) END;
END;

-------------------------------------------------------------------------------- cash & bank
CREATE TABLE money_transfers (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  ref_no           TEXT NOT NULL,
  transfer_date    TEXT NOT NULL,
  from_account_id  TEXT NOT NULL REFERENCES money_accounts(id),
  to_account_id    TEXT NOT NULL REFERENCES money_accounts(id),
  amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id),
  notes            TEXT,
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (from_account_id <> to_account_id),
  UNIQUE (org_id, ref_no)
);

CREATE TABLE bank_reconciliations (
  id                      TEXT PRIMARY KEY,
  org_id                  TEXT NOT NULL REFERENCES organizations(id),
  money_account_id        TEXT NOT NULL REFERENCES money_accounts(id),
  statement_date          TEXT NOT NULL,
  statement_balance_cents INTEGER NOT NULL,
  ledger_balance_cents    INTEGER NOT NULL,
  notes                   TEXT,
  created_by              TEXT REFERENCES users(id),
  created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Immutability of posted documents
CREATE TRIGGER trg_purchases_immutable BEFORE UPDATE ON purchases BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_purchases_nodelete BEFORE DELETE ON purchases BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_pitems_immutable BEFORE UPDATE ON purchase_items BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_pitems_nodelete BEFORE DELETE ON purchase_items BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_sales_immutable BEFORE UPDATE ON sales BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_sales_nodelete BEFORE DELETE ON sales BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_sitems_immutable BEFORE UPDATE ON sale_items BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_sitems_nodelete BEFORE DELETE ON sale_items BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_settle_immutable BEFORE UPDATE ON settlements BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_settle_nodelete BEFORE DELETE ON settlements BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_alloc_immutable BEFORE UPDATE ON settlement_allocations BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_alloc_nodelete BEFORE DELETE ON settlement_allocations BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_expenses_immutable BEFORE UPDATE ON expenses BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_expenses_nodelete BEFORE DELETE ON expenses BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_salary_immutable BEFORE UPDATE ON salary_records BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_salary_nodelete BEFORE DELETE ON salary_records BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_transfer_immutable BEFORE UPDATE ON money_transfers BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_transfer_nodelete BEFORE DELETE ON money_transfers BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
