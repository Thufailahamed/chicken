import type { Db } from '../db';
import { all, first } from '../db';
import { addDays, daysBetween } from '../lib/time';
import { openDocuments } from './lists';

/**
 * Reports. Every figure comes from journal lines or stock movements.
 * - Accrual basis (P&L, balance sheet): revenue when invoiced, cost when goods are used/sold/die.
 * - Cash basis (cash flow): only movements on cash/bank accounts. Cheques in hand are not cash.
 * - Internal transfers (cash<->bank, farm->shop stock) are never income or expense.
 */

const LINES = `FROM journal_lines l
  JOIN journal_entries e ON e.id = l.entry_id AND e.status = 'posted'
  JOIN accounts a ON a.id = l.account_id
  JOIN business_units bu ON bu.id = l.business_unit_id`;

const rev = (type: string, col: string) => `EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = '${type}' AND r.source_id = ${col})`;

export async function trialBalance(db: Db, org: string, asOf: string) {
  const rows = await all<{ debit_cents: number; credit_cents: number }>(
    db,
    `SELECT a.code, a.name, a.type, SUM(l.debit_cents) AS debit_cents, SUM(l.credit_cents) AS credit_cents,
            SUM(l.debit_cents - l.credit_cents) AS balance_cents
       ${LINES} WHERE l.org_id = ? AND e.entry_date <= ? GROUP BY a.id ORDER BY a.code`,
    org, asOf,
  );
  const dr = rows.reduce((s, r) => s + r.debit_cents, 0);
  const cr = rows.reduce((s, r) => s + r.credit_cents, 0);
  return { asOf, rows, totals: { debitCents: dr, creditCents: cr, balanced: dr === cr } };
}

export async function generalLedger(db: Db, org: string, accountId: string, from: string, to: string) {
  const opening = await first<{ b: number | null }>(
    db,
    `SELECT SUM(l.debit_cents - l.credit_cents) AS b ${LINES} WHERE l.org_id = ? AND l.account_id = ? AND e.entry_date < ?`,
    org, accountId, from,
  );
  let run = opening?.b ?? 0;
  const rows = await all<{ debit_cents: number; credit_cents: number }>(
    db,
    `SELECT e.entry_date, e.ref_no, e.memo, e.source_type, l.debit_cents, l.credit_cents, bu.code AS business_unit, l.party_id
       ${LINES} WHERE l.org_id = ? AND l.account_id = ? AND e.entry_date BETWEEN ? AND ? ORDER BY e.entry_date, e.created_at`,
    org, accountId, from, to,
  );
  return { openingCents: opening?.b ?? 0, rows: rows.map((r) => ({ ...r, balance_cents: (run += r.debit_cents - r.credit_cents) })), closingCents: run };
}

/** Accrual P&L split by cost centre. Household is never part of farm operating profit. */
export async function profitLoss(db: Db, org: string, from: string, to: string) {
  const rows = await all<{ kind: string; type: string; code: string; name: string; amount_cents: number }>(
    db,
    `SELECT bu.kind, a.type, a.code, a.name,
            SUM(CASE WHEN a.type = 'income' THEN l.credit_cents - l.debit_cents ELSE l.debit_cents - l.credit_cents END) AS amount_cents
       ${LINES} WHERE l.org_id = ? AND a.type IN ('income','expense') AND e.entry_date BETWEEN ? AND ?
      GROUP BY bu.kind, a.id HAVING amount_cents <> 0 ORDER BY bu.kind, a.code`,
    org, from, to,
  );
  const section = (kind: string) => {
    const income = rows.filter((r) => r.kind === kind && r.type === 'income');
    const expenses = rows.filter((r) => r.kind === kind && r.type === 'expense');
    const ti = income.reduce((s, r) => s + r.amount_cents, 0);
    const te = expenses.reduce((s, r) => s + r.amount_cents, 0);
    return { income, expenses, totalIncomeCents: ti, totalExpenseCents: te, netCents: ti - te };
  };
  const farm = section('farm');
  const household = section('household');
  const shop = section('shop');
  const includeStock = await first<{ value_json: string }>(db, `SELECT value_json FROM settings WHERE org_id = ? AND key = 'profit.include_closing_stock'`, org);
  return {
    basis: 'accrual',
    from,
    to,
    closingStockIncluded: includeStock ? JSON.parse(includeStock.value_json) : true,
    farm: { ...farm, operatingProfitCents: farm.netCents },
    shop,
    household: { ...household, totalHouseholdExpenseCents: household.totalExpenseCents - household.totalIncomeCents },
    combined: { ownerLevelNetCents: farm.netCents + shop.netCents + household.netCents },
  };
}

export async function balanceSheet(db: Db, org: string, asOf: string) {
  const rows = await all<{ type: string; code: string; name: string; balance_cents: number }>(
    db,
    `SELECT a.type, a.code, a.name, SUM(l.debit_cents - l.credit_cents) AS balance_cents
       ${LINES} WHERE l.org_id = ? AND e.entry_date <= ? GROUP BY a.id HAVING balance_cents <> 0 ORDER BY a.code`,
    org, asOf,
  );
  const sum = (t: string) => rows.filter((r) => r.type === t).reduce((s, r) => s + r.balance_cents, 0);
  const assets = sum('asset');
  const liabilities = -sum('liability');
  const equity = -sum('equity');
  const earnings = -(sum('income') + sum('expense'));
  return {
    asOf,
    assets: rows.filter((r) => r.type === 'asset'),
    liabilities: rows.filter((r) => r.type === 'liability').map((r) => ({ ...r, balance_cents: -r.balance_cents })),
    equity: rows.filter((r) => r.type === 'equity').map((r) => ({ ...r, balance_cents: -r.balance_cents })),
    totals: { assetsCents: assets, liabilitiesCents: liabilities, equityCents: equity, retainedEarningsCents: earnings, balanced: assets === liabilities + equity + earnings },
  };
}

const CASH_CLASS = `CASE e.source_type
    WHEN 'settlement' THEN CASE WHEN l.debit_cents > 0 THEN 'collections' ELSE 'payments' END
    WHEN 'expense' THEN 'expenses' WHEN 'processing' THEN 'processing costs' WHEN 'capital' THEN 'owner capital / drawings'
    WHEN 'money_transfer' THEN 'internal transfers' WHEN 'cheque' THEN 'cheques cleared' WHEN 'opening_balance' THEN 'opening balances'
    WHEN 'reversal' THEN 'reversals' ELSE e.source_type END`;

/** Actual money movement (cash basis). Optionally only one business unit's cash/bank accounts. */
export async function cashFlow(db: Db, org: string, from: string, to: string, businessUnitKind?: string) {
  const filter = `l.org_id = ? AND a.id IN (SELECT ledger_account_id FROM money_accounts WHERE org_id = ?) ${businessUnitKind ? 'AND bu.kind = ?' : ''}`;
  const p = businessUnitKind ? [org, org, businessUnitKind] : [org, org];
  const opening = await first<{ b: number | null }>(db, `SELECT SUM(l.debit_cents - l.credit_cents) AS b ${LINES} WHERE ${filter} AND e.entry_date < ?`, ...p, from);
  const rows = await all<{ category: string; inflow_cents: number; outflow_cents: number }>(
    db,
    `SELECT ${CASH_CLASS} AS category, SUM(l.debit_cents) AS inflow_cents, SUM(l.credit_cents) AS outflow_cents
       ${LINES} WHERE ${filter} AND e.entry_date BETWEEN ? AND ? GROUP BY category ORDER BY category`,
    ...p, from, to,
  );
  const byAccount = await all(
    db,
    `SELECT a.name AS account, bu.kind AS business_unit, SUM(l.debit_cents) AS inflow_cents, SUM(l.credit_cents) AS outflow_cents
       ${LINES} WHERE ${filter} AND e.entry_date BETWEEN ? AND ? GROUP BY a.id ORDER BY a.name`,
    ...p, from, to,
  );
  const inflow = rows.reduce((s, r) => s + r.inflow_cents, 0);
  const outflow = rows.reduce((s, r) => s + r.outflow_cents, 0);
  return {
    basis: 'cash',
    from,
    to,
    openingCents: opening?.b ?? 0,
    categories: rows,
    byAccount,
    totals: { inflowCents: inflow, outflowCents: outflow, netCents: inflow - outflow },
    closingCents: (opening?.b ?? 0) + inflow - outflow,
    pendingChequesInCents:
      (await first<{ s: number | null }>(db, `SELECT SUM(amount_cents) AS s FROM cheques WHERE org_id = ? AND direction = 'received' AND status IN ('pending','deposited')`, org))?.s ?? 0,
    pendingChequesOutCents:
      (await first<{ s: number | null }>(db, `SELECT SUM(amount_cents) AS s FROM cheques WHERE org_id = ? AND direction = 'issued' AND status = 'pending'`, org))?.s ?? 0,
  };
}

async function aging(db: Db, org: string, type: 'sale' | 'purchase', asOf: string, controlKey: string, sign: 1 | -1) {
  const docs = (await openDocuments(db, org, null, type)) as { counterparty_id: string; doc_date: string; due_date: string | null; outstanding_cents: number }[];
  const parties = await all<{ id: string; name: string; balance_cents: number }>(
    db,
    `SELECT p.id, p.name, ${sign} * SUM(l.debit_cents - l.credit_cents) AS balance_cents
       FROM journal_lines l JOIN accounts a ON a.id = l.account_id JOIN parties p ON p.id = l.party_id
      WHERE l.org_id = ? AND a.system_key = ? GROUP BY p.id HAVING balance_cents <> 0 ORDER BY balance_cents DESC`,
    org, controlKey,
  );
  const buckets = ['current', '1-30', '31-60', '61-90', '90+'] as const;
  const out = parties.map((p) => {
    const b = Object.fromEntries(buckets.map((k) => [k, 0])) as Record<(typeof buckets)[number], number>;
    for (const d of docs.filter((x) => x.counterparty_id === p.id)) {
      const overdue = daysBetween(d.due_date ?? d.doc_date, asOf);
      const k = overdue <= 0 ? 'current' : overdue <= 30 ? '1-30' : overdue <= 60 ? '31-60' : overdue <= 90 ? '61-90' : '90+';
      b[k] += d.outstanding_cents;
    }
    const docTotal = buckets.reduce((s, k) => s + b[k], 0);
    return { partyId: p.id, name: p.name, balanceCents: p.balance_cents, ...b, unallocatedCents: p.balance_cents - docTotal };
  });
  return { asOf, parties: out, totalCents: out.reduce((s, p) => s + p.balanceCents, 0) };
}

export const receivables = (db: Db, org: string, asOf: string) => aging(db, org, 'sale', asOf, 'accounts_receivable', 1);
export const payables = (db: Db, org: string, asOf: string) => aging(db, org, 'purchase', asOf, 'accounts_payable', -1);

export async function inventoryValuation(db: Db, org: string, asOf: string) {
  const rows = await all<{ value_cents: number }>(
    db,
    `SELECT i.name, i.item_class, i.unit, bu.name AS business_unit, SUM(m.quantity_milli) AS quantity_milli, SUM(m.total_cost_cents) AS value_cents
       FROM inventory_movements m JOIN inventory_items i ON i.id = m.item_id JOIN business_units bu ON bu.id = m.business_unit_id
      WHERE m.org_id = ? AND m.movement_date <= ? GROUP BY m.item_id, m.business_unit_id HAVING quantity_milli <> 0 ORDER BY i.item_class, i.name`,
    org, asOf,
  );
  const birds = await all<{ value_cents: number }>(
    db,
    `SELECT b.batch_no, SUM(m.quantity) AS birds, SUM(m.cost_cents) AS value_cents FROM chicken_movements m JOIN chicken_batches b ON b.id = m.batch_id
      WHERE m.org_id = ? AND m.movement_date <= ? GROUP BY m.batch_id HAVING birds <> 0 ORDER BY b.batch_no`,
    org, asOf,
  );
  return {
    asOf,
    method: 'weighted_average',
    items: rows,
    liveBirds: birds,
    totals: { inventoryCents: rows.reduce((s, r) => s + r.value_cents, 0), liveBirdsCents: birds.reduce((s, r) => s + r.value_cents, 0) },
  };
}

export const stockMovements = (db: Db, org: string, from: string, to: string, itemId?: string) =>
  all(
    db,
    `SELECT m.movement_date, i.name AS item, bu.code AS business_unit, m.movement_type, m.quantity_milli, m.total_cost_cents, m.source_type, m.notes
       FROM inventory_movements m JOIN inventory_items i ON i.id = m.item_id JOIN business_units bu ON bu.id = m.business_unit_id
      WHERE m.org_id = ? AND m.movement_date BETWEEN ? AND ? AND (? IS NULL OR m.item_id = ?) ORDER BY m.movement_date, m.created_at`,
    org, from, to, itemId ?? null, itemId ?? null,
  );

/** Batch performance: reconciliation, mortality rate, costs and live-sale margin. */
export const batchPerformance = (db: Db, org: string) =>
  all(
    db,
    `SELECT b.batch_no, b.status, b.purchase_date, b.initial_quantity, b.total_cost_cents AS bird_cost_cents,
            COALESCE(SUM(CASE WHEN m.movement_type = 'mortality' THEN -m.quantity END), 0)
              - COALESCE(SUM(CASE WHEN m.movement_type = 'reversal' AND m.source_type = 'mortality' THEN m.quantity END), 0) AS mortality,
            COALESCE(SUM(CASE WHEN m.movement_type = 'processing' THEN -m.quantity END), 0)
              - COALESCE(SUM(CASE WHEN m.movement_type = 'reversal' AND m.source_type = 'processing' THEN m.quantity END), 0) AS processed,
            COALESCE(SUM(CASE WHEN m.movement_type = 'sale' THEN -m.quantity END), 0)
              - COALESCE(SUM(CASE WHEN m.movement_type = 'reversal' AND m.source_type = 'sale' THEN m.quantity END), 0) AS sold_live,
            COALESCE(SUM(m.quantity), 0) AS remaining,
            (SELECT COALESCE(SUM(f.cost_cents), 0) FROM feed_cost_allocations f JOIN feed_consumption_records r ON r.id = f.feed_record_id
              WHERE f.batch_id = b.id AND NOT ${rev('feed', 'r.id')}) AS feed_cost_cents,
            (SELECT COALESCE(SUM(si.line_total_cents), 0) FROM sale_items si JOIN sales s ON s.id = si.sale_id
              WHERE si.batch_id = b.id AND NOT ${rev('sale', 's.id')}) AS live_sales_revenue_cents,
            CAST(julianday('now') - julianday(b.purchase_date) AS INTEGER) + b.age_days_at_purchase AS age_days
       FROM chicken_batches b LEFT JOIN chicken_movements m ON m.batch_id = b.id
      WHERE b.org_id = ? GROUP BY b.id ORDER BY b.purchase_date DESC`,
    org,
  ).then((rows) =>
    rows.map((r: any) => ({ ...r, mortality_rate_bp: r.initial_quantity ? Math.round((r.mortality * 10000) / r.initial_quantity) : 0 })),
  );

export const cageOccupancy = (db: Db, org: string) =>
  all(
    db,
    `SELECT c.code, c.name, c.status, c.capacity, COALESCE(SUM(m.quantity), 0) AS occupancy,
            c.capacity - COALESCE(SUM(m.quantity), 0) AS available,
            CAST(COALESCE(SUM(m.quantity), 0) * 10000 / c.capacity AS INTEGER) AS occupancy_bp
       FROM cages c LEFT JOIN chicken_movements m ON m.cage_id = c.id WHERE c.org_id = ? GROUP BY c.id ORDER BY c.code`,
    org,
  );

export const mortalityReport = (db: Db, org: string, from: string, to: string) =>
  all(
    db,
    `SELECT r.record_date, r.ref_no, c.name AS cage, r.total_quantity, r.costing_method, r.total_cost_cents, r.cause,
            (SELECT group_concat(b.batch_no || ':' || a.quantity) FROM mortality_allocations a JOIN chicken_batches b ON b.id = a.batch_id WHERE a.mortality_id = r.id) AS batches,
            ${rev('mortality', 'r.id')} AS reversed
       FROM mortality_records r JOIN cages c ON c.id = r.cage_id
      WHERE r.org_id = ? AND r.record_date BETWEEN ? AND ? ORDER BY r.record_date`,
    org, from, to,
  );

export const feedReport = (db: Db, org: string, from: string, to: string) =>
  all(
    db,
    `SELECT f.record_date, f.ref_no, COALESCE(c.name, 'Farm level') AS cage, i.name AS feed, f.quantity_milli, f.cost_cents, f.allocation_method,
            ${rev('feed', 'f.id')} AS reversed
       FROM feed_consumption_records f JOIN inventory_items i ON i.id = f.item_id LEFT JOIN cages c ON c.id = f.cage_id
      WHERE f.org_id = ? AND f.record_date BETWEEN ? AND ? ORDER BY f.record_date`,
    org, from, to,
  );

export const processingReport = (db: Db, org: string, from: string, to: string) =>
  all(
    db,
    `SELECT p.session_date, p.ref_no, p.total_birds, p.total_live_weight_g, p.total_dressed_weight_g, p.yield_bp,
            p.total_live_weight_g / p.total_birds AS avg_live_weight_g, p.total_dressed_weight_g / p.total_birds AS avg_dressed_weight_g,
            p.total_live_weight_g - p.total_dressed_weight_g AS weight_loss_g, p.bird_cost_cents, p.processing_cost_cents,
            ${rev('processing', 'p.id')} AS reversed
       FROM processing_sessions p WHERE p.org_id = ? AND p.session_date BETWEEN ? AND ? ORDER BY p.session_date`,
    org, from, to,
  );

export const salesReport = (db: Db, org: string, from: string, to: string) =>
  all(
    db,
    `SELECT s.sale_date, s.ref_no, p.name AS buyer, s.payment_terms, s.total_cents, s.cost_cents, s.total_cents - s.cost_cents AS gross_margin_cents,
            ${rev('sale', 's.id')} AS reversed
       FROM sales s JOIN parties p ON p.id = s.party_id WHERE s.org_id = ? AND s.sale_date BETWEEN ? AND ? ORDER BY s.sale_date`,
    org, from, to,
  );

export const purchasesReport = (db: Db, org: string, from: string, to: string) =>
  all(
    db,
    `SELECT pu.purchase_date, pu.ref_no, p.name AS vendor, pu.total_cents,
            (SELECT group_concat(line_type) FROM purchase_items WHERE purchase_id = pu.id) AS line_types, ${rev('purchase', 'pu.id')} AS reversed
       FROM purchases pu JOIN parties p ON p.id = pu.party_id WHERE pu.org_id = ? AND pu.purchase_date BETWEEN ? AND ? ORDER BY pu.purchase_date`,
    org, from, to,
  );

export const settlementsReport = (db: Db, org: string, from: string, to: string, direction?: 'in' | 'out') =>
  all(
    db,
    `SELECT s.settlement_date, s.ref_no, s.direction, COALESCE(p.name, w.name) AS counterparty, s.method, s.amount_cents,
            (SELECT COALESCE(SUM(amount_cents), 0) FROM settlement_allocations WHERE settlement_id = s.id) AS allocated_cents,
            i.name AS barter_item, s.barter_quantity_milli, s.barter_valuation, ${rev('settlement', 's.id')} AS reversed
       FROM settlements s LEFT JOIN parties p ON p.id = s.party_id LEFT JOIN workers w ON w.id = s.worker_id
       LEFT JOIN inventory_items i ON i.id = s.barter_item_id
      WHERE s.org_id = ? AND s.settlement_date BETWEEN ? AND ? AND (? IS NULL OR s.direction = ?) ORDER BY s.settlement_date`,
    org, from, to, direction ?? null, direction ?? null,
  );

export const barterReport = (db: Db, org: string, from: string, to: string) =>
  settlementsReport(db, org, from, to).then((r) => r.filter((x: any) => x.method === 'barter'));

/** Household spending by category and month (journal-based, includes barter goods and farm goods used at home). */
export const householdReport = (db: Db, org: string, from: string, to: string) =>
  all(
    db,
    `SELECT substr(e.entry_date, 1, 7) AS month, a.name AS category, SUM(l.debit_cents - l.credit_cents) AS amount_cents
       ${LINES} WHERE l.org_id = ? AND bu.kind = 'household' AND a.type = 'expense' AND e.entry_date BETWEEN ? AND ?
      GROUP BY month, a.id HAVING amount_cents <> 0 ORDER BY month, amount_cents DESC`,
    org, from, to,
  );

export const salaryReport = (db: Db, org: string, from: string, to: string) =>
  all(
    db,
    `SELECT w.name AS worker, bu.kind AS cost_centre, SUM(l.debit_cents - l.credit_cents) AS expense_cents
       ${LINES} JOIN workers w ON w.id = l.worker_id
      WHERE l.org_id = ? AND a.type = 'expense' AND e.entry_date BETWEEN ? AND ? GROUP BY w.id, bu.kind ORDER BY w.name`,
    org, from, to,
  );

export async function combinedPosition(db: Db, org: string, from: string, to: string) {
  const pl = await profitLoss(db, org, from, to);
  const cash = await all(
    db,
    `SELECT bu.kind AS business_unit, m.kind, SUM(l.debit_cents - l.credit_cents) AS balance_cents
       FROM money_accounts m JOIN business_units bu ON bu.id = m.business_unit_id JOIN journal_lines l ON l.account_id = m.ledger_account_id
      WHERE m.org_id = ? GROUP BY bu.kind, m.kind`,
    org,
  );
  return {
    from,
    to,
    farmOperatingProfitCents: pl.farm.operatingProfitCents,
    shopNetCents: pl.shop.netCents,
    householdExpensesCents: pl.household.totalHouseholdExpenseCents,
    ownerLevelNetCents: pl.combined.ownerLevelNetCents,
    cashPosition: cash,
    totalCashCents: cash.reduce((s: number, r: any) => s + r.balance_cents, 0),
  };
}

export async function dashboard(db: Db, org: string, from: string, to: string) {
  const farm = await first<any>(
    db,
    `SELECT (SELECT COUNT(*) FROM cages WHERE org_id = ?1 AND status = 'active') AS active_cages,
            (SELECT COALESCE(SUM(capacity), 0) FROM cages WHERE org_id = ?1 AND status <> 'inactive') AS total_capacity,
            (SELECT COALESCE(SUM(quantity), 0) FROM chicken_movements WHERE org_id = ?1 AND cage_id IS NOT NULL) AS housed_birds,
            (SELECT COALESCE(SUM(quantity), 0) FROM chicken_movements WHERE org_id = ?1) AS live_birds,
            (SELECT COUNT(*) FROM chicken_batches WHERE org_id = ?1 AND status = 'active') AS active_batches,
            (SELECT COALESCE(SUM(-quantity), 0) FROM chicken_movements WHERE org_id = ?1 AND source_type = 'mortality' AND movement_date BETWEEN ?2 AND ?3) AS mortality,
            (SELECT COALESCE(SUM(quantity_milli), 0) FROM feed_consumption_records f WHERE org_id = ?1 AND record_date BETWEEN ?2 AND ?3 AND NOT ${rev('feed', 'f.id')}) AS feed_consumed_milli,
            (SELECT COALESCE(SUM(total_birds), 0) FROM processing_sessions p WHERE org_id = ?1 AND session_date BETWEEN ?2 AND ?3 AND NOT ${rev('processing', 'p.id')}) AS birds_processed,
            (SELECT COALESCE(SUM(m.quantity_milli), 0) FROM inventory_movements m JOIN inventory_items i ON i.id = m.item_id
              WHERE m.org_id = ?1 AND i.item_class = 'dressed_chicken') AS dressed_stock_g`,
    org, from, to,
  );
  const sumAcc = async (keys: string[], sign: 1 | -1, period = true) =>
    sign *
    ((await first<{ s: number | null }>(
      db,
      `SELECT SUM(l.debit_cents - l.credit_cents) AS s ${LINES}
        WHERE l.org_id = ? AND a.system_key IN (${keys.map(() => '?').join(',')}) ${period ? 'AND e.entry_date BETWEEN ? AND ?' : ''}`,
      org, ...keys, ...(period ? [from, to] : []),
    ))?.s ?? 0);
  const pl = await profitLoss(db, org, from, to);
  const money = await all<{ kind: string; b: number }>(
    db,
    `SELECT m.kind, SUM(l.debit_cents - l.credit_cents) AS b FROM money_accounts m JOIN journal_lines l ON l.account_id = m.ledger_account_id
      WHERE m.org_id = ? GROUP BY m.kind`,
    org,
  );
  const docSum = async (sql: string) => (await first<{ s: number | null }>(db, sql, org, from, to))?.s ?? 0;
  // hero chart: daily sales for the 12 days ending `to`, plus the same-length previous period for the delta
  const days = Array.from({ length: 12 }, (_, i) => addDays(to, i - 11));
  const daily = await all<{ d: string; s: number }>(
    db,
    `SELECT sale_date AS d, SUM(total_cents) AS s FROM sales x WHERE org_id = ? AND sale_date BETWEEN ? AND ? AND NOT ${rev('sale', 'x.id')} GROUP BY sale_date`,
    org, days[0]!, to,
  );
  const span = daysBetween(from, to) + 1;
  const prev = await first<{ s: number | null; n: number }>(
    db,
    `SELECT SUM(total_cents) AS s, COUNT(*) AS n FROM sales x WHERE org_id = ? AND sale_date BETWEEN ? AND ? AND NOT ${rev('sale', 'x.id')}`,
    org, addDays(from, -span), addDays(from, -1),
  );
  const cur = await first<{ s: number | null; n: number }>(
    db,
    `SELECT SUM(total_cents) AS s, COUNT(*) AS n FROM sales x WHERE org_id = ? AND sale_date BETWEEN ? AND ? AND NOT ${rev('sale', 'x.id')}`,
    org, from, to,
  );
  const salesNow = cur?.s ?? 0;
  const salesPrev = prev?.s ?? 0;
  return {
    period: { from, to },
    sales: {
      totalCents: salesNow,
      count: cur?.n ?? 0,
      averageCents: cur?.n ? Math.round(salesNow / cur.n) : 0,
      previousCents: salesPrev,
      changeBp: salesPrev ? Math.round(((salesNow - salesPrev) * 10000) / salesPrev) : null,
      series: days.map((d) => ({ date: d, cents: daily.find((x) => x.d === d)?.s ?? 0 })),
    },
    farm: {
      activeCages: farm.active_cages,
      totalCapacity: farm.total_capacity,
      currentChickens: farm.live_birds,
      housedChickens: farm.housed_birds,
      availableCapacity: farm.total_capacity - farm.housed_birds,
      occupancyBp: farm.total_capacity ? Math.round((farm.housed_birds * 10000) / farm.total_capacity) : 0,
      activeBatches: farm.active_batches,
      mortality: farm.mortality,
      feedConsumedMilli: farm.feed_consumed_milli,
      chickensProcessed: farm.birds_processed,
      dressedStockG: farm.dressed_stock_g,
    },
    finance: {
      totalSalesCents: await docSum(`SELECT SUM(total_cents) AS s FROM sales s WHERE org_id = ? AND sale_date BETWEEN ? AND ? AND NOT ${rev('sale', 's.id')}`),
      totalPurchasesCents: await docSum(`SELECT SUM(total_cents) AS s FROM purchases p WHERE org_id = ? AND purchase_date BETWEEN ? AND ? AND NOT ${rev('purchase', 'p.id')}`),
      moneyCollectedCents: await docSum(`SELECT SUM(amount_cents) AS s FROM settlements s WHERE org_id = ? AND direction = 'in' AND method IN ('cash','bank') AND settlement_date BETWEEN ? AND ? AND NOT ${rev('settlement', 's.id')}`),
      moneyPaidCents: await docSum(`SELECT SUM(amount_cents) AS s FROM settlements s WHERE org_id = ? AND direction = 'out' AND method IN ('cash','bank') AND settlement_date BETWEEN ? AND ? AND NOT ${rev('settlement', 's.id')}`),
      outstandingReceivablesCents: await sumAcc(['accounts_receivable'], 1, false),
      outstandingPayablesCents: await sumAcc(['accounts_payable'], -1, false),
      farmExpensesCents: pl.farm.totalExpenseCents,
      householdExpensesCents: pl.household.totalHouseholdExpenseCents,
      estimatedFarmProfitCents: pl.farm.operatingProfitCents,
      cashCents: money.find((m) => m.kind === 'cash')?.b ?? 0,
      bankCents: money.find((m) => m.kind === 'bank')?.b ?? 0,
      chequesInHandCents: await sumAcc(['cheques_in_hand'], 1, false),
    },
  };
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]!);
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

export async function commissionsReport(db: Db, org: string, from: string, to: string) {
  const byAgent = await all<{
    agent_id: string;
    agent_name: string;
    tx_count: number;
    earned_cents: number;
    paid_in_range_cents: number;
    total_outstanding_cents: number;
  }>(
    db,
    `SELECT a.id AS agent_id, a.name AS agent_name,
            COALESCE((SELECT COUNT(*) FROM transaction_commissions tc
              WHERE tc.agent_id = a.id AND tc.transaction_date BETWEEN ?2 AND ?3 AND NOT ${rev('commission', 'tc.id')}), 0) AS tx_count,
            COALESCE((SELECT SUM(tc.commission_cents) FROM transaction_commissions tc
              WHERE tc.agent_id = a.id AND tc.transaction_date BETWEEN ?2 AND ?3 AND NOT ${rev('commission', 'tc.id')}), 0) AS earned_cents,
            COALESCE((SELECT SUM(cp.amount_cents) FROM commission_payments cp
              WHERE cp.agent_id = a.id AND cp.payment_date BETWEEN ?2 AND ?3 AND NOT ${rev('commission_payment', 'cp.id')}), 0) AS paid_in_range_cents,
            COALESCE((SELECT SUM(tc.commission_cents) FROM transaction_commissions tc
              WHERE tc.agent_id = a.id AND NOT ${rev('commission', 'tc.id')}), 0)
            - COALESCE((SELECT SUM(cp.amount_cents) FROM commission_payments cp
              WHERE cp.agent_id = a.id AND NOT ${rev('commission_payment', 'cp.id')}), 0) AS total_outstanding_cents
       FROM commission_agents a
      WHERE a.org_id = ?1
      ORDER BY earned_cents DESC, a.name`,
    org,
    from,
    to,
  );

  const byCategory = await all<{ product_category: string; tx_count: number; commission_cents: number; seller_expense_cents: number }>(
    db,
    `SELECT tc.product_category, COUNT(*) AS tx_count, SUM(tc.commission_cents) AS commission_cents,
            SUM(CASE WHEN tc.source_type = 'sale' THEN tc.seller_share_cents WHEN tc.source_type = 'purchase' THEN tc.buyer_share_cents ELSE tc.commission_cents END) AS seller_expense_cents
       FROM transaction_commissions tc
      WHERE tc.org_id = ? AND tc.transaction_date BETWEEN ? AND ? AND NOT ${rev('commission', 'tc.id')}
      GROUP BY tc.product_category
      ORDER BY commission_cents DESC`,
    org,
    from,
    to,
  );

  const byParty = await all<{ party_id: string | null; party_name: string; source_type: string; commission_cents: number; seller_share_cents: number; buyer_share_cents: number }>(
    db,
    `SELECT tc.party_id, COALESCE(p.name, 'Unassigned') AS party_name, tc.source_type,
            SUM(tc.commission_cents) AS commission_cents,
            SUM(tc.seller_share_cents) AS seller_share_cents,
            SUM(tc.buyer_share_cents) AS buyer_share_cents
       FROM transaction_commissions tc LEFT JOIN parties p ON p.id = tc.party_id
      WHERE tc.org_id = ? AND tc.transaction_date BETWEEN ? AND ? AND NOT ${rev('commission', 'tc.id')}
      GROUP BY tc.party_id, tc.source_type
      ORDER BY commission_cents DESC`,
    org,
    from,
    to,
  );

  const salesRow = await first<{ gross_sales_cents: number | null }>(
    db,
    `SELECT SUM(total_cents) AS gross_sales_cents FROM sales s
      WHERE org_id = ? AND sale_date BETWEEN ? AND ? AND NOT ${rev('sale', 's.id')}`,
    org,
    from,
    to,
  );
  const saleComRow = await first<{ total_sale_com_cents: number | null; seller_paid_sale_com_cents: number | null }>(
    db,
    `SELECT SUM(tc.commission_cents) AS total_sale_com_cents, SUM(tc.seller_share_cents) AS seller_paid_sale_com_cents
       FROM transaction_commissions tc
      WHERE tc.org_id = ? AND tc.source_type = 'sale' AND tc.transaction_date BETWEEN ? AND ? AND NOT ${rev('commission', 'tc.id')}`,
    org,
    from,
    to,
  );

  const grossSalesCents = salesRow?.gross_sales_cents ?? 0;
  const totalSaleCommissionCents = saleComRow?.total_sale_com_cents ?? 0;
  const sellerPaidCommissionCents = saleComRow?.seller_paid_sale_com_cents ?? 0;
  const netRevenueCents = grossSalesCents - sellerPaidCommissionCents;
  const commissionPctOfSalesBp = grossSalesCents > 0 ? Math.round((totalSaleCommissionCents * 10000) / grossSalesCents) : 0;

  return {
    period: { from, to },
    totalEarnedCents: byAgent.reduce((s, r) => s + r.earned_cents, 0),
    totalPaidCents: byAgent.reduce((s, r) => s + r.paid_in_range_cents, 0),
    totalOutstandingCents: byAgent.reduce((s, r) => s + r.total_outstanding_cents, 0),
    grossSalesCents,
    sellerPaidCommissionCents,
    netRevenueCents,
    commissionPctOfSalesBp,
    rows: byAgent,
    byCategory,
    byParty,
  };
}
