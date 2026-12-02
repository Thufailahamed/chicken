import { DEFAULT_ROLES, SETTINGS, uuidv7 } from '@farm/shared';
import type { Db, Stmt } from '../db';
import { hashPassword } from '../lib/crypto';
import { colomboToday } from '../lib/time';
import { DEFAULT_EXPENSE_CATEGORIES, SYSTEM_ACCOUNTS } from './chart';

export interface BootstrapInput {
  organizationName: string;
  owner: { email: string; fullName: string; password: string };
  /** initial cages; the brief says three cages of ~50-100 birds. Editable afterwards. */
  cages?: { code: string; name: string; capacity: number }[];
}

/**
 * Creates an organisation with its required configuration in one atomic batch:
 * business units, roles, chart of accounts, cash accounts, expense categories, settings,
 * pricing rules (unconfirmed), reminder rules, the three existing cages and the owner user.
 * No transactional/dummy data is created.
 */
export async function bootstrapOrganization(db: Db, input: BootstrapInput) {
  const s: Stmt[] = [];
  const add = (sql: string, ...p: unknown[]) => s.push(db.prepare(sql).bind(...p));
  const orgId = uuidv7();
  const farmBu = uuidv7();
  const homeBu = uuidv7();
  const today = colomboToday();

  add('INSERT INTO organizations (id, name) VALUES (?, ?)', orgId, input.organizationName);
  add(`INSERT INTO business_units (id, org_id, kind, code, name) VALUES (?, ?, 'farm', 'FARM', 'Farm')`, farmBu, orgId);
  add(`INSERT INTO business_units (id, org_id, kind, code, name) VALUES (?, ?, 'household', 'HOME', 'Household')`, homeBu, orgId);

  const roleIds: Record<string, string> = {};
  for (const [key, def] of Object.entries(DEFAULT_ROLES)) {
    const rid = uuidv7();
    roleIds[key] = rid;
    add('INSERT INTO roles (id, org_id, key, name, is_system) VALUES (?, ?, ?, ?, 1)', rid, orgId, key, def.name);
    for (const p of def.permissions) add('INSERT INTO role_permissions (role_id, permission_key) VALUES (?, ?)', rid, p);
  }

  for (const a of SYSTEM_ACCOUNTS)
    add('INSERT INTO accounts (id, org_id, code, name, type, system_key) VALUES (?, ?, ?, ?, ?, ?)', uuidv7(), orgId, a.code, a.name, a.type, a.key);

  const cash = [
    { name: 'Farm cash', code: '1010', bu: farmBu },
    { name: 'Household cash', code: '1011', bu: homeBu },
  ];
  for (const c of cash) {
    const acc = uuidv7();
    add(`INSERT INTO accounts (id, org_id, code, name, type) VALUES (?, ?, ?, ?, 'asset')`, acc, orgId, c.code, c.name);
    add(
      `INSERT INTO money_accounts (id, org_id, kind, name, business_unit_id, ledger_account_id) VALUES (?, ?, 'cash', ?, ?, ?)`,
      uuidv7(),
      orgId,
      c.name,
      c.bu,
      acc,
    );
  }

  const codeBase = { farm: 5400, household: 6200, shared: 5900 } as const;
  for (const group of DEFAULT_EXPENSE_CATEGORIES) {
    group.names.forEach((name, i) => {
      const acc = uuidv7();
      const label = group.scope === 'household' ? `Household - ${name}` : group.scope === 'shared' ? `Shared - ${name}` : `Farm - ${name}`;
      add(`INSERT INTO accounts (id, org_id, code, name, type) VALUES (?, ?, ?, ?, 'expense')`, acc, orgId, String(codeBase[group.scope] + i * 10), label);
      add('INSERT INTO expense_categories (id, org_id, name, scope, ledger_account_id) VALUES (?, ?, ?, ?, ?)', uuidv7(), orgId, name, group.scope, acc);
    });
  }

  for (const [key, def] of Object.entries(SETTINGS))
    add(
      'INSERT INTO settings (org_id, key, value_json, needs_confirmation) VALUES (?, ?, ?, ?)',
      orgId,
      key,
      JSON.stringify(def.default),
      def.needsConfirmation ? 1 : 0,
    );

  for (const product of ['live_chicken', 'dressed_chicken'] as const) {
    const rule = uuidv7();
    add(`INSERT INTO pricing_rules (id, org_id, product_type, name) VALUES (?, ?, ?, 'Default')`, rule, orgId, product);
    add(
      `INSERT INTO pricing_rule_versions (id, rule_id, version, formula, params_json, effective_from, confirmed_by_owner)
       VALUES (?, ?, 1, 'direct', '{}', ?, 0)`,
      uuidv7(),
      rule,
      today,
    );
  }

  const reminders: [string, object][] = [
    ['vendor_payment', { daysBeforeDue: 2 }],
    ['buyer_outstanding', { overdueDays: 7 }],
    ['cheque_due', { daysBefore: 1 }],
    ['batch_maturity', { daysBefore: 3 }],
    ['feed_low', {}],
    ['cage_capacity', { thresholdBp: 9000 }],
    ['daily_mortality', { hourLocal: 18 }],
    ['salary_due', { dayOfMonth: 28 }],
    ['recurring_expense', { daysBefore: 2 }],
  ];
  for (const [kind, cfg] of reminders)
    add('INSERT INTO reminder_rules (id, org_id, kind, config_json) VALUES (?, ?, ?, ?)', uuidv7(), orgId, kind, JSON.stringify(cfg));

  const cages = input.cages ?? [
    { code: 'C1', name: 'Cage 1', capacity: 100 },
    { code: 'C2', name: 'Cage 2', capacity: 100 },
    { code: 'C3', name: 'Cage 3', capacity: 100 },
  ];
  for (const c of cages)
    add('INSERT INTO cages (id, org_id, business_unit_id, code, name, capacity) VALUES (?, ?, ?, ?, ?, ?)', uuidv7(), orgId, farmBu, c.code, c.name, c.capacity);

  // Products the farm itself produces (needed by processing and egg sales).
  add(`INSERT INTO inventory_items (id, org_id, name, item_class, unit) VALUES (?, ?, 'Dressed chicken', 'dressed_chicken', 'kg')`, uuidv7(), orgId);
  add(`INSERT INTO inventory_items (id, org_id, name, item_class, unit) VALUES (?, ?, 'Eggs', 'egg', 'egg')`, uuidv7(), orgId);

  const userId = uuidv7();
  const pw = await hashPassword(input.owner.password);
  add(
    'INSERT INTO users (id, email, full_name, password_hash, password_salt, password_iterations) VALUES (?, ?, ?, ?, ?, ?)',
    userId,
    input.owner.email.toLowerCase(),
    input.owner.fullName,
    pw.hash,
    pw.salt,
    pw.iterations,
  );
  add('INSERT INTO memberships (id, org_id, user_id, role_id) VALUES (?, ?, ?, ?)', uuidv7(), orgId, userId, roleIds.owner);
  add(
    `INSERT INTO audit_logs (id, org_id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, 'organization.bootstrap', 'organization', ?)`,
    uuidv7(),
    orgId,
    userId,
    orgId,
  );

  await db.batch(s);
  return { orgId, userId, farmBusinessUnitId: farmBu, householdBusinessUnitId: homeBu };
}
