import type { CommandContext } from '../engine/context';
import { rule } from '../lib/errors';

export interface PartyRow {
  id: string;
  name: string;
  status: string;
  roles: string;
}

export async function getParty(ctx: CommandContext, id: string, role?: 'vendor' | 'buyer'): Promise<PartyRow> {
  const p = await ctx.mustGet<PartyRow>(
    'Party',
    `SELECT p.id, p.name, p.status, COALESCE((SELECT group_concat(role) FROM party_roles WHERE party_id = p.id), '') AS roles
       FROM parties p WHERE p.id = ? AND p.org_id = ?`,
    id,
    ctx.orgId,
  );
  if (p.status !== 'active') throw rule('PARTY_INACTIVE', `${p.name} is inactive`);
  if (role && !p.roles.split(',').includes(role)) throw rule('PARTY_ROLE_MISSING', `${p.name} is not registered as a ${role}`);
  return p;
}

export interface MoneyAccountRow {
  id: string;
  kind: 'cash' | 'bank';
  name: string;
  business_unit_id: string;
  ledger_account_id: string;
  is_active: number;
}

export async function getMoneyAccount(ctx: CommandContext, id: string, kind?: 'cash' | 'bank'): Promise<MoneyAccountRow> {
  const a = await ctx.mustGet<MoneyAccountRow>(
    'Cash/bank account',
    'SELECT id, kind, name, business_unit_id, ledger_account_id, is_active FROM money_accounts WHERE id = ? AND org_id = ?',
    id,
    ctx.orgId,
  );
  if (!a.is_active) throw rule('ACCOUNT_INACTIVE', `${a.name} is inactive`);
  if (kind && a.kind !== kind) throw rule('ACCOUNT_KIND_MISMATCH', `${a.name} is not a ${kind} account`);
  return a;
}

/** Ledger balance of a cash/bank account (posted lines only). */
export async function moneyBalance(ctx: CommandContext, ledgerAccountId: string): Promise<number> {
  const r = await ctx.first<{ b: number | null }>(
    `SELECT SUM(l.debit_cents - l.credit_cents) AS b FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
      WHERE l.account_id = ?`,
    ledgerAccountId,
  );
  return r?.b ?? 0;
}

export interface ItemRow {
  id: string;
  name: string;
  item_class: string;
  unit: string;
  status: string;
}

export async function getItem(ctx: CommandContext, id: string): Promise<ItemRow> {
  const it = await ctx.mustGet<ItemRow>(
    'Inventory item',
    'SELECT id, name, item_class, unit, status FROM inventory_items WHERE id = ? AND org_id = ?',
    id,
    ctx.orgId,
  );
  if (it.status !== 'active') throw rule('ITEM_INACTIVE', `${it.name} is inactive`);
  return it;
}

export interface CageRow {
  id: string;
  code: string;
  name: string;
  capacity: number;
  status: string;
  allow_mixed_batches: number;
  business_unit_id: string;
}

export async function getCage(ctx: CommandContext, id: string): Promise<CageRow> {
  return ctx.mustGet<CageRow>(
    'Cage',
    'SELECT id, code, name, capacity, status, allow_mixed_batches, business_unit_id FROM cages WHERE id = ? AND org_id = ?',
    id,
    ctx.orgId,
  );
}

export interface BatchRow {
  id: string;
  batch_no: string;
  status: string;
  business_unit_id: string;
  initial_quantity: number;
  unit_cost_cents: number;
  total_cost_cents: number;
  purchase_date: string;
}

export async function getBatch(ctx: CommandContext, id: string, mustBeActive = true): Promise<BatchRow> {
  const b = await ctx.mustGet<BatchRow>(
    'Batch',
    `SELECT id, batch_no, status, business_unit_id, initial_quantity, unit_cost_cents, total_cost_cents, purchase_date
       FROM chicken_batches WHERE id = ? AND org_id = ?`,
    id,
    ctx.orgId,
  );
  if (mustBeActive && b.status !== 'active') throw rule('BATCH_NOT_ACTIVE', `Batch ${b.batch_no} is ${b.status}`);
  return b;
}

export const isReversed = async (ctx: CommandContext, sourceType: string, sourceId: string) =>
  !!(await ctx.first('SELECT 1 AS x FROM reversals WHERE source_type = ? AND source_id = ?', sourceType, sourceId));

const DOC_TOTAL_SQL: Record<string, string> = {
  sale: 'SELECT total_cents AS t, party_id AS p FROM sales WHERE id = ? AND org_id = ?',
  purchase: 'SELECT total_cents AS t, party_id AS p FROM purchases WHERE id = ? AND org_id = ?',
  salary: 'SELECT gross_cents AS t, worker_id AS p FROM salary_records WHERE id = ? AND org_id = ?',
  expense: 'SELECT total_cents AS t, party_id AS p FROM expenses WHERE id = ? AND org_id = ? AND money_account_id IS NULL',
};

/** Outstanding (unsettled) amount of a document, excluding reversed settlements. */
export async function documentOutstanding(ctx: CommandContext, type: string, id: string) {
  const doc = await ctx.mustGet<{ t: number; p: string }>(`${type} document`, DOC_TOTAL_SQL[type]!, id, ctx.orgId);
  const paid = await ctx.first<{ s: number | null }>(
    `SELECT SUM(a.amount_cents) AS s FROM settlement_allocations a
      WHERE a.document_type = ? AND a.document_id = ?
        AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'settlement' AND r.source_id = a.settlement_id)`,
    type,
    id,
  );
  return { total: doc.t, partyOrWorker: doc.p, outstanding: doc.t - (paid?.s ?? 0) };
}
