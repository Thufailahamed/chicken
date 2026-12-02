import { allocateProportional, mulDivRound, yieldBp, type CommandInput } from '@farm/shared';
import type { CommandContext } from '../engine/context';
import type { Db } from '../db';
import { all } from '../db';
import { invalid, rule } from '../lib/errors';
import { getBatch, getCage, getItem, getMoneyAccount } from './common';
import { createExpense } from './expenses';

// ============================================================================ cages
export async function cageCreate(ctx: CommandContext, c: CommandInput<'cage.create'>) {
  const bu = c.businessUnitId ? (await ctx.bu(c.businessUnitId)).id : await ctx.defaultBu('farm');
  const mixedDefault = await ctx.setting<boolean>('cages.allow_mixed_batches_default', true);
  ctx.insert('cages', {
    id: c.id,
    org_id: ctx.orgId,
    business_unit_id: bu,
    code: c.code,
    name: c.name,
    capacity: c.capacity,
    location: c.location ?? null,
    allow_mixed_batches: (c.allowMixedBatches ?? mixedDefault) ? 1 : 0,
    notes: c.notes ?? null,
    created_at: ctx.now,
    updated_at: ctx.now,
  });
  ctx.audit('cage.create', 'cage', c.id, c);
  return { cageId: c.id };
}

export async function cageUpdate(ctx: CommandContext, c: CommandInput<'cage.update'>) {
  const before = await getCage(ctx, c.id);
  const sets: string[] = [];
  const vals: unknown[] = [];
  const set = (col: string, v: unknown) => {
    sets.push(`${col} = ?`);
    vals.push(v);
  };
  if (c.name !== undefined) set('name', c.name);
  if (c.capacity !== undefined) {
    const occ = await ctx.cageOccupancy(c.id);
    if (c.capacity < occ) throw rule('CAPACITY_BELOW_OCCUPANCY', `Cage holds ${occ} birds`);
    set('capacity', c.capacity);
  }
  if (c.location !== undefined) set('location', c.location);
  if (c.status !== undefined) {
    if (c.status === 'inactive' && (await ctx.cageOccupancy(c.id)) > 0) throw rule('CAGE_NOT_EMPTY', 'Move the birds out before deactivating the cage');
    set('status', c.status);
  }
  if (c.allowMixedBatches !== undefined) set('allow_mixed_batches', c.allowMixedBatches ? 1 : 0);
  if (c.notes !== undefined) set('notes', c.notes);
  if (!sets.length) return { cageId: c.id };
  set('updated_at', ctx.now);
  ctx.add(`UPDATE cages SET ${sets.join(', ')} WHERE id = ?`, ...vals, c.id);
  ctx.audit('cage.update', 'cage', c.id, { before, after: c });
  return { cageId: c.id };
}

export async function cageMaintenance(ctx: CommandContext, m: CommandInput<'cage.maintenance'>) {
  await getCage(ctx, m.cageId);
  let expenseId: string | null = null;
  if (m.cost) {
    const farmBu = await ctx.defaultBu('farm');
    const r = await createExpense(ctx, {
      id: m.cost.expenseId,
      date: m.date,
      categoryId: m.cost.categoryId,
      amountCents: m.cost.amountCents,
      moneyAccountId: m.cost.moneyAccountId,
      description: `Cage ${m.kind}`,
      allocations: [{ businessUnitId: farmBu, amountCents: m.cost.amountCents }],
    });
    expenseId = r.expenseId;
  }
  ctx.insert('cage_maintenance_records', {
    id: m.id,
    org_id: ctx.orgId,
    cage_id: m.cageId,
    kind: m.kind,
    record_date: m.date,
    expense_id: expenseId,
    notes: m.notes ?? null,
    created_by: ctx.userId,
    created_at: ctx.now,
  });
  ctx.audit('cage.maintenance', 'cage', m.cageId, { kind: m.kind, expenseId });
  return { maintenanceId: m.id, expenseId };
}

// ============================================================================ allocation & transfer
async function checkCageAccepts(ctx: CommandContext, cageId: string, batchId: string, qty: number, override: boolean) {
  const cage = await getCage(ctx, cageId);
  if (cage.status === 'inactive') throw rule('CAGE_INACTIVE', `${cage.name} is inactive`);
  if (cage.status === 'maintenance') {
    if (!override) throw rule('CAGE_UNDER_MAINTENANCE', `${cage.name} is under maintenance`);
    ctx.require('cages.manage');
  }
  const occ = await ctx.cageOccupancy(cageId);
  if (occ + qty > cage.capacity)
    throw rule('CAGE_CAPACITY_EXCEEDED', `${cage.name} can take ${cage.capacity - occ} more birds`, { available: cage.capacity - occ });
  if (!cage.allow_mixed_batches) {
    const other = await ctx.first(
      'SELECT batch_id FROM chicken_movements WHERE cage_id = ? AND batch_id <> ? GROUP BY batch_id HAVING SUM(quantity) > 0 LIMIT 1',
      cageId,
      batchId,
    );
    if (other) throw rule('CAGE_MIXING_NOT_ALLOWED', `${cage.name} does not allow mixed batches`);
  }
  return cage;
}

export async function batchAllocate(ctx: CommandContext, a: CommandInput<'batch.allocate'>) {
  const batch = await getBatch(ctx, a.batchId);
  const unhoused = await ctx.birdsAt(batch.id, null);
  if (a.quantity > unhoused) throw rule('NEGATIVE_BIRD_STOCK', `Only ${unhoused} birds of ${batch.batch_no} are waiting for a cage`, { available: unhoused });
  await checkCageAccepts(ctx, a.cageId, batch.id, a.quantity, a.maintenanceOverride);
  const refNo = await ctx.ref('BOP');
  ctx.insert('bird_operations', {
    id: a.id, org_id: ctx.orgId, ref_no: refNo, operation_type: 'allocation', operation_date: a.date,
    batch_id: batch.id, to_cage_id: a.cageId, quantity: a.quantity, notes: a.notes ?? null, created_by: ctx.userId, created_at: ctx.now,
  });
  const base = { batchId: batch.id, date: a.date, type: 'allocation', groupId: a.id, sourceType: 'bird_operation', sourceId: a.id };
  ctx.birdMovement({ ...base, cageId: null, qty: -a.quantity });
  ctx.birdMovement({ ...base, cageId: a.cageId, qty: a.quantity, maintenanceOverride: a.maintenanceOverride });
  ctx.audit('batch.allocate', 'chicken_batch', batch.id, { cageId: a.cageId, quantity: a.quantity });
  return { operationId: a.id, refNo };
}

/** Cage-to-cage transfer: source and destination change together; farm total is unchanged. */
export async function birdsTransfer(ctx: CommandContext, t: CommandInput<'birds.transfer'>) {
  if (t.fromCageId === t.toCageId) throw invalid('Source and destination cage are the same');
  const batch = await getBatch(ctx, t.batchId);
  const inSource = await ctx.birdsAt(batch.id, t.fromCageId);
  if (t.quantity > inSource) throw rule('NEGATIVE_BIRD_STOCK', `Source cage has only ${inSource} birds of ${batch.batch_no}`, { available: inSource });
  await checkCageAccepts(ctx, t.toCageId, batch.id, t.quantity, t.maintenanceOverride);
  const refNo = await ctx.ref('BOP');
  ctx.insert('bird_operations', {
    id: t.id, org_id: ctx.orgId, ref_no: refNo, operation_type: 'transfer', operation_date: t.date, batch_id: batch.id,
    from_cage_id: t.fromCageId, to_cage_id: t.toCageId, quantity: t.quantity, reason: t.reason ?? null, notes: t.notes ?? null,
    created_by: ctx.userId, created_at: ctx.now,
  });
  const base = { batchId: batch.id, date: t.date, type: 'transfer', groupId: t.id, sourceType: 'bird_operation', sourceId: t.id, reason: t.reason };
  ctx.birdMovement({ ...base, cageId: t.fromCageId, qty: -t.quantity });
  ctx.birdMovement({ ...base, cageId: t.toCageId, qty: t.quantity, maintenanceOverride: t.maintenanceOverride });
  ctx.audit('birds.transfer', 'chicken_batch', batch.id, t);
  return { operationId: t.id, refNo };
}

export async function batchUpdate(ctx: CommandContext, u: CommandInput<'batch.update'>) {
  await getBatch(ctx, u.batchId, false);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (u.breed !== undefined) (sets.push('breed = ?'), vals.push(u.breed));
  if (u.expectedGrowthDays !== undefined) (sets.push('expected_growth_days = ?'), vals.push(u.expectedGrowthDays));
  if (u.notes !== undefined) (sets.push('notes = ?'), vals.push(u.notes));
  if (sets.length) ctx.add(`UPDATE chicken_batches SET ${sets.join(', ')} WHERE id = ?`, ...vals, u.batchId);
  ctx.audit('batch.update', 'chicken_batch', u.batchId, u);
  return { batchId: u.batchId };
}

/** A batch can be completed only when every bird is accounted for (sold, processed or dead). */
export async function batchComplete(ctx: CommandContext, c: CommandInput<'batch.complete'>) {
  const batch = await getBatch(ctx, c.batchId);
  const bal = await ctx.batchBalance(batch.id);
  if (bal.qty !== 0) throw rule('BATCH_HAS_STOCK', `Batch ${batch.batch_no} still has ${bal.qty} live birds`, { remaining: bal.qty });
  ctx.add(`UPDATE chicken_batches SET status = 'completed', completed_at = ? WHERE id = ?`, ctx.now, batch.id);
  ctx.audit('batch.complete', 'chicken_batch', batch.id);
  return { batchId: batch.id, status: 'completed' };
}

// ============================================================================ mortality
export interface CageBatchStock {
  batch_id: string;
  batch_no: string;
  purchase_date: string;
  quantity: number;
}

export async function cageBatches(db: Db, cageId: string): Promise<CageBatchStock[]> {
  return all<CageBatchStock>(
    db,
    `SELECT m.batch_id, b.batch_no, b.purchase_date, SUM(m.quantity) AS quantity
       FROM chicken_movements m JOIN chicken_batches b ON b.id = m.batch_id
      WHERE m.cage_id = ? GROUP BY m.batch_id HAVING SUM(m.quantity) > 0
      ORDER BY b.purchase_date, b.batch_no`,
    cageId,
  );
}

/**
 * Suggest which batches unknown-batch deaths belong to. The owner confirms or edits the result.
 *  fifo             : oldest batch in the cage first
 *  weighted_average : proportional to each batch's birds in the cage
 *  manual           : nothing pre-filled (list only)
 */
export function suggestMortalityAllocation(stock: CageBatchStock[], quantity: number, method: 'fifo' | 'weighted_average' | 'manual') {
  const total = stock.reduce((a, s) => a + s.quantity, 0);
  if (quantity > total) return { ok: false as const, available: total, allocations: [] };
  if (method === 'manual') return { ok: true as const, available: total, allocations: stock.map((s) => ({ batchId: s.batch_id, batchNo: s.batch_no, inCage: s.quantity, quantity: 0 })) };
  let parts: number[];
  if (method === 'fifo') {
    let left = quantity;
    parts = stock.map((s) => {
      const take = Math.min(left, s.quantity);
      left -= take;
      return take;
    });
  } else {
    parts = allocateProportional(quantity, stock.map((s) => s.quantity));
    // proportional rounding can exceed a tiny batch; push overflow to the next batch with room
    for (let i = 0; i < parts.length; i++) {
      const over = parts[i]! - stock[i]!.quantity;
      if (over > 0) {
        parts[i] = stock[i]!.quantity;
        const j = parts.findIndex((p, k) => p < stock[k]!.quantity);
        if (j >= 0) parts[j]! += over;
      }
    }
  }
  return {
    ok: true as const,
    available: total,
    allocations: stock.map((s, i) => ({ batchId: s.batch_id, batchNo: s.batch_no, inCage: s.quantity, quantity: parts[i]! })),
  };
}

export async function mortalityRecord(ctx: CommandContext, m: CommandInput<'mortality.record'>) {
  const cage = await getCage(ctx, m.cageId);
  let method: 'known_batch' | 'fifo' | 'weighted_average' | 'manual';
  let allocations: { batchId: string; quantity: number }[];

  if (m.batchId) {
    method = 'known_batch';
    allocations = [{ batchId: m.batchId, quantity: m.quantity }];
  } else if (m.allocations?.length) {
    method = m.costingMethod ?? 'manual';
    allocations = m.allocations.filter((a) => a.quantity > 0);
  } else {
    // no confirmed allocation: apply the configured method; the method is stored on the record
    method = m.costingMethod ?? (await ctx.setting('mortality.default_costing', 'fifo'));
    if (method === 'manual') throw invalid('Manual costing requires allocations');
    const s = suggestMortalityAllocation(await cageBatches(ctx.db, cage.id), m.quantity, method);
    if (!s.ok) throw rule('NEGATIVE_BIRD_STOCK', `${cage.name} has only ${s.available} birds`, { available: s.available });
    allocations = s.allocations.filter((a) => a.quantity > 0).map((a) => ({ batchId: a.batchId, quantity: a.quantity }));
  }
  const sum = allocations.reduce((a, x) => a + x.quantity, 0);
  if (sum !== m.quantity) throw invalid(`Allocated ${sum} birds but mortality quantity is ${m.quantity}`);

  const refNo = await ctx.ref('MOR');
  const farmBu = cage.business_unit_id;
  let totalCost = 0;
  const allocRows: Record<string, unknown>[] = [];
  for (const a of allocations) {
    const batch = await getBatch(ctx, a.batchId);
    const inCage = await ctx.birdsAt(batch.id, cage.id);
    if (a.quantity > inCage)
      throw rule('NEGATIVE_BIRD_STOCK', `${cage.name} has only ${inCage} birds of batch ${batch.batch_no}`, { batchId: batch.id, available: inCage });
    const cost = await ctx.birdIssueCost(batch.id, a.quantity);
    totalCost += cost;
    ctx.birdMovement({
      batchId: batch.id, cageId: cage.id, date: m.date, type: 'mortality', qty: -a.quantity, cost: -cost,
      groupId: m.id, sourceType: 'mortality', sourceId: m.id, reason: m.cause,
    });
    allocRows.push({ id: ctx.newId(), mortality_id: m.id, batch_id: batch.id, quantity: a.quantity, unit_cost_cents: mulDivRound(cost, 1, a.quantity), cost_cents: cost });
  }

  const je = await ctx.journal({
    date: m.date,
    memo: `Mortality ${refNo} (${m.quantity} birds, ${cage.name})`,
    sourceType: 'mortality',
    sourceId: m.id,
    lines: [
      { account: 'mortality_loss', bu: farmBu, debit: totalCost },
      { account: 'live_birds', bu: farmBu, credit: totalCost },
    ],
  });
  ctx.insert('mortality_records', {
    id: m.id, org_id: ctx.orgId, ref_no: refNo, record_date: m.date, cage_id: cage.id, batch_known: m.batchId ? 1 : 0,
    costing_method: method, total_quantity: m.quantity, total_cost_cents: totalCost, cause: m.cause ?? null, notes: m.notes ?? null,
    journal_entry_id: je, created_by: ctx.userId, created_at: ctx.now,
  });
  for (const r of allocRows) ctx.insert('mortality_allocations', r);
  ctx.audit('mortality.record', 'mortality', m.id, { refNo, method, allocations });
  return { mortalityId: m.id, refNo, costingMethod: method, lossCents: totalCost, allocations };
}

// ============================================================================ feed
/**
 * Feed consumption: deducts feed stock (weighted-average cost) and expenses it to the farm.
 * Batch allocation (for batch profitability reports) by single batch, proportional to birds
 * in the cage, or manual quantities.
 */
export async function feedRecord(ctx: CommandContext, f: CommandInput<'feed.record'>) {
  const item = await getItem(ctx, f.itemId);
  if (item.item_class !== 'feed') throw invalid(`${item.name} is not a feed item`);
  const cage = f.cageId ? await getCage(ctx, f.cageId) : null;
  const farmBu = cage?.business_unit_id ?? (await ctx.defaultBu('farm'));
  const cost = await ctx.issueCost(item.id, farmBu, f.quantityMilli, item.name);

  let allocs: { batchId: string; qty: number }[] = [];
  const method = f.allocation.method;
  if (method === 'single_batch') {
    if (!f.allocation.batchId) throw invalid('batchId required');
    await getBatch(ctx, f.allocation.batchId);
    allocs = [{ batchId: f.allocation.batchId, qty: f.quantityMilli }];
  } else if (method === 'proportional') {
    if (!cage) throw invalid('Proportional allocation needs a cage');
    const stock = await cageBatches(ctx.db, cage.id);
    if (stock.length) {
      const q = allocateProportional(f.quantityMilli, stock.map((s) => s.quantity));
      allocs = stock.map((s, i) => ({ batchId: s.batch_id, qty: q[i]! }));
    }
  } else if (method === 'manual') {
    allocs = (f.allocation.manual ?? []).map((x) => ({ batchId: x.batchId, qty: x.quantityMilli }));
    const sum = allocs.reduce((a, x) => a + x.qty, 0);
    if (sum !== f.quantityMilli) throw invalid(`Manual allocation (${sum}) must equal quantity (${f.quantityMilli})`);
  }
  const costParts = allocs.length ? allocateProportional(cost, allocs.map((a) => Math.max(a.qty, 0))) : [];

  const refNo = await ctx.ref('FEED');
  ctx.inventoryMovement({
    itemId: item.id, buId: farmBu, date: f.date, type: 'farm_consumption', qty: -f.quantityMilli, cost: -cost,
    sourceType: 'feed', sourceId: f.id, cageId: cage?.id ?? null, batchId: allocs.length === 1 ? allocs[0]!.batchId : null,
  });
  const je = await ctx.journal({
    date: f.date,
    memo: `Feed ${refNo}: ${item.name}${cage ? ' / ' + cage.name : ''}`,
    sourceType: 'feed',
    sourceId: f.id,
    lines: [
      { account: 'feed_expense', bu: farmBu, debit: cost },
      { account: 'inventory_feed', bu: farmBu, credit: cost },
    ],
  });
  ctx.insert('feed_consumption_records', {
    id: f.id, org_id: ctx.orgId, ref_no: refNo, record_date: f.date, cage_id: cage?.id ?? null, item_id: item.id,
    quantity_milli: f.quantityMilli, cost_cents: cost, allocation_method: allocs.length ? method : 'none',
    journal_entry_id: je, notes: f.notes ?? null, created_by: ctx.userId, created_at: ctx.now,
  });
  allocs.forEach((a, i) =>
    ctx.insert('feed_cost_allocations', { id: ctx.newId(), feed_record_id: f.id, batch_id: a.batchId, quantity_milli: a.qty, cost_cents: costParts[i] }),
  );
  ctx.audit('feed.record', 'feed', f.id, { refNo, costCents: cost });
  return { feedRecordId: f.id, refNo, costCents: cost, allocations: allocs.map((a, i) => ({ ...a, costCents: costParts[i] })) };
}

// ============================================================================ processing
/**
 * Processing session: live birds from one or more (batch, cage) sources become dressed-chicken stock.
 * Dressed stock cost = bird cost + processing cost. Yield = dressed / live weight.
 */
export async function processingRecord(ctx: CommandContext, p: CommandInput<'processing.record'>) {
  const item = await getItem(ctx, p.outputItemId);
  if (item.item_class !== 'dressed_chicken') throw invalid(`${item.name} is not a dressed-chicken item`);
  if (item.unit !== 'kg') throw invalid('Dressed chicken item must be measured in kg');
  const seen = new Set<string>();
  let birdCost = 0;
  let birds = 0;
  let liveG = 0;
  const rows: Record<string, unknown>[] = [];
  let bu: string | null = null;
  for (const s of p.sources) {
    const key = `${s.batchId}|${s.cageId}`;
    if (seen.has(key)) throw invalid('Each batch/cage pair may appear only once');
    seen.add(key);
    const batch = await getBatch(ctx, s.batchId);
    const cage = await getCage(ctx, s.cageId);
    bu ??= cage.business_unit_id;
    const avail = await ctx.birdsAt(batch.id, cage.id);
    if (s.quantity > avail) throw rule('NEGATIVE_BIRD_STOCK', `${cage.name} has only ${avail} birds of ${batch.batch_no}`, { available: avail });
    const cost = await ctx.birdIssueCost(batch.id, s.quantity);
    ctx.birdMovement({
      batchId: batch.id, cageId: cage.id, date: p.date, type: 'processing', qty: -s.quantity, cost: -cost,
      groupId: p.id, sourceType: 'processing', sourceId: p.id,
    });
    rows.push({
      id: ctx.newId(), session_id: p.id, batch_id: batch.id, cage_id: cage.id, quantity: s.quantity,
      live_weight_g: s.liveWeightG, dressed_weight_g: s.dressedWeightG ?? null, cost_cents: cost,
    });
    birdCost += cost;
    birds += s.quantity;
    liveG += s.liveWeightG;
  }
  if (p.totalDressedWeightG > liveG) throw invalid('Dressed weight cannot exceed live weight');
  if (p.processingCostCents > 0 && !p.moneyAccountId) throw invalid('Choose the cash/bank account that paid the processing cost');
  const farmBu = bu!;
  const refNo = await ctx.ref('PRC');
  const stockCost = birdCost + p.processingCostCents;
  ctx.inventoryMovement({
    itemId: item.id, buId: farmBu, date: p.date, type: 'processing_output', qty: p.totalDressedWeightG, cost: stockCost,
    sourceType: 'processing', sourceId: p.id,
  });
  const lines = [
    { account: 'inventory_dressed', bu: farmBu, debit: stockCost },
    { account: 'live_birds', bu: farmBu, credit: birdCost },
  ] as Parameters<CommandContext['journal']>[0]['lines'];
  if (p.processingCostCents > 0) {
    const acc = await getMoneyAccount(ctx, p.moneyAccountId!);
    lines.push({ accountId: acc.ledger_account_id, bu: acc.business_unit_id, credit: p.processingCostCents, memo: 'Processing cost' });
  }
  const je = await ctx.journal({ date: p.date, memo: `Processing ${refNo}`, sourceType: 'processing', sourceId: p.id, lines });
  const yBp = yieldBp(p.totalDressedWeightG, liveG);
  ctx.insert('processing_sessions', {
    id: p.id, org_id: ctx.orgId, ref_no: refNo, session_date: p.date, output_item_id: item.id, total_birds: birds,
    total_live_weight_g: liveG, total_dressed_weight_g: p.totalDressedWeightG, yield_bp: yBp, bird_cost_cents: birdCost,
    processing_cost_cents: p.processingCostCents, money_account_id: p.moneyAccountId ?? null, journal_entry_id: je,
    notes: p.notes ?? null, created_by: ctx.userId, created_at: ctx.now,
  });
  for (const r of rows) ctx.insert('processing_items', r);
  ctx.audit('processing.record', 'processing', p.id, { refNo, birds, yieldBp: yBp });
  return {
    sessionId: p.id,
    refNo,
    birds,
    totalLiveWeightG: liveG,
    totalDressedWeightG: p.totalDressedWeightG,
    yieldBp: yBp,
    avgLiveWeightG: mulDivRound(liveG, 1, birds),
    avgDressedWeightG: mulDivRound(p.totalDressedWeightG, 1, birds),
    weightLossG: liveG - p.totalDressedWeightG,
    stockCostCents: stockCost,
  };
}
