import { lineTotalPerUnit, mulDivRound, type CommandInput } from '@farm/shared';
import type { CommandContext } from '../engine/context';
import { inventoryAccountKey } from '../engine/chart';
import { invalid, rule } from '../lib/errors';
import { getItem } from './common';

export async function itemCreate(ctx: CommandContext, i: CommandInput<'inventory.item.create'>) {
  let categoryId: string | null = null;
  if (i.categoryName) {
    const cat = await ctx.first<{ id: string }>('SELECT id FROM inventory_categories WHERE org_id = ? AND name = ?', ctx.orgId, i.categoryName);
    categoryId = cat?.id ?? ctx.newId();
    if (!cat) ctx.insert('inventory_categories', { id: categoryId, org_id: ctx.orgId, name: i.categoryName });
  }
  if (i.itemClass === 'dressed_chicken' && i.unit !== 'kg') throw invalid('Dressed chicken must be measured in kg');
  ctx.insert('inventory_items', {
    id: i.id, org_id: ctx.orgId, category_id: categoryId, name: i.name, sku: i.sku ?? null, item_class: i.itemClass, unit: i.unit,
    default_selling_price_cents: i.defaultSellingPriceCents ?? null, reorder_level_milli: i.reorderLevelMilli ?? null,
    created_at: ctx.now, updated_at: ctx.now,
  });
  ctx.audit('inventory.item.create', 'inventory_item', i.id, i);
  return { itemId: i.id };
}

/** Only descriptive fields; historical prices on documents are never affected. */
export async function itemUpdate(ctx: CommandContext, i: CommandInput<'inventory.item.update'>) {
  await ctx.mustGet('Inventory item', 'SELECT id FROM inventory_items WHERE id = ? AND org_id = ?', i.id, ctx.orgId);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (i.name !== undefined) (sets.push('name = ?'), vals.push(i.name));
  if (i.defaultSellingPriceCents !== undefined) (sets.push('default_selling_price_cents = ?'), vals.push(i.defaultSellingPriceCents));
  if (i.reorderLevelMilli !== undefined) (sets.push('reorder_level_milli = ?'), vals.push(i.reorderLevelMilli));
  if (i.status !== undefined) (sets.push('status = ?'), vals.push(i.status));
  if (sets.length) ctx.add(`UPDATE inventory_items SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...vals, ctx.now, i.id);
  ctx.audit('inventory.item.update', 'inventory_item', i.id, i);
  return { itemId: i.id };
}

/** Farm use (Dr farm supplies/feed expense) or household use (Dr household consumption, household cost centre). */
export async function stockConsume(ctx: CommandContext, c: CommandInput<'stock.consume'>) {
  const item = await getItem(ctx, c.itemId);
  const fromBu = c.fromBusinessUnitId ?? (await ctx.defaultBu('farm'));
  if (c.kind === 'home_consumption') ctx.require('expenses.household');
  const cost = await ctx.issueCost(item.id, fromBu, c.quantityMilli, item.name);
  const refNo = await ctx.ref('STK');
  ctx.inventoryMovement({ itemId: item.id, buId: fromBu, date: c.date, type: c.kind, qty: -c.quantityMilli, cost: -cost, sourceType: 'stock_operation', sourceId: c.id, notes: c.notes });
  const homeBu = await ctx.defaultBu('household');
  const debit =
    c.kind === 'home_consumption'
      ? { account: 'household_consumption', bu: homeBu }
      : { account: item.item_class === 'feed' ? 'feed_expense' : 'supplies_consumed', bu: fromBu };
  const je = await ctx.journal({
    date: c.date,
    memo: `${c.kind === 'home_consumption' ? 'Household use' : 'Farm use'} ${refNo}: ${item.name}`,
    sourceType: 'stock_operation',
    sourceId: c.id,
    lines: [
      { ...debit, debit: cost },
      { account: inventoryAccountKey(item.item_class), bu: fromBu, credit: cost },
    ],
  });
  ctx.insert('stock_operations', {
    id: c.id, org_id: ctx.orgId, ref_no: refNo, operation_type: c.kind, operation_date: c.date, item_id: item.id,
    from_business_unit_id: fromBu, to_business_unit_id: c.kind === 'home_consumption' ? homeBu : null,
    quantity_milli: c.quantityMilli, total_cost_cents: cost, reason: c.notes ?? null, journal_entry_id: je, created_by: ctx.userId, created_at: ctx.now,
  });
  ctx.audit('stock.consume', 'stock_operation', c.id, { refNo, costCents: cost });
  return { operationId: c.id, refNo, costCents: cost };
}

/**
 * Internal transfer between business units (e.g. farm -> shop or farm -> household stock).
 * At cost, no revenue: consolidated revenue is recognised only when sold to an external customer.
 */
export async function stockTransfer(ctx: CommandContext, t: CommandInput<'stock.transfer'>) {
  if (t.fromBusinessUnitId === t.toBusinessUnitId) throw invalid('Choose two different business units');
  const item = await getItem(ctx, t.itemId);
  await ctx.bu(t.fromBusinessUnitId);
  await ctx.bu(t.toBusinessUnitId);
  const cost = await ctx.issueCost(item.id, t.fromBusinessUnitId, t.quantityMilli, item.name);
  const refNo = await ctx.ref('STK');
  const base = { itemId: item.id, date: t.date, sourceType: 'stock_operation', sourceId: t.id, notes: t.notes };
  ctx.inventoryMovement({ ...base, buId: t.fromBusinessUnitId, type: 'transfer_out', qty: -t.quantityMilli, cost: -cost });
  ctx.inventoryMovement({ ...base, buId: t.toBusinessUnitId, type: 'transfer_in', qty: t.quantityMilli, cost });
  const acc = inventoryAccountKey(item.item_class);
  const je = await ctx.journal({
    date: t.date,
    memo: `Internal transfer ${refNo}: ${item.name}`,
    sourceType: 'stock_operation',
    sourceId: t.id,
    lines: [
      { account: acc, bu: t.toBusinessUnitId, debit: cost },
      { account: acc, bu: t.fromBusinessUnitId, credit: cost },
    ],
  });
  ctx.insert('stock_operations', {
    id: t.id, org_id: ctx.orgId, ref_no: refNo, operation_type: 'transfer', operation_date: t.date, item_id: item.id,
    from_business_unit_id: t.fromBusinessUnitId, to_business_unit_id: t.toBusinessUnitId, quantity_milli: t.quantityMilli,
    total_cost_cents: cost, reason: t.notes ?? null, journal_entry_id: je, created_by: ctx.userId, created_at: ctx.now,
  });
  ctx.audit('stock.transfer', 'stock_operation', t.id, { refNo, costCents: cost });
  return { operationId: t.id, refNo, costCents: cost };
}

/** Opening stock or authorised count adjustment; always with a reason and a journal entry. */
export async function stockAdjust(ctx: CommandContext, a: CommandInput<'stock.adjust'>) {
  const item = await getItem(ctx, a.itemId);
  const bu = a.businessUnitId ?? (await ctx.defaultBu('farm'));
  await ctx.bu(bu);
  const acc = inventoryAccountKey(item.item_class);
  let cost: number;
  let lines;
  if (a.quantityMilli > 0) {
    if (a.unitCostCents === undefined) {
      if (a.kind === 'opening') throw invalid('Opening stock needs a unit cost');
      const bal = await ctx.inventoryBalance(item.id, bu);
      if (bal.qty <= 0) throw invalid('Unit cost required (no existing stock to take an average from)');
      cost = mulDivRound(bal.cost, a.quantityMilli, bal.qty);
    } else cost = lineTotalPerUnit(a.quantityMilli, a.unitCostCents);
    lines = [
      { account: acc, bu, debit: cost },
      { account: a.kind === 'opening' ? 'opening_balance_equity' : 'inventory_gain', bu, credit: cost },
    ];
  } else {
    if (a.kind === 'opening') throw rule('INVALID_OPENING', 'Opening stock must be positive');
    cost = -(await ctx.issueCost(item.id, bu, -a.quantityMilli, item.name));
    lines = [
      { account: 'inventory_loss', bu, debit: -cost },
      { account: acc, bu, credit: -cost },
    ];
  }
  const refNo = await ctx.ref('STK');
  ctx.inventoryMovement({ itemId: item.id, buId: bu, date: a.date, type: a.kind, qty: a.quantityMilli, cost, sourceType: 'stock_operation', sourceId: a.id, notes: a.reason });
  const je = await ctx.journal({ date: a.date, memo: `Stock ${a.kind} ${refNo}: ${item.name} – ${a.reason}`, sourceType: 'stock_operation', sourceId: a.id, lines });
  ctx.insert('stock_operations', {
    id: a.id, org_id: ctx.orgId, ref_no: refNo, operation_type: a.kind, operation_date: a.date, item_id: item.id,
    to_business_unit_id: bu, quantity_milli: a.quantityMilli, total_cost_cents: cost, reason: a.reason, journal_entry_id: je,
    created_by: ctx.userId, created_at: ctx.now,
  });
  ctx.audit('stock.adjust', 'stock_operation', a.id, { refNo, quantityMilli: a.quantityMilli, costCents: cost, reason: a.reason });
  return { operationId: a.id, refNo, costCents: cost };
}
