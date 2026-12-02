import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PERMISSIONS, uuidv7, type CommandName, type CommandPayload } from '@farm/shared';
import type { Db, Stmt } from '../src/db';
import { bootstrapOrganization } from '../src/engine/bootstrap';
import { executeCommand } from '../src/engine/runner';
import type { Actor } from '../src/engine/context';

/** D1-compatible adapter over node:sqlite so tests exercise the real SQL, triggers and constraints. */
class TestStmt implements Stmt {
  constructor(
    private db: DatabaseSync,
    readonly sql: string,
    readonly params: unknown[] = [],
  ) {}
  bind(...values: unknown[]) {
    return new TestStmt(this.db, this.sql, values);
  }
  private args() {
    return this.params.map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v)) as never[];
  }
  async first<T>() {
    return (this.db.prepare(this.sql).get(...this.args()) as T) ?? null;
  }
  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...this.args()) as T[] };
  }
  async run() {
    return this.db.prepare(this.sql).run(...this.args());
  }
  exec() {
    return this.db.prepare(this.sql).run(...this.args());
  }
}

export class TestDb implements Db {
  readonly raw: DatabaseSync;
  constructor() {
    this.raw = new DatabaseSync(':memory:');
    this.raw.exec('PRAGMA foreign_keys = ON');
    const dir = join(__dirname, '..', 'migrations');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) this.raw.exec(readFileSync(join(dir, f), 'utf8'));
  }
  prepare(sql: string) {
    return new TestStmt(this.raw, sql);
  }
  async batch(stmts: Stmt[]) {
    this.raw.exec('BEGIN');
    try {
      const out = stmts.map((s) => (s as TestStmt).exec());
      this.raw.exec('COMMIT');
      return out;
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    }
  }
  q<T = Record<string, any>>(sql: string, ...p: unknown[]): T[] {
    return this.raw.prepare(sql).all(...(p as never[])) as T[];
  }
  one<T = Record<string, any>>(sql: string, ...p: unknown[]): T {
    return this.raw.prepare(sql).get(...(p as never[])) as T;
  }
}

export const D = '2026-11-01';

export async function setup() {
  const db = new TestDb();
  const boot = await bootstrapOrganization(db, {
    organizationName: 'Test Farm',
    owner: { email: 'owner@test.lk', fullName: 'Owner', password: 'password-123' },
  });
  const actor: Actor = { orgId: boot.orgId, userId: boot.userId, permissions: new Set(PERMISSIONS) };
  const ids = {
    farm: boot.farmBusinessUnitId,
    home: boot.householdBusinessUnitId,
    farmCash: db.one<{ id: string }>(`SELECT id FROM money_accounts WHERE name = 'Farm cash'`).id,
    homeCash: db.one<{ id: string }>(`SELECT id FROM money_accounts WHERE name = 'Household cash'`).id,
    cages: db.q<{ id: string }>('SELECT id FROM cages ORDER BY code').map((c) => c.id),
    dressed: db.one<{ id: string }>(`SELECT id FROM inventory_items WHERE item_class = 'dressed_chicken'`).id,
    eggs: db.one<{ id: string }>(`SELECT id FROM inventory_items WHERE item_class = 'egg'`).id,
    cat: (scope: string, name: string) =>
      db.one<{ id: string }>('SELECT id FROM expense_categories WHERE scope = ? AND name = ?', scope, name).id,
  };

  async function cmd<N extends CommandName>(name: N, payload: CommandPayload<N>, as: Actor = actor) {
    return executeCommand(db, as, { name, payload, idempotencyKey: uuidv7() });
  }
  /** run and assert success */
  async function ok<N extends CommandName>(name: N, payload: CommandPayload<N>, as: Actor = actor): Promise<any> {
    const r = await cmd(name, payload, as);
    if (!r.body.ok) throw new Error(`${name} failed: ${JSON.stringify(r.body.error)}`);
    return r.body.result;
  }
  /** run and return the error code */
  async function err<N extends CommandName>(name: N, payload: CommandPayload<N>, as: Actor = actor): Promise<string> {
    const r = await cmd(name, payload, as);
    if (r.body.ok) throw new Error(`${name} unexpectedly succeeded`);
    return r.body.error.code;
  }

  const acct = (key: string) => db.one<{ id: string }>('SELECT id FROM accounts WHERE system_key = ?', key).id;
  /** debit-positive balance of a system account (optionally for one party) */
  const bal = (key: string, partyId?: string) =>
    db.one<{ b: number | null }>(
      `SELECT SUM(debit_cents - credit_cents) AS b FROM journal_lines WHERE account_id = ? ${partyId ? 'AND party_id = ?' : ''}`,
      ...(partyId ? [acct(key), partyId] : [acct(key)]),
    ).b ?? 0;
  const cashBal = (moneyAccountId: string) =>
    db.one<{ b: number | null }>(
      `SELECT SUM(l.debit_cents - l.credit_cents) AS b FROM journal_lines l JOIN money_accounts m ON m.ledger_account_id = l.account_id WHERE m.id = ?`,
      moneyAccountId,
    ).b ?? 0;
  const birds = (batchId: string, cageId: string | null) =>
    db.one<{ q: number | null }>('SELECT SUM(quantity) AS q FROM chicken_movements WHERE batch_id = ? AND cage_id IS ?', batchId, cageId).q ?? 0;
  const occupancy = (cageId: string) => db.one<{ q: number | null }>('SELECT SUM(quantity) AS q FROM chicken_movements WHERE cage_id = ?', cageId).q ?? 0;
  const stock = (itemId: string, bu = ids.farm) =>
    db.one<{ q: number | null; c: number | null }>(
      'SELECT SUM(quantity_milli) AS q, SUM(total_cost_cents) AS c FROM inventory_movements WHERE item_id = ? AND business_unit_id = ?',
      itemId,
      bu,
    );
  const trialBalanced = () => {
    const r = db.one<{ d: number; c: number }>('SELECT SUM(debit_cents) AS d, SUM(credit_cents) AS c FROM journal_lines');
    return r.d === r.c;
  };

  // ---- common fixtures
  async function vendor(name = 'Chick Vendor') {
    const id = uuidv7();
    await ok('party.create', { id, name, roles: ['vendor'] });
    return id;
  }
  async function buyer(name = 'Buyer') {
    const id = uuidv7();
    await ok('party.create', { id, name, roles: ['buyer'] });
    return id;
  }
  async function feedItem(name = 'Broiler starter') {
    const id = uuidv7();
    await ok('inventory.item.create', { id, name, itemClass: 'feed', unit: 'kg' });
    return id;
  }
  /** buys `qty` chicks at `price` cents each on credit, returns batchId */
  async function buyChicks(vendorId: string, qty: number, price: number, date = D) {
    const batchId = uuidv7();
    const r = await ok('purchase.create', { id: uuidv7(), partyId: vendorId, date, lines: [{ type: 'chicks', quantity: qty, unitPriceCents: price, batch: { id: batchId } }] });
    return { batchId, purchaseId: r.purchaseId as string, result: r };
  }
  async function allocate(batchId: string, cageId: string, qty: number) {
    return ok('batch.allocate', { id: uuidv7(), batchId, cageId, quantity: qty, date: D });
  }

  return { db, actor, ids, cmd, ok, err, bal, cashBal, birds, occupancy, stock, trialBalanced, vendor, buyer, feedItem, buyChicks, allocate, acct };
}

export const id = () => uuidv7();
