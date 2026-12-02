import { describe, expect, it } from 'vitest';
import * as R from '../src/queries/reports';
import * as L from '../src/queries/lists';
import { D, id, setup } from './helpers';

async function scenario() {
  const t = await setup();
  const org = t.actor.orgId;
  const v = await t.vendor();
  const b = await t.buyer();
  const feed = await t.feedItem();
  const c1 = t.ids.cages[0]!;
  await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.farmCash, amountCents: 200_000_00 });
  await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.homeCash, amountCents: 20_000_00 });
  const { batchId, purchaseId } = await t.buyChicks(v, 100, 200_00); // 20,000 credit
  await t.ok('purchase.create', { id: id(), partyId: v, date: D, lines: [{ type: 'inventory', itemId: feed, quantityMilli: 100_000, unitPriceCents: 200_00 }],
    payments: [{ id: id(), method: 'cash', amountCents: 20_000_00, moneyAccountId: t.ids.farmCash }] });
  await t.allocate(batchId, c1, 100);
  await t.ok('feed.record', { id: id(), date: D, cageId: c1, itemId: feed, quantityMilli: 50_000, allocation: { method: 'proportional' } }); // 10,000
  await t.ok('mortality.record', { id: id(), date: D, cageId: c1, quantity: 5, batchId }); // 1,000
  const sale = await t.ok('sale.create', { id: id(), partyId: b, date: D, dueDate: '2026-10-01', lines: [{ type: 'live_chicken', batchId, cageId: c1, headCount: 50, priceBasis: 'per_unit', unitPriceCents: 1000_00 }],
    payments: [{ id: id(), method: 'cash', amountCents: 30_000_00, moneyAccountId: t.ids.farmCash }] }); // 50,000 rev, cogs 10,000
  await t.ok('expense.create', { id: id(), date: D, categoryId: t.ids.cat('household', 'Groceries'), amountCents: 4_000_00, moneyAccountId: t.ids.homeCash });
  await t.ok('settlement.create', { id: id(), direction: 'out', partyId: v, date: D, method: 'cash', amountCents: 5_000_00, moneyAccountId: t.ids.farmCash,
    allocations: [{ documentType: 'purchase', documentId: purchaseId, amountCents: 5_000_00 }] });
  return { t, org, v, b, batchId, sale };
}

describe('reports', () => {
  it('farm P&L excludes household; profit is not sales minus cash collected', async () => {
    const { t, org } = await scenario();
    const pl = await R.profitLoss(t.db, org, '2026-01-01', '2026-12-31');
    expect(pl.farm.totalIncomeCents).toBe(50_000_00);
    expect(pl.farm.totalExpenseCents).toBe(10_000_00 + 10_000_00 + 1_000_00); // cogs + feed + mortality
    expect(pl.farm.operatingProfitCents).toBe(29_000_00);
    expect(pl.household.totalHouseholdExpenseCents).toBe(4_000_00);
    expect(pl.combined.ownerLevelNetCents).toBe(25_000_00);
  });

  it('trial balance and balance sheet balance', async () => {
    const { t, org } = await scenario();
    expect((await R.trialBalance(t.db, org, '2026-12-31')).totals.balanced).toBe(true);
    const bs = await R.balanceSheet(t.db, org, '2026-12-31');
    expect(bs.totals.balanced).toBe(true);
  });

  it('cash flow shows actual money only', async () => {
    const { t, org } = await scenario();
    const cf = await R.cashFlow(t.db, org, '2026-01-01', '2026-12-31');
    expect(cf.totals.inflowCents).toBe(220_000_00 + 30_000_00);
    expect(cf.totals.outflowCents).toBe(20_000_00 + 4_000_00 + 5_000_00);
    expect(cf.closingCents).toBe(221_000_00);
    const farmOnly = await R.cashFlow(t.db, org, '2026-01-01', '2026-12-31', 'farm');
    expect(farmOnly.closingCents).toBe(205_000_00);
  });

  it('receivables / payables with aging', async () => {
    const { t, org, b, v } = await scenario();
    const ar = await R.receivables(t.db, org, D);
    expect(ar.parties.find((p) => p.partyId === b)).toMatchObject({ balanceCents: 20_000_00, '31-60': 20_000_00 });
    const ap = await R.payables(t.db, org, D);
    expect(ap.parties.find((p) => p.partyId === v)?.balanceCents).toBe(15_000_00);
    const open = await L.openDocuments(t.db, org, v, 'purchase');
    expect(open.map((d: any) => d.outstanding_cents)).toEqual([15_000_00]);
  });

  it('inventory valuation, batch performance, dashboard', async () => {
    const { t, org } = await scenario();
    const iv = await R.inventoryValuation(t.db, org, '2026-12-31');
    expect(iv.totals).toEqual({ inventoryCents: 10_000_00, liveBirdsCents: 9_000_00 });
    const [bp] = (await R.batchPerformance(t.db, org)) as any[];
    expect(bp).toMatchObject({ initial_quantity: 100, mortality: 5, sold_live: 50, remaining: 45, feed_cost_cents: 10_000_00, live_sales_revenue_cents: 50_000_00, mortality_rate_bp: 500 });
    const d = await R.dashboard(t.db, org, D, D);
    expect(d.farm).toMatchObject({ currentChickens: 45, totalCapacity: 300, mortality: 5, activeBatches: 1 });
    expect(d.finance).toMatchObject({ totalSalesCents: 50_000_00, outstandingReceivablesCents: 20_000_00, outstandingPayablesCents: 15_000_00, cashCents: 221_000_00 });
    expect(d.sales).toMatchObject({ totalCents: 50_000_00, count: 1, averageCents: 50_000_00 });
    expect(d.sales.series).toHaveLength(12);
    expect(d.sales.series[11]).toEqual({ date: D, cents: 50_000_00 });
    expect(R.toCsv([{ a: 'x,y', b: 1 }])).toBe('a,b\n"x,y",1');
  });

  it('list read models', async () => {
    const { t, org } = await scenario();
    const cages = (await L.cages(t.db, org)) as any[];
    expect(cages[0].occupancy).toBe(45);
    expect(cages[0].batches[0].quantity).toBe(45);
    const ps = (await L.parties(t.db, org)) as any[];
    expect(ps.find((p) => p.name === 'Buyer').receivable_cents).toBe(20_000_00);
    const led = await L.partyLedger(t.db, org, ps.find((p) => p.name === 'Buyer').id);
    expect(led.closingCents).toBe(20_000_00);
    const doc = await L.saleDocument(t.db, org, (await t.db.q('SELECT id FROM sales'))[0]!.id);
    expect(doc?.payments.length).toBe(1);
    expect(((await L.inventoryItems(t.db, org)) as any[]).find((i) => i.item_class === 'feed').quantity_milli).toBe(50_000);
  });
});
