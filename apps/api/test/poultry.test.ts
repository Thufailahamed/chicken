import { describe, expect, it } from 'vitest';
import { cageBatches, suggestMortalityAllocation } from '../src/modules/poultry';
import { D, id, setup } from './helpers';

describe('chicken batches & cages', () => {
  it('purchase creates batch with landed cost; birds start unhoused', async () => {
    const t = await setup();
    const v = await t.vendor();
    const batchId = id();
    await t.ok('purchase.create', {
      id: id(), partyId: v, date: D, chargesCents: 1_000_00,
      lines: [{ type: 'chicks', quantity: 200, unitPriceCents: 150_00, batch: { id: batchId, breed: 'Cobb 500' } }],
    });
    const b = t.db.one('SELECT * FROM chicken_batches WHERE id = ?', batchId);
    expect(b.total_cost_cents).toBe(31_000_00); // transport charge is part of the batch cost
    expect(b.expected_growth_days).toBe(45);
    expect(t.birds(batchId, null)).toBe(200);
    expect(t.bal('live_birds')).toBe(31_000_00);
  });

  it('batch split across cages, multiple batches in one cage, capacity and stock rules', async () => {
    const t = await setup();
    const v = await t.vendor();
    const [c1, c2, c3] = t.ids.cages as [string, string, string];
    const a = (await t.buyChicks(v, 150, 100_00)).batchId;
    const b = (await t.buyChicks(v, 50, 120_00)).batchId;
    await t.allocate(a, c1, 100);
    await t.allocate(a, c2, 50);
    expect(await t.err('batch.allocate', { id: id(), batchId: a, cageId: c3, quantity: 1, date: D })).toBe('NEGATIVE_BIRD_STOCK');
    await t.allocate(b, c2, 50); // two batches share cage 2
    expect(t.occupancy(c2)).toBe(100);
    expect(await t.err('birds.transfer', { id: id(), batchId: a, fromCageId: c1, toCageId: c2, quantity: 1, date: D })).toBe('CAGE_CAPACITY_EXCEEDED');
    expect(await t.err('birds.transfer', { id: id(), batchId: b, fromCageId: c1, toCageId: c3, quantity: 1, date: D })).toBe('NEGATIVE_BIRD_STOCK');
  });

  it('cage transfer is atomic and keeps farm total unchanged', async () => {
    const t = await setup();
    const v = await t.vendor();
    const [c1, c2] = t.ids.cages as [string, string];
    const a = (await t.buyChicks(v, 80, 100_00)).batchId;
    await t.allocate(a, c1, 80);
    const total = () => t.db.one<{ q: number }>('SELECT SUM(quantity) AS q FROM chicken_movements').q;
    const before = total();
    await t.ok('birds.transfer', { id: id(), batchId: a, fromCageId: c1, toCageId: c2, quantity: 30, date: D, reason: 'crowding' });
    expect([t.occupancy(c1), t.occupancy(c2), total()]).toEqual([50, 30, before]);
    expect(t.bal('live_birds')).toBe(8_000_00); // no accounting effect
  });

  it('inactive / maintenance / no-mixing cage rules', async () => {
    const t = await setup();
    const v = await t.vendor();
    const [c1, c2, c3] = t.ids.cages as [string, string, string];
    const a = (await t.buyChicks(v, 20, 100_00)).batchId;
    const b = (await t.buyChicks(v, 20, 100_00)).batchId;
    await t.ok('cage.update', { id: c1, status: 'maintenance' });
    expect(await t.err('batch.allocate', { id: id(), batchId: a, cageId: c1, quantity: 5, date: D })).toBe('CAGE_UNDER_MAINTENANCE');
    await t.ok('batch.allocate', { id: id(), batchId: a, cageId: c1, quantity: 5, date: D, maintenanceOverride: true });
    await t.ok('cage.update', { id: c2, status: 'inactive' });
    expect(await t.err('batch.allocate', { id: id(), batchId: a, cageId: c2, quantity: 5, date: D })).toBe('CAGE_INACTIVE');
    await t.ok('cage.update', { id: c3, allowMixedBatches: false });
    await t.allocate(a, c3, 5);
    expect(await t.err('batch.allocate', { id: id(), batchId: b, cageId: c3, quantity: 5, date: D })).toBe('CAGE_MIXING_NOT_ALLOWED');
    expect(await t.err('cage.update', { id: c3, capacity: 4 })).toBe('CAPACITY_BELOW_OCCUPANCY');
    expect(await t.err('cage.update', { id: c3, status: 'inactive' })).toBe('CAGE_NOT_EMPTY');
  });

  it('mortality with known batch reduces cage + batch and books the loss', async () => {
    const t = await setup();
    const v = await t.vendor();
    const c1 = t.ids.cages[0]!;
    const a = (await t.buyChicks(v, 100, 120_00)).batchId;
    await t.allocate(a, c1, 100);
    const r = await t.ok('mortality.record', { id: id(), date: D, cageId: c1, quantity: 3, batchId: a, cause: 'heat' });
    expect(r.costingMethod).toBe('known_batch');
    expect(r.lossCents).toBe(360_00);
    expect(t.occupancy(c1)).toBe(97);
    expect(t.bal('mortality_loss')).toBe(360_00);
    expect(await t.err('mortality.record', { id: id(), date: D, cageId: c1, quantity: 98, batchId: a })).toBe('NEGATIVE_BIRD_STOCK');
  });

  it('unknown-batch mortality: suggestion (fifo / weighted) and confirmed allocation', async () => {
    const t = await setup();
    const v = await t.vendor();
    const c1 = t.ids.cages[0]!;
    const old = (await t.buyChicks(v, 30, 100_00, '2026-10-01')).batchId;
    const young = (await t.buyChicks(v, 60, 200_00, '2026-10-20')).batchId;
    await t.allocate(old, c1, 30);
    await t.allocate(young, c1, 60);
    const stock = await cageBatches(t.db, c1);
    expect(suggestMortalityAllocation(stock, 40, 'fifo').allocations.map((x) => x.quantity)).toEqual([30, 10]);
    expect(suggestMortalityAllocation(stock, 9, 'weighted_average').allocations.map((x) => x.quantity)).toEqual([3, 6]);
    expect(suggestMortalityAllocation(stock, 91, 'fifo').ok).toBe(false);

    // owner edits the suggestion then confirms
    const r = await t.ok('mortality.record', {
      id: id(), date: D, cageId: c1, quantity: 5, costingMethod: 'manual',
      allocations: [{ batchId: old, quantity: 1 }, { batchId: young, quantity: 4 }],
    });
    expect(r.lossCents).toBe(100_00 + 4 * 200_00);
    // no allocation given -> configured default (fifo) applied and recorded
    const r2 = await t.ok('mortality.record', { id: id(), date: D, cageId: c1, quantity: 2 });
    expect(r2.costingMethod).toBe('fifo');
    expect(t.birds(old, c1)).toBe(27);
    expect(await t.err('mortality.record', { id: id(), date: D, cageId: c1, quantity: 3, allocations: [{ batchId: old, quantity: 2 }] })).toBe('VALIDATION_FAILED');
  });

  it('partial processing from two batches/cages creates dressed stock with yield', async () => {
    const t = await setup();
    const v = await t.vendor();
    const [c1, c2] = t.ids.cages as [string, string];
    const a = (await t.buyChicks(v, 50, 100_00)).batchId;
    const b = (await t.buyChicks(v, 50, 120_00)).batchId;
    await t.allocate(a, c1, 50);
    await t.allocate(b, c2, 50);
    const r = await t.ok('processing.record', {
      id: id(), date: D, outputItemId: t.ids.dressed, totalDressedWeightG: 52_500, processingCostCents: 1_500_00, moneyAccountId: t.ids.farmCash,
      sources: [
        { batchId: a, cageId: c1, quantity: 20, liveWeightG: 40_000 },
        { batchId: b, cageId: c2, quantity: 15, liveWeightG: 30_000 },
      ],
    });
    expect(r.yieldBp).toBe(7500);
    expect(r.avgLiveWeightG).toBe(2000);
    expect(r.weightLossG).toBe(17_500);
    expect(r.stockCostCents).toBe(20 * 100_00 + 15 * 120_00 + 1_500_00);
    expect(t.stock(t.ids.dressed)).toEqual({ q: 52_500, c: r.stockCostCents });
    expect([t.occupancy(c1), t.occupancy(c2)]).toEqual([30, 35]);
    // trace from dressed stock back to source batches
    const src = t.db.q('SELECT batch_id, quantity FROM processing_items WHERE session_id = ? ORDER BY quantity DESC', r.sessionId);
    expect(src.map((x) => x.batch_id)).toEqual([a, b]);
    expect(await t.err('processing.record', {
      id: id(), date: D, outputItemId: t.ids.dressed, totalDressedWeightG: 1000, sources: [{ batchId: a, cageId: c1, quantity: 31, liveWeightG: 50_000 }],
    })).toBe('NEGATIVE_BIRD_STOCK');
  });

  it('feed: proportional cost allocation across batches; cannot exceed stock', async () => {
    const t = await setup();
    const v = await t.vendor();
    const feed = await t.feedItem();
    const c1 = t.ids.cages[0]!;
    await t.ok('purchase.create', { id: id(), partyId: v, date: D, lines: [{ type: 'inventory', itemId: feed, quantityMilli: 100_000, unitPriceCents: 250_00 }] });
    const a = (await t.buyChicks(v, 30, 100_00)).batchId;
    const b = (await t.buyChicks(v, 60, 100_00)).batchId;
    await t.allocate(a, c1, 30);
    await t.allocate(b, c1, 60);
    const r = await t.ok('feed.record', { id: id(), date: D, cageId: c1, itemId: feed, quantityMilli: 9_000, allocation: { method: 'proportional' } });
    expect(r.costCents).toBe(2_250_00);
    expect(r.allocations.map((x: any) => x.costCents)).toEqual([750_00, 1_500_00]);
    expect(t.stock(feed).q).toBe(91_000);
    expect(await t.err('feed.record', { id: id(), date: D, cageId: c1, itemId: feed, quantityMilli: 91_001, allocation: { method: 'none' } })).toBe('NEGATIVE_INVENTORY');
  });

  it('batch cannot complete with stock; full reconciliation then completes', async () => {
    const t = await setup();
    const v = await t.vendor();
    const byr = await t.buyer();
    const c1 = t.ids.cages[0]!;
    const a = (await t.buyChicks(v, 10, 100_00)).batchId;
    await t.allocate(a, c1, 10);
    expect(await t.err('batch.complete', { batchId: a })).toBe('BATCH_HAS_STOCK');
    await t.ok('mortality.record', { id: id(), date: D, cageId: c1, quantity: 1, batchId: a });
    await t.ok('processing.record', { id: id(), date: D, outputItemId: t.ids.dressed, totalDressedWeightG: 6_000, sources: [{ batchId: a, cageId: c1, quantity: 4, liveWeightG: 8_000 }] });
    await t.ok('sale.create', { id: id(), partyId: byr, date: D, lines: [{ type: 'live_chicken', batchId: a, cageId: c1, headCount: 5, weightG: 10_000, priceBasis: 'per_kg', unitPriceCents: 900_00 }] });
    // reconciliation: initial = mortality + processed + sold
    const rec = t.db.one(`SELECT
       SUM(CASE WHEN movement_type='mortality' THEN -quantity ELSE 0 END) AS dead,
       SUM(CASE WHEN movement_type='processing' THEN -quantity ELSE 0 END) AS processed,
       SUM(CASE WHEN movement_type='sale' THEN -quantity ELSE 0 END) AS sold,
       SUM(quantity) AS remaining FROM chicken_movements WHERE batch_id = ?`, a);
    expect(rec).toEqual({ dead: 1, processed: 4, sold: 5, remaining: 0 });
    expect(t.bal('live_birds')).toBe(0); // entire batch cost has left the asset account exactly
    await t.ok('batch.complete', { batchId: a });
    expect(await t.err('batch.allocate', { id: id(), batchId: a, cageId: c1, quantity: 1, date: D })).toBe('BATCH_NOT_ACTIVE');
  });

  it('reversing a chick purchase is blocked after birds were housed, allowed after undoing the allocation', async () => {
    const t = await setup();
    const v = await t.vendor();
    const { batchId, purchaseId } = await t.buyChicks(v, 10, 100_00);
    const alloc = await t.allocate(batchId, t.ids.cages[0]!, 10);
    expect(await t.err('transaction.reverse', { sourceType: 'purchase', sourceId: purchaseId, date: D, reason: 'wrong qty' })).toBe('NEGATIVE_BIRD_STOCK');
    await t.ok('transaction.reverse', { sourceType: 'bird_operation', sourceId: alloc.operationId, date: D, reason: 'undo housing' });
    await t.ok('transaction.reverse', { sourceType: 'purchase', sourceId: purchaseId, date: D, reason: 'wrong qty' });
    expect(t.db.one('SELECT status FROM chicken_batches WHERE id = ?', batchId).status).toBe('cancelled');
    expect(t.bal('live_birds')).toBe(0);
    expect(t.bal('accounts_payable', v)).toBe(0);
  });

  it('daily price: configurable formula; history unchanged by later prices', async () => {
    const t = await setup();
    const p1 = await t.ok('price.daily.set', { id: id(), date: D, productType: 'live_chicken', marketPriceCents: 750_00, priceUnit: 'per_kg', priceBasis: 'live_weight', yieldBp: 7500 });
    expect(p1.formula).toBe('direct');
    expect(p1.calculatedRateCents).toBe(750_00);
    await t.ok('pricing.version.create', { id: id(), productType: 'live_chicken', formula: 'divide_by_yield', effectiveFrom: D, confirmedByOwner: true });
    const p2 = await t.ok('price.daily.set', { id: id(), date: D, productType: 'live_chicken', marketPriceCents: 750_00, priceUnit: 'per_kg', priceBasis: 'live_weight', yieldBp: 7500 });
    expect(p2.calculatedRateCents).toBe(1000_00);
    expect(p2.supersededId).toBe(p1.dailyPriceId);
    expect(t.db.one('SELECT calculated_rate_cents FROM daily_prices WHERE id = ?', p1.dailyPriceId).calculated_rate_cents).toBe(750_00);
  });
});
