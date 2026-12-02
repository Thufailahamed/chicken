-- 0003_operations: inventory, poultry (batches, cages, movements, mortality, feed, processing),
-- pricing, notifications, integrations, attachments.

-------------------------------------------------------------------------------- inventory
CREATE TABLE inventory_categories (
  id     TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  name   TEXT NOT NULL,
  UNIQUE (org_id, name)
);

CREATE TABLE inventory_items (
  id                          TEXT PRIMARY KEY,
  org_id                      TEXT NOT NULL REFERENCES organizations(id),
  category_id                 TEXT REFERENCES inventory_categories(id),
  name                        TEXT NOT NULL,
  sku                         TEXT,
  item_class                  TEXT NOT NULL CHECK (item_class IN ('feed','egg','dressed_chicken','grocery','medicine','supply','other')),
  unit                        TEXT NOT NULL,          -- kg, piece, egg, tray, bag, litre ...
  default_selling_price_cents INTEGER CHECK (default_selling_price_cents >= 0),
  reorder_level_milli         INTEGER CHECK (reorder_level_milli >= 0),
  status                      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, name)
);

-- Stock is held per business unit (farm, household, shop). Balance = SUM(quantity_milli).
CREATE TABLE inventory_movements (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  item_id          TEXT NOT NULL REFERENCES inventory_items(id),
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  movement_date    TEXT NOT NULL,
  movement_type    TEXT NOT NULL CHECK (movement_type IN (
                     'opening','purchase','sale','farm_consumption','home_consumption',
                     'transfer_out','transfer_in','customer_return','vendor_return','adjustment',
                     'barter_receipt','barter_issue','processing_output','reversal')),
  quantity_milli   INTEGER NOT NULL CHECK (quantity_milli <> 0),
  total_cost_cents INTEGER NOT NULL,      -- signed, same sign as quantity
  source_type      TEXT NOT NULL,
  source_id        TEXT NOT NULL,
  cage_id          TEXT,
  batch_id         TEXT,
  notes            TEXT,
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_im_item_bu ON inventory_movements(item_id, business_unit_id);
CREATE INDEX idx_im_source ON inventory_movements(source_type, source_id);
CREATE INDEX idx_im_date ON inventory_movements(org_id, movement_date);

CREATE TRIGGER trg_im_non_negative AFTER INSERT ON inventory_movements
WHEN (SELECT SUM(quantity_milli) FROM inventory_movements
       WHERE item_id = NEW.item_id AND business_unit_id = NEW.business_unit_id) < 0
BEGIN SELECT RAISE(ABORT, 'NEGATIVE_INVENTORY'); END;
CREATE TRIGGER trg_im_no_update BEFORE UPDATE ON inventory_movements BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_im_no_delete BEFORE DELETE ON inventory_movements BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;

-- Header record for stock operations that are not purchases/sales (consumption, transfer, adjustment).
CREATE TABLE stock_operations (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  ref_no           TEXT NOT NULL,
  operation_type   TEXT NOT NULL CHECK (operation_type IN ('farm_consumption','home_consumption','transfer','adjustment','opening')),
  operation_date   TEXT NOT NULL,
  item_id          TEXT NOT NULL REFERENCES inventory_items(id),
  from_business_unit_id TEXT REFERENCES business_units(id),
  to_business_unit_id   TEXT REFERENCES business_units(id),
  quantity_milli   INTEGER NOT NULL,
  total_cost_cents INTEGER NOT NULL,
  reason           TEXT,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, ref_no)
);
CREATE TRIGGER trg_stockop_immutable BEFORE UPDATE ON stock_operations BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;

-------------------------------------------------------------------------------- cages
CREATE TABLE cages (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL REFERENCES organizations(id),
  business_unit_id    TEXT NOT NULL REFERENCES business_units(id),
  code                TEXT NOT NULL,
  name                TEXT NOT NULL,
  capacity            INTEGER NOT NULL CHECK (capacity > 0),
  location            TEXT,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','inactive')),
  allow_mixed_batches INTEGER NOT NULL DEFAULT 1 CHECK (allow_mixed_batches IN (0,1)),
  notes               TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, code)
);

CREATE TABLE cage_maintenance_records (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL REFERENCES organizations(id),
  cage_id      TEXT NOT NULL REFERENCES cages(id),
  kind         TEXT NOT NULL CHECK (kind IN ('cleaning','maintenance','repair','inspection')),
  record_date  TEXT NOT NULL,
  expense_id   TEXT REFERENCES expenses(id),   -- cost is recorded once, as an expense
  notes        TEXT,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-------------------------------------------------------------------------------- batches
CREATE TABLE chicken_batches (
  id                   TEXT PRIMARY KEY,
  org_id               TEXT NOT NULL REFERENCES organizations(id),
  business_unit_id     TEXT NOT NULL REFERENCES business_units(id),
  batch_no             TEXT NOT NULL,
  purchase_id          TEXT REFERENCES purchases(id),
  party_id             TEXT REFERENCES parties(id),
  purchase_date        TEXT NOT NULL,
  breed                TEXT,
  age_days_at_purchase INTEGER NOT NULL DEFAULT 0 CHECK (age_days_at_purchase >= 0),
  expected_growth_days INTEGER NOT NULL CHECK (expected_growth_days > 0),
  initial_quantity     INTEGER NOT NULL CHECK (initial_quantity > 0),
  unit_cost_cents      INTEGER NOT NULL CHECK (unit_cost_cents >= 0),
  total_cost_cents     INTEGER NOT NULL CHECK (total_cost_cents >= 0),
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
  notes                TEXT,
  completed_at         TEXT,
  created_by           TEXT REFERENCES users(id),
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, batch_no)
);
CREATE TRIGGER trg_batch_cost_immutable BEFORE UPDATE ON chicken_batches
WHEN NEW.initial_quantity IS NOT OLD.initial_quantity OR NEW.unit_cost_cents IS NOT OLD.unit_cost_cents
  OR NEW.total_cost_cents IS NOT OLD.total_cost_cents OR NEW.purchase_id IS NOT OLD.purchase_id
  OR NEW.purchase_date IS NOT OLD.purchase_date
BEGIN SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE'); END;

-- Bird stock ledger. cage_id NULL = purchased, not yet housed.
-- chicken_batch_movements + cage_movements + cage_batch_allocations of the brief, unified:
-- allocation/occupancy per (batch, cage) = SUM(quantity).
CREATE TABLE chicken_movements (
  id                   TEXT PRIMARY KEY,
  org_id               TEXT NOT NULL REFERENCES organizations(id),
  batch_id             TEXT NOT NULL REFERENCES chicken_batches(id),
  cage_id              TEXT REFERENCES cages(id),
  movement_date        TEXT NOT NULL,
  movement_type        TEXT NOT NULL CHECK (movement_type IN ('purchase','allocation','transfer','mortality','processing','sale','adjustment','reversal')),
  quantity             INTEGER NOT NULL CHECK (quantity <> 0),
  cost_cents           INTEGER NOT NULL DEFAULT 0,
  group_id             TEXT NOT NULL,         -- legs of one operation share a group_id
  source_type          TEXT NOT NULL,
  source_id            TEXT NOT NULL,
  maintenance_override INTEGER NOT NULL DEFAULT 0 CHECK (maintenance_override IN (0,1)),
  reason               TEXT,
  notes                TEXT,
  created_by           TEXT REFERENCES users(id),
  created_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_cm_batch_cage ON chicken_movements(batch_id, cage_id);
CREATE INDEX idx_cm_cage ON chicken_movements(cage_id, batch_id);
CREATE INDEX idx_cm_source ON chicken_movements(source_type, source_id);
CREATE INDEX idx_cm_date ON chicken_movements(org_id, movement_date);

CREATE TRIGGER trg_cm_rules AFTER INSERT ON chicken_movements
BEGIN
  SELECT RAISE(ABORT, 'NEGATIVE_BIRD_STOCK')
   WHERE (SELECT SUM(quantity) FROM chicken_movements
           WHERE batch_id = NEW.batch_id AND cage_id IS NEW.cage_id) < 0;
  SELECT RAISE(ABORT, 'CAGE_INACTIVE')
   WHERE NEW.cage_id IS NOT NULL AND NEW.quantity > 0
     AND (SELECT status FROM cages WHERE id = NEW.cage_id) = 'inactive';
  SELECT RAISE(ABORT, 'CAGE_UNDER_MAINTENANCE')
   WHERE NEW.cage_id IS NOT NULL AND NEW.quantity > 0 AND NEW.maintenance_override = 0
     AND (SELECT status FROM cages WHERE id = NEW.cage_id) = 'maintenance';
  SELECT RAISE(ABORT, 'CAGE_CAPACITY_EXCEEDED')
   WHERE NEW.cage_id IS NOT NULL AND NEW.quantity > 0
     AND (SELECT SUM(quantity) FROM chicken_movements WHERE cage_id = NEW.cage_id)
       > (SELECT capacity FROM cages WHERE id = NEW.cage_id);
  SELECT RAISE(ABORT, 'CAGE_MIXING_NOT_ALLOWED')
   WHERE NEW.cage_id IS NOT NULL AND NEW.quantity > 0
     AND (SELECT allow_mixed_batches FROM cages WHERE id = NEW.cage_id) = 0
     AND EXISTS (SELECT 1 FROM chicken_movements WHERE cage_id = NEW.cage_id AND batch_id <> NEW.batch_id
                  GROUP BY batch_id HAVING SUM(quantity) > 0);
  SELECT RAISE(ABORT, 'BATCH_NOT_ACTIVE')
   WHERE NEW.quantity > 0 AND NEW.movement_type <> 'reversal'
     AND (SELECT status FROM chicken_batches WHERE id = NEW.batch_id) <> 'active';
END;
CREATE TRIGGER trg_cm_no_update BEFORE UPDATE ON chicken_movements BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;
CREATE TRIGGER trg_cm_no_delete BEFORE DELETE ON chicken_movements BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;

CREATE TRIGGER trg_cage_capacity_guard BEFORE UPDATE OF capacity ON cages
WHEN NEW.capacity < COALESCE((SELECT SUM(quantity) FROM chicken_movements WHERE cage_id = NEW.id), 0)
BEGIN SELECT RAISE(ABORT, 'CAPACITY_BELOW_OCCUPANCY'); END;
CREATE TRIGGER trg_cage_inactive_guard BEFORE UPDATE OF status ON cages
WHEN NEW.status = 'inactive' AND COALESCE((SELECT SUM(quantity) FROM chicken_movements WHERE cage_id = NEW.id), 0) > 0
BEGIN SELECT RAISE(ABORT, 'CAGE_NOT_EMPTY'); END;

-- Generic header for bird operations (allocation, transfer, adjustment) so every movement group
-- has a reference number, reason and author. Mortality/processing/sale have their own headers.
CREATE TABLE bird_operations (
  id             TEXT PRIMARY KEY,
  org_id         TEXT NOT NULL REFERENCES organizations(id),
  ref_no         TEXT NOT NULL,
  operation_type TEXT NOT NULL CHECK (operation_type IN ('allocation','transfer','adjustment')),
  operation_date TEXT NOT NULL,
  batch_id       TEXT NOT NULL REFERENCES chicken_batches(id),
  from_cage_id   TEXT REFERENCES cages(id),
  to_cage_id     TEXT REFERENCES cages(id),
  quantity       INTEGER NOT NULL CHECK (quantity > 0),
  reason         TEXT,
  notes          TEXT,
  created_by     TEXT REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, ref_no)
);

-------------------------------------------------------------------------------- mortality
CREATE TABLE mortality_records (
  id               TEXT PRIMARY KEY,
  org_id           TEXT NOT NULL REFERENCES organizations(id),
  ref_no           TEXT NOT NULL,
  record_date      TEXT NOT NULL,
  cage_id          TEXT NOT NULL REFERENCES cages(id),
  batch_known      INTEGER NOT NULL CHECK (batch_known IN (0,1)),
  costing_method   TEXT NOT NULL CHECK (costing_method IN ('known_batch','fifo','weighted_average','manual')),
  total_quantity   INTEGER NOT NULL CHECK (total_quantity > 0),
  total_cost_cents INTEGER NOT NULL CHECK (total_cost_cents >= 0),
  cause            TEXT,
  notes            TEXT,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_mortality_date ON mortality_records(org_id, record_date);

CREATE TABLE mortality_allocations (
  id              TEXT PRIMARY KEY,
  mortality_id    TEXT NOT NULL REFERENCES mortality_records(id),
  batch_id        TEXT NOT NULL REFERENCES chicken_batches(id),
  quantity        INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost_cents INTEGER NOT NULL,
  cost_cents      INTEGER NOT NULL,
  UNIQUE (mortality_id, batch_id)
);

-------------------------------------------------------------------------------- feed consumption
CREATE TABLE feed_consumption_records (
  id                TEXT PRIMARY KEY,
  org_id            TEXT NOT NULL REFERENCES organizations(id),
  ref_no            TEXT NOT NULL,
  record_date       TEXT NOT NULL,
  cage_id           TEXT REFERENCES cages(id),   -- NULL = farm level
  item_id           TEXT NOT NULL REFERENCES inventory_items(id),
  quantity_milli    INTEGER NOT NULL CHECK (quantity_milli > 0),
  cost_cents        INTEGER NOT NULL CHECK (cost_cents >= 0),
  allocation_method TEXT NOT NULL CHECK (allocation_method IN ('none','single_batch','proportional','manual')),
  journal_entry_id  TEXT REFERENCES journal_entries(id),
  notes             TEXT,
  created_by        TEXT REFERENCES users(id),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, ref_no)
);
CREATE INDEX idx_feed_date ON feed_consumption_records(org_id, record_date);

CREATE TABLE feed_cost_allocations (
  id             TEXT PRIMARY KEY,
  feed_record_id TEXT NOT NULL REFERENCES feed_consumption_records(id),
  batch_id       TEXT NOT NULL REFERENCES chicken_batches(id),
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli >= 0),
  cost_cents     INTEGER NOT NULL CHECK (cost_cents >= 0),
  UNIQUE (feed_record_id, batch_id)
);

-------------------------------------------------------------------------------- processing
CREATE TABLE processing_sessions (
  id                     TEXT PRIMARY KEY,
  org_id                 TEXT NOT NULL REFERENCES organizations(id),
  ref_no                 TEXT NOT NULL,
  session_date           TEXT NOT NULL,
  output_item_id         TEXT NOT NULL REFERENCES inventory_items(id),
  total_birds            INTEGER NOT NULL CHECK (total_birds > 0),
  total_live_weight_g    INTEGER NOT NULL CHECK (total_live_weight_g > 0),
  total_dressed_weight_g INTEGER NOT NULL CHECK (total_dressed_weight_g > 0),
  yield_bp               INTEGER NOT NULL,        -- dressed / live * 10000
  bird_cost_cents        INTEGER NOT NULL CHECK (bird_cost_cents >= 0),
  processing_cost_cents  INTEGER NOT NULL DEFAULT 0 CHECK (processing_cost_cents >= 0),
  money_account_id       TEXT REFERENCES money_accounts(id),
  journal_entry_id       TEXT REFERENCES journal_entries(id),
  notes                  TEXT,
  created_by             TEXT REFERENCES users(id),
  created_at             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (total_dressed_weight_g <= total_live_weight_g),
  CHECK (processing_cost_cents = 0 OR money_account_id IS NOT NULL),
  UNIQUE (org_id, ref_no)
);

CREATE TABLE processing_items (
  id               TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL REFERENCES processing_sessions(id),
  batch_id         TEXT NOT NULL REFERENCES chicken_batches(id),
  cage_id          TEXT NOT NULL REFERENCES cages(id),
  quantity         INTEGER NOT NULL CHECK (quantity > 0),
  live_weight_g    INTEGER CHECK (live_weight_g > 0),
  dressed_weight_g INTEGER CHECK (dressed_weight_g > 0),
  cost_cents       INTEGER NOT NULL,
  UNIQUE (session_id, batch_id, cage_id)
);

-------------------------------------------------------------------------------- pricing
CREATE TABLE pricing_rules (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL REFERENCES organizations(id),
  product_type TEXT NOT NULL CHECK (product_type IN ('live_chicken','dressed_chicken','egg','other')),
  name         TEXT NOT NULL,
  is_active    INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, product_type, name)
);

-- Versions are append-only so historical rates keep the formula they were computed with.
CREATE TABLE pricing_rule_versions (
  id             TEXT PRIMARY KEY,
  rule_id        TEXT NOT NULL REFERENCES pricing_rules(id),
  version        INTEGER NOT NULL,
  formula        TEXT NOT NULL CHECK (formula IN ('direct','divide_by_yield','multiply_by_yield','markup')),
  params_json    TEXT NOT NULL DEFAULT '{}',
  effective_from TEXT NOT NULL,
  confirmed_by_owner INTEGER NOT NULL DEFAULT 0,
  created_by     TEXT REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (rule_id, version)
);
CREATE TRIGGER trg_prv_immutable BEFORE UPDATE ON pricing_rule_versions BEGIN SELECT RAISE(ABORT,'POSTED_RECORD_IMMUTABLE'); END;

CREATE TABLE daily_prices (
  id                    TEXT PRIMARY KEY,
  org_id                TEXT NOT NULL REFERENCES organizations(id),
  price_date            TEXT NOT NULL,
  product_type          TEXT NOT NULL CHECK (product_type IN ('live_chicken','dressed_chicken','egg','other')),
  market_price_cents    INTEGER NOT NULL CHECK (market_price_cents >= 0),
  price_unit            TEXT NOT NULL CHECK (price_unit IN ('per_kg','per_bird','per_unit')),
  price_basis           TEXT NOT NULL CHECK (price_basis IN ('live_weight','dressed_weight','unit')),
  yield_bp              INTEGER CHECK (yield_bp > 0 AND yield_bp <= 10000),
  rule_version_id       TEXT REFERENCES pricing_rule_versions(id),
  calculated_rate_cents INTEGER NOT NULL CHECK (calculated_rate_cents >= 0),
  rate_unit             TEXT NOT NULL,
  notes                 TEXT,
  created_by            TEXT REFERENCES users(id),
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  superseded_by_id      TEXT REFERENCES daily_prices(id)
);
CREATE INDEX idx_daily_prices ON daily_prices(org_id, product_type, price_date);
CREATE TRIGGER trg_dp_immutable BEFORE UPDATE ON daily_prices
WHEN NEW.market_price_cents IS NOT OLD.market_price_cents OR NEW.calculated_rate_cents IS NOT OLD.calculated_rate_cents
  OR NEW.yield_bp IS NOT OLD.yield_bp OR NEW.rule_version_id IS NOT OLD.rule_version_id
  OR NEW.price_date IS NOT OLD.price_date
BEGIN SELECT RAISE(ABORT, 'POSTED_RECORD_IMMUTABLE'); END;

-------------------------------------------------------------------------------- notifications
CREATE TABLE reminder_rules (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id),
  kind        TEXT NOT NULL CHECK (kind IN ('vendor_payment','buyer_outstanding','cheque_due','batch_maturity',
                'feed_low','cage_capacity','daily_mortality','salary_due','recurring_expense')),
  config_json TEXT NOT NULL DEFAULT '{}',
  channels    TEXT NOT NULL DEFAULT 'push',   -- comma list: push,sms
  is_active   INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, kind)
);

CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id),
  user_id     TEXT REFERENCES users(id),
  kind        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  dedupe_key  TEXT NOT NULL,
  read_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (org_id, dedupe_key)
);

CREATE TABLE push_tokens (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  token      TEXT NOT NULL UNIQUE,
  platform   TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-------------------------------------------------------------------------------- integrations
CREATE TABLE external_integrations (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL REFERENCES organizations(id),
  kind        TEXT NOT NULL,               -- e.g. 'shop'
  name        TEXT NOT NULL,
  business_unit_id TEXT REFERENCES business_units(id),
  api_key_hash TEXT,
  status      TEXT NOT NULL DEFAULT 'active',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE integration_sync_logs (
  id             TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL REFERENCES external_integrations(id),
  direction      TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
  status         TEXT NOT NULL CHECK (status IN ('pending','success','failed')),
  attempts       INTEGER NOT NULL DEFAULT 0,
  payload_json   TEXT,
  error          TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE external_transaction_references (
  id             TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL REFERENCES external_integrations(id),
  external_id    TEXT NOT NULL,
  entity_type    TEXT NOT NULL,
  entity_id      TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (integration_id, external_id)
);

CREATE TABLE attachments (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL REFERENCES organizations(id),
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  r2_key       TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size_bytes   INTEGER NOT NULL,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
