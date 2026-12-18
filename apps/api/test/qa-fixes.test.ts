import { describe, expect, it } from 'vitest';
import * as L from '../src/queries/lists';
import * as R from '../src/queries/reports';
import { extractReportRows, reportHtml, statementHtml } from '../src/http/documents';
import { D, id, setup } from './helpers';

describe('QA defect fixes regression', () => {
  it('BUG-001: partyLedger and statementHtml keep AR and AP separate for dual-role parties', async () => {
    const t = await setup();
    const org = t.actor.orgId;
    const pId = id();
    await t.ok('party.create', { id: pId, name: 'Dual Party', roles: ['buyer', 'vendor'] });

    // Unpaid credit purchase of 10 chicks @ 50 = 500
    const { batchId } = await t.buyChicks(pId, 10, 50_00);
    await t.allocate(batchId, t.ids.cages[0]!, 10);

    // Unpaid credit sale of 5 birds @ 100 = 500
    await t.ok('sale.create', {
      id: id(),
      partyId: pId,
      date: D,
      lines: [{ type: 'live_chicken', batchId, cageId: t.ids.cages[0]!, headCount: 5, priceBasis: 'per_unit', unitPriceCents: 100_00 }],
      payments: [],
    });

    const ledger = await L.partyLedger(t.db, org, pId);
    expect(ledger.receivableCents).toBe(500_00);
    expect(ledger.payableCents).toBe(500_00);

    const html = statementHtml('Test Farm', { name: 'Dual Party' }, ledger, '2026-01-01', '2026-12-31');
    expect(html).toContain('Buyer receivable (owes us)');
    expect(html).toContain('Vendor payable (we owe)');
  });

  it('BUG-009: reportHtml and extractReportRows render nested P&L and Balance Sheet data', async () => {
    const t = await setup();
    const org = t.actor.orgId;
    const v = await t.vendor();
    const b = await t.buyer();
    const { batchId } = await t.buyChicks(v, 10, 100_00);
    await t.allocate(batchId, t.ids.cages[0]!, 10);
    await t.ok('sale.create', {
      id: id(),
      partyId: b,
      date: D,
      lines: [{ type: 'live_chicken', batchId, cageId: t.ids.cages[0]!, headCount: 5, priceBasis: 'per_unit', unitPriceCents: 200_00 }],
      payments: [],
    });

    const pl = await R.profitLoss(t.db, org, '2026-01-01', '2026-12-31');
    const plRows = extractReportRows(pl);
    expect(plRows.length).toBeGreaterThan(0);
    expect(R.toCsv(plRows)).toContain('farm.income');

    const plHtml = reportHtml('Test Farm', 'profit-loss', '2026-01-01', '2026-12-31', pl);
    expect(plHtml).not.toContain('No rows for this period.');
    expect(plHtml).toContain('Sales - live chickens');

    const bs = await R.balanceSheet(t.db, org, '2026-12-31');
    const bsHtml = reportHtml('Test Farm', 'balance-sheet', '2026-01-01', '2026-12-31', bs);
    expect(bsHtml).not.toContain('No rows for this period.');
  });

  it('BUG-007: stock.consume supports explicit household source businessUnit', async () => {
    const t = await setup();
    const b = await t.buyer();
    const grocery = id();
    await t.ok('inventory.item.create', { id: grocery, name: 'Groceries', itemClass: 'other', unit: 'kg' });

    // Receive barter goods into household stock
    const v = await t.vendor();
    const { batchId } = await t.buyChicks(v, 10, 100_00);
    await t.allocate(batchId, t.ids.cages[0]!, 10);
    const sale = await t.ok('sale.create', {
      id: id(),
      partyId: b,
      date: D,
      lines: [{ type: 'live_chicken', batchId, cageId: t.ids.cages[0]!, headCount: 5, priceBasis: 'per_unit', unitPriceCents: 200_00 }],
      payments: [],
    });
    await t.ok('settlement.create', {
      id: id(),
      direction: 'in',
      partyId: b,
      date: D,
      method: 'barter',
      amountCents: 500_00,
      barter: { itemId: grocery, quantityMilli: 2_000, valuation: 'agreed', destination: 'household_inventory' },
      allocations: [{ documentType: 'sale', documentId: sale.saleId, amountCents: 500_00 }],
    });

    const consumed = await t.ok('stock.consume', {
      id: id(),
      date: D,
      itemId: grocery,
      quantityMilli: 1_000,
      kind: 'home_consumption',
      fromBusinessUnitId: t.ids.home,
    });
    expect(consumed.costCents).toBe(250_00);
  });

  it('BUG-011: worker salary payable can be settled standalone without new accrual', async () => {
    const t = await setup();
    const org = t.actor.orgId;
    await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.farmCash, amountCents: 10_000_00 });
    const wId = id();
    await t.ok('worker.create', {
      id: wId,
      name: 'QA Worker',
      payType: 'monthly',
      payRateCents: 1_000_00,
      startDate: '2026-09-01',
      assignments: [{ businessUnitId: t.ids.farm, shareBp: 10_000 }],
    });
    await t.ok('salary.accrue', { id: id(), workerId: wId, periodStart: '2026-09-01', periodEnd: D, grossCents: 1_000_00 });
    await t.ok('settlement.create', {
      id: id(),
      direction: 'out',
      workerId: wId,
      date: D,
      method: 'cash',
      amountCents: 400_00,
      moneyAccountId: t.ids.farmCash,
      allocations: [],
    });
    const workers = await L.workers(t.db, org);
    const w = workers.find((x: any) => x.id === wId) as any;
    expect(w.salary_payable_cents).toBe(600_00);
  });
});
