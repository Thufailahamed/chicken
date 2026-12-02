import { describe, expect, it } from 'vitest';
import { D, id, setup } from './helpers';

describe('inventory engine', () => {
  it('weighted average cost across purchases; sale issues at average', async () => {
    const t = await setup();
    const v = await t.vendor();
    const b = await t.buyer();
    const feed = await t.feedItem();
    await t.ok('purchase.create', { id: id(), partyId: v, date: D, lines: [{ type: 'inventory', itemId: feed, quantityMilli: 50_000, unitPriceCents: 200_00 }] });
    await t.ok('purchase.create', { id: id(), partyId: v, date: D, lines: [{ type: 'inventory', itemId: feed, quantityMilli: 50_000, unitPriceCents: 300_00 }] });
    const s = await t.ok('sale.create', { id: id(), partyId: b, date: D, lines: [{ type: 'inventory', itemId: feed, quantityMilli: 10_000, priceBasis: 'per_unit', unitPriceCents: 400_00 }] });
    expect(s.costCents).toBe(2_500_00); // 10 kg x avg 250
    expect(s.totalCents).toBe(4_000_00);
    expect(t.stock(feed)).toEqual({ q: 90_000, c: 22_500_00 });
  });

  it('farm and home consumption go to different cost centres', async () => {
    const t = await setup();
    await t.ok('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'opening', quantityMilli: 100_000, unitCostCents: 30_00, reason: 'count' });
    await t.ok('stock.consume', { id: id(), date: D, itemId: t.ids.eggs, quantityMilli: 10_000, kind: 'home_consumption' });
    await t.ok('stock.consume', { id: id(), date: D, itemId: t.ids.eggs, quantityMilli: 5_000, kind: 'farm_consumption' });
    const exp = t.db.q<{ bu: string; amt: number }>(
      `SELECT l.business_unit_id AS bu, SUM(debit_cents) AS amt FROM journal_lines l JOIN accounts a ON a.id = l.account_id
        WHERE a.type = 'expense' GROUP BY l.business_unit_id`,
    );
    expect(exp.find((r) => r.bu === t.ids.home)?.amt).toBe(300_00);
    expect(exp.find((r) => r.bu === t.ids.farm)?.amt).toBe(150_00);
    expect(t.stock(t.ids.eggs).q).toBe(85_000);
  });

  it('internal transfer farm -> shop at cost, no revenue', async () => {
    const t = await setup();
    const shop = id();
    t.db.raw.exec(`INSERT INTO business_units (id, org_id, kind, code, name) VALUES ('${shop}', '${t.actor.orgId}', 'shop', 'SHOP', 'Shop')`);
    await t.ok('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'opening', quantityMilli: 100_000, unitCostCents: 30_00, reason: 'count' });
    await t.ok('stock.transfer', { id: id(), date: D, itemId: t.ids.eggs, quantityMilli: 40_000, fromBusinessUnitId: t.ids.farm, toBusinessUnitId: shop });
    expect(t.stock(t.ids.eggs, shop)).toEqual({ q: 40_000, c: 1_200_00 });
    const income = t.db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE a.type = 'income'`);
    expect(income.n).toBe(0);
  });

  it('adjustments need a reason; negative stock is impossible', async () => {
    const t = await setup();
    await t.ok('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'opening', quantityMilli: 10_000, unitCostCents: 30_00, reason: 'count' });
    await t.ok('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'adjustment', quantityMilli: -2_000, reason: 'broken' });
    expect(t.bal('inventory_loss')).toBe(60_00);
    expect(await t.err('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'adjustment', quantityMilli: -9_000, reason: 'x' })).toBe('NEGATIVE_INVENTORY');
    expect(await t.err('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'adjustment', quantityMilli: -1, reason: '' })).toBe('VALIDATION_FAILED');
    // DB trigger is the last line of defence
    expect(() =>
      t.db.raw.exec(`INSERT INTO inventory_movements (id, org_id, item_id, business_unit_id, movement_date, movement_type, quantity_milli, total_cost_cents, source_type, source_id)
        VALUES ('m', '${t.actor.orgId}', '${t.ids.eggs}', '${t.ids.farm}', '${D}', 'adjustment', -999999, 0, 'x', 'x')`),
    ).toThrow(/NEGATIVE_INVENTORY/);
  });
});
