import { mulDivRound, uuidv7, type Permission } from '@farm/shared';
import { all, first, type Db, type Stmt } from '../db';
import { AppError, forbidden, notFound, rule } from '../lib/errors';

export interface Actor {
  orgId: string;
  userId: string | null;
  permissions: Set<string>;
}

export interface JournalLineInput {
  /** system_key of a system account, or an explicit account id via accountId */
  account?: string;
  accountId?: string;
  bu: string;
  partyId?: string | null;
  workerId?: string | null;
  debit?: number;
  credit?: number;
  memo?: string | null;
}

export interface JournalInput {
  date: string;
  memo?: string | null;
  sourceType: string;
  sourceId: string | null;
  reversalOfId?: string | null;
  lines: JournalLineInput[];
}

type StockKey = string;

/**
 * Collects every statement of one business operation so it can be executed as ONE D1 batch.
 * Reads go to the DB; pending deltas from statements not yet executed are tracked in memory so
 * a command that touches the same stock twice still validates correctly.
 */
export class CommandContext {
  readonly stmts: Stmt[] = [];
  readonly now = new Date().toISOString();
  private refCounters = new Map<string, number>();
  private accountCache = new Map<string, string>();
  private buCache = new Map<string, string>();
  private pendingInv = new Map<StockKey, { qty: number; cost: number }>();
  private pendingBirds = new Map<StockKey, number>();
  private pendingBatch = new Map<string, { qty: number; cost: number }>();
  readonly audits: { action: string; entityType: string; entityId: string | null; data?: unknown }[] = [];

  constructor(
    readonly db: Db,
    readonly actor: Actor,
    readonly requestId: string | null = null,
  ) {}

  get orgId() {
    return this.actor.orgId;
  }
  get userId() {
    return this.actor.userId;
  }

  can(p: Permission) {
    return this.actor.permissions.has(p);
  }
  require(p: Permission) {
    if (!this.can(p)) throw forbidden(p);
  }

  newId() {
    return uuidv7();
  }

  add(sql: string, ...params: unknown[]) {
    this.stmts.push(this.db.prepare(sql).bind(...params.map((p) => (p === undefined ? null : p))));
  }

  insert(table: string, row: Record<string, unknown>) {
    const cols = Object.keys(row).filter((k) => row[k] !== undefined);
    this.add(
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      ...cols.map((c) => row[c]),
    );
  }

  audit(action: string, entityType: string, entityId: string | null, data?: unknown) {
    this.audits.push({ action, entityType, entityId, data });
  }

  // ------------------------------------------------------------------ reads
  all<T>(sql: string, ...params: unknown[]) {
    return all<T>(this.db, sql, ...params);
  }
  first<T>(sql: string, ...params: unknown[]) {
    return first<T>(this.db, sql, ...params);
  }

  async mustGet<T>(what: string, sql: string, ...params: unknown[]): Promise<T> {
    const row = await this.first<T>(sql, ...params);
    if (!row) throw notFound(what);
    return row;
  }

  // ------------------------------------------------------------------ reference numbers
  async ref(prefix: string): Promise<string> {
    let n = this.refCounters.get(prefix);
    if (n === undefined) {
      const row = await this.first<{ next_value: number }>(
        'SELECT next_value FROM ref_sequences WHERE org_id = ? AND prefix = ?',
        this.orgId,
        prefix,
      );
      n = row?.next_value ?? 1;
    }
    this.refCounters.set(prefix, n + 1);
    return `${prefix}-${String(n).padStart(6, '0')}`;
  }

  /** Statements that persist the sequence counters; appended by the runner. */
  sequenceStatements() {
    for (const [prefix, next] of this.refCounters) {
      this.add(
        `INSERT INTO ref_sequences (org_id, prefix, next_value) VALUES (?, ?, ?)
         ON CONFLICT (org_id, prefix) DO UPDATE SET next_value = excluded.next_value`,
        this.orgId,
        prefix,
        next,
      );
    }
  }

  // ------------------------------------------------------------------ accounts & business units
  async accountId(systemKey: string): Promise<string> {
    const hit = this.accountCache.get(systemKey);
    if (hit) return hit;
    const row = await this.first<{ id: string }>(
      'SELECT id FROM accounts WHERE org_id = ? AND system_key = ?',
      this.orgId,
      systemKey,
    );
    if (!row) throw new AppError('CONFIG_MISSING', `System account '${systemKey}' missing`, 500);
    this.accountCache.set(systemKey, row.id);
    return row.id;
  }

  async defaultBu(kind: 'farm' | 'household' | 'shop'): Promise<string> {
    const hit = this.buCache.get(kind);
    if (hit) return hit;
    const row = await this.first<{ id: string }>(
      'SELECT id FROM business_units WHERE org_id = ? AND kind = ? AND is_active = 1 ORDER BY created_at LIMIT 1',
      this.orgId,
      kind,
    );
    if (!row) throw new AppError('CONFIG_MISSING', `No active ${kind} business unit`, 500);
    this.buCache.set(kind, row.id);
    return row.id;
  }

  async bu(id: string): Promise<{ id: string; kind: string }> {
    return this.mustGet('Business unit', 'SELECT id, kind FROM business_units WHERE id = ? AND org_id = ?', id, this.orgId);
  }

  async setting<T>(key: string, fallback: T): Promise<T> {
    const row = await this.first<{ value_json: string }>(
      'SELECT value_json FROM settings WHERE org_id = ? AND key = ?',
      this.orgId,
      key,
    );
    return row ? (JSON.parse(row.value_json) as T) : fallback;
  }

  // ------------------------------------------------------------------ journal
  /**
   * Emits a balanced, posted journal entry. Zero lines are dropped; returns null if nothing remains.
   * Throws (before anything is written) if debits != credits.
   */
  async journal(input: JournalInput): Promise<string | null> {
    const out: { accountId: string; bu: string; debit: number; credit: number; partyId: string | null; workerId: string | null; memo: string | null }[] = [];
    for (const l of input.lines) {
      const net = (l.debit ?? 0) - (l.credit ?? 0);
      if (!Number.isSafeInteger(net)) throw new AppError('INTERNAL', 'non-integer journal amount', 500);
      if (net === 0) continue;
      const accountId = l.accountId ?? (await this.accountId(l.account!));
      out.push({
        accountId,
        bu: l.bu,
        debit: net > 0 ? net : 0,
        credit: net < 0 ? -net : 0,
        partyId: l.partyId ?? null,
        workerId: l.workerId ?? null,
        memo: l.memo ?? null,
      });
    }
    if (out.length === 0) return null;
    const dr = out.reduce((s, l) => s + l.debit, 0);
    const cr = out.reduce((s, l) => s + l.credit, 0);
    if (dr !== cr) throw new AppError('JOURNAL_UNBALANCED', `Journal not balanced: Dr ${dr} vs Cr ${cr}`, 500);
    const id = this.newId();
    const ref = await this.ref('JE');
    this.insert('journal_entries', {
      id,
      org_id: this.orgId,
      ref_no: ref,
      entry_date: input.date,
      memo: input.memo ?? null,
      source_type: input.sourceType,
      source_id: input.sourceId,
      status: 'draft',
      reversal_of_id: input.reversalOfId ?? null,
      created_by: this.userId,
      created_at: this.now,
    });
    out.forEach((l, i) =>
      this.insert('journal_lines', {
        id: this.newId(),
        entry_id: id,
        org_id: this.orgId,
        line_no: i + 1,
        account_id: l.accountId,
        business_unit_id: l.bu,
        party_id: l.partyId,
        worker_id: l.workerId,
        debit_cents: l.debit,
        credit_cents: l.credit,
        memo: l.memo,
      }),
    );
    this.add(`UPDATE journal_entries SET status = 'posted', posted_at = ? WHERE id = ?`, this.now, id);
    return id;
  }

  // ------------------------------------------------------------------ inventory stock
  async inventoryBalance(itemId: string, buId: string): Promise<{ qty: number; cost: number }> {
    const row = await this.first<{ qty: number | null; cost: number | null }>(
      `SELECT SUM(quantity_milli) AS qty, SUM(total_cost_cents) AS cost
         FROM inventory_movements WHERE item_id = ? AND business_unit_id = ?`,
      itemId,
      buId,
    );
    const p = this.pendingInv.get(`${itemId}|${buId}`) ?? { qty: 0, cost: 0 };
    return { qty: (row?.qty ?? 0) + p.qty, cost: (row?.cost ?? 0) + p.cost };
  }

  /** Cost of issuing `qty` milli-units using org's configured costing method (weighted_average | fifo). */
  async issueCost(itemId: string, buId: string, qty: number, itemName = 'item'): Promise<number> {
    const bal = await this.inventoryBalance(itemId, buId);
    if (qty > bal.qty)
      throw rule('NEGATIVE_INVENTORY', `Not enough ${itemName}: available ${bal.qty / 1000}, requested ${qty / 1000}`, {
        itemId,
        available: bal.qty,
        requested: qty,
      });
    if (qty === bal.qty) return bal.cost;
    const method = await this.setting<string>('inventory.costing_method', 'weighted_average');
    if (method === 'fifo') {
      const outRow = await this.first<{ out_qty: number | null }>(
        'SELECT SUM(-quantity_milli) AS out_qty FROM inventory_movements WHERE item_id = ? AND business_unit_id = ? AND quantity_milli < 0',
        itemId,
        buId,
      );
      const pending = this.pendingInv.get(`${itemId}|${buId}`);
      let skip = (outRow?.out_qty ?? 0) + (pending && pending.qty < 0 ? -pending.qty : 0);
      const ins = await this.all<{ quantity_milli: number; total_cost_cents: number }>(
        `SELECT quantity_milli, total_cost_cents FROM inventory_movements
          WHERE item_id = ? AND business_unit_id = ? AND quantity_milli > 0
          ORDER BY movement_date ASC, created_at ASC, id ASC`,
        itemId,
        buId,
      );
      if (pending && pending.qty > 0) ins.push({ quantity_milli: pending.qty, total_cost_cents: pending.cost });
      let rem = qty;
      let cost = 0;
      for (const layer of ins) {
        if (skip >= layer.quantity_milli) {
          skip -= layer.quantity_milli;
          continue;
        }
        const avail = layer.quantity_milli - skip;
        const availCost = skip > 0 ? layer.total_cost_cents - mulDivRound(layer.total_cost_cents, skip, layer.quantity_milli) : layer.total_cost_cents;
        skip = 0;
        const take = Math.min(rem, avail);
        cost += take === avail ? availCost : mulDivRound(availCost, take, avail);
        rem -= take;
        if (rem === 0) break;
      }
      return cost;
    }
    return mulDivRound(bal.cost, qty, bal.qty);
  }

  inventoryMovement(m: {
    itemId: string;
    buId: string;
    date: string;
    type: string;
    qty: number;
    cost: number;
    sourceType: string;
    sourceId: string;
    cageId?: string | null;
    batchId?: string | null;
    notes?: string | null;
  }) {
    const key = `${m.itemId}|${m.buId}`;
    const p = this.pendingInv.get(key) ?? { qty: 0, cost: 0 };
    this.pendingInv.set(key, { qty: p.qty + m.qty, cost: p.cost + m.cost });
    this.insert('inventory_movements', {
      id: this.newId(),
      org_id: this.orgId,
      item_id: m.itemId,
      business_unit_id: m.buId,
      movement_date: m.date,
      movement_type: m.type,
      quantity_milli: m.qty,
      total_cost_cents: m.cost,
      source_type: m.sourceType,
      source_id: m.sourceId,
      cage_id: m.cageId ?? null,
      batch_id: m.batchId ?? null,
      notes: m.notes ?? null,
      created_by: this.userId,
      created_at: this.now,
    });
  }

  // ------------------------------------------------------------------ bird stock
  async birdsAt(batchId: string, cageId: string | null): Promise<number> {
    const row = await this.first<{ q: number | null }>(
      'SELECT SUM(quantity) AS q FROM chicken_movements WHERE batch_id = ? AND cage_id IS ?',
      batchId,
      cageId,
    );
    return (row?.q ?? 0) + (this.pendingBirds.get(`${batchId}|${cageId}`) ?? 0);
  }

  async cageOccupancy(cageId: string): Promise<number> {
    const row = await this.first<{ q: number | null }>('SELECT SUM(quantity) AS q FROM chicken_movements WHERE cage_id = ?', cageId);
    let pending = 0;
    for (const [k, v] of this.pendingBirds) if (k.endsWith(`|${cageId}`)) pending += v;
    return (row?.q ?? 0) + pending;
  }

  /** Remaining live birds and their remaining purchase cost for a batch (all cages + unhoused). */
  async batchBalance(batchId: string): Promise<{ qty: number; cost: number }> {
    const row = await this.first<{ q: number | null; c: number | null }>(
      'SELECT SUM(quantity) AS q, SUM(cost_cents) AS c FROM chicken_movements WHERE batch_id = ?',
      batchId,
    );
    const p = this.pendingBatch.get(batchId) ?? { qty: 0, cost: 0 };
    return { qty: (row?.q ?? 0) + p.qty, cost: (row?.c ?? 0) + p.cost };
  }

  /** Cost of removing `qty` birds from a batch: average remaining cost; exact on the last bird. */
  async birdIssueCost(batchId: string, qty: number): Promise<number> {
    const bal = await this.batchBalance(batchId);
    if (qty > bal.qty) throw rule('NEGATIVE_BIRD_STOCK', `Batch has only ${bal.qty} birds`, { batchId, available: bal.qty });
    if (qty === bal.qty) return bal.cost;
    return mulDivRound(bal.cost, qty, bal.qty);
  }

  birdMovement(m: {
    batchId: string;
    cageId: string | null;
    date: string;
    type: string;
    qty: number;
    cost?: number;
    groupId: string;
    sourceType: string;
    sourceId: string;
    maintenanceOverride?: boolean;
    reason?: string | null;
    notes?: string | null;
  }) {
    const key = `${m.batchId}|${m.cageId}`;
    this.pendingBirds.set(key, (this.pendingBirds.get(key) ?? 0) + m.qty);
    const pb = this.pendingBatch.get(m.batchId) ?? { qty: 0, cost: 0 };
    this.pendingBatch.set(m.batchId, { qty: pb.qty + m.qty, cost: pb.cost + (m.cost ?? 0) });
    this.insert('chicken_movements', {
      id: this.newId(),
      org_id: this.orgId,
      batch_id: m.batchId,
      cage_id: m.cageId,
      movement_date: m.date,
      movement_type: m.type,
      quantity: m.qty,
      cost_cents: m.cost ?? 0,
      group_id: m.groupId,
      source_type: m.sourceType,
      source_id: m.sourceId,
      maintenance_override: m.maintenanceOverride ? 1 : 0,
      reason: m.reason ?? null,
      notes: m.notes ?? null,
      created_by: this.userId,
      created_at: this.now,
    });
  }
}
