import { describe, expect, it } from 'vitest';
import { D, id, setup } from './helpers';

describe('accounting engine', () => {
  it('credit purchase creates payable; partial cash + barter eggs settle it (brief §6 vendor example)', async () => {
    const t = await setup();
    const v = await t.vendor();
    await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.farmCash, amountCents: 100_000_00 });
    // eggs in stock: 1000 eggs @ LKR 40 cost
    await t.ok('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'opening', quantityMilli: 1000_000, unitCostCents: 40_00, reason: 'opening count' });

    const { purchaseId } = await t.buyChicks(v, 1000, 100_00); // LKR 100,000
    expect(t.bal('accounts_payable', v)).toBe(-100_000_00);

    // LKR 40,000 cash
    await t.ok('settlement.create', {
      id: id(), direction: 'out', partyId: v, date: D, method: 'cash', amountCents: 40_000_00, moneyAccountId: t.ids.farmCash,
      allocations: [{ documentType: 'purchase', documentId: purchaseId, amountCents: 40_000_00 }],
    });
    // eggs worth LKR 20,000 (agreed value) for 400 eggs whose cost is 16,000
    await t.ok('settlement.create', {
      id: id(), direction: 'out', partyId: v, date: D, method: 'barter', amountCents: 20_000_00,
      barter: { itemId: t.ids.eggs, quantityMilli: 400_000, valuation: 'agreed' },
      allocations: [{ documentType: 'purchase', documentId: purchaseId, amountCents: 20_000_00 }],
    });

    expect(t.bal('accounts_payable', v)).toBe(-40_000_00); // remaining payable
    expect(t.cashBal(t.ids.farmCash)).toBe(60_000_00); // only the cash part left the till
    expect(t.stock(t.ids.eggs).q).toBe(600_000);
    expect(t.bal('sales_eggs')).toBe(-20_000_00); // barter recognised once as egg revenue
    expect(t.bal('cogs')).toBe(16_000_00);
    expect(t.trialBalanced()).toBe(true);
  });

  it('buyer example: credit sale, partial cash + groceries to household (brief §6)', async () => {
    const t = await setup();
    const v = await t.vendor();
    const b = await t.buyer();
    const groceries = id();
    await t.ok('inventory.item.create', { id: groceries, name: 'Rice & groceries', itemClass: 'grocery', unit: 'piece' });
    const { batchId } = await t.buyChicks(v, 100, 300_00);
    await t.allocate(batchId, t.ids.cages[0]!, 100);

    const sale = await t.ok('sale.create', {
      id: id(), partyId: b, date: D, paymentTerms: 'credit',
      lines: [{ type: 'live_chicken', batchId, cageId: t.ids.cages[0]!, headCount: 80, priceBasis: 'per_unit', unitPriceCents: 1000_00 }],
      payments: [{ id: id(), method: 'cash', amountCents: 30_000_00, moneyAccountId: t.ids.farmCash }],
    });
    expect(sale.totalCents).toBe(80_000_00);
    await t.ok('settlement.create', {
      id: id(), direction: 'in', partyId: b, date: D, method: 'barter', amountCents: 10_000_00,
      barter: { itemId: groceries, quantityMilli: 1000, valuation: 'agreed', destination: 'household_inventory' },
      allocations: [{ documentType: 'sale', documentId: sale.saleId, amountCents: 10_000_00 }],
    });
    expect(t.bal('accounts_receivable', b)).toBe(40_000_00);
    expect(t.stock(groceries, t.ids.home).q).toBe(1000); // received into household stock, not farm
    expect(t.cashBal(t.ids.farmCash)).toBe(30_000_00);
    expect(t.birds(batchId, t.ids.cages[0]!)).toBe(20);
    expect(t.bal('cogs')).toBe(80 * 300_00);
    expect(t.trialBalanced()).toBe(true);
  });

  it('full payment and one payment settling multiple invoices', async () => {
    const t = await setup();
    const b = await t.buyer();
    await t.ok('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'opening', quantityMilli: 500_000, unitCostCents: 30_00, reason: 'count' });
    const mk = () =>
      t.ok('sale.create', { id: id(), partyId: b, date: D, lines: [{ type: 'inventory', itemId: t.ids.eggs, quantityMilli: 100_000, priceBasis: 'per_unit', unitPriceCents: 50_00 }] });
    const s1 = await mk();
    const s2 = await mk();
    const r = await t.ok('settlement.create', {
      id: id(), direction: 'in', partyId: b, date: D, method: 'cash', amountCents: 12_000_00, moneyAccountId: t.ids.farmCash,
      allocations: [
        { documentType: 'sale', documentId: s1.saleId, amountCents: 5_000_00 },
        { documentType: 'sale', documentId: s2.saleId, amountCents: 5_000_00 },
      ],
    });
    expect(r.unallocatedCents).toBe(2_000_00); // advance
    expect(t.bal('accounts_receivable', b)).toBe(-2_000_00); // buyer is in credit
    // full payment on immediate sale
    const s3 = await t.ok('sale.create', {
      id: id(), partyId: b, date: D, paymentTerms: 'immediate',
      lines: [{ type: 'inventory', itemId: t.ids.eggs, quantityMilli: 10_000, priceBasis: 'per_unit', unitPriceCents: 50_00 }],
      payments: [{ id: id(), method: 'cash', amountCents: 500_00, moneyAccountId: t.ids.farmCash }],
    });
    expect(s3.outstandingCents).toBe(0);
  });

  it('multiple payments settle one invoice; over-allocation and duplicates are blocked', async () => {
    const t = await setup();
    const b = await t.buyer();
    await t.ok('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'opening', quantityMilli: 100_000, unitCostCents: 30_00, reason: 'count' });
    const s = await t.ok('sale.create', { id: id(), partyId: b, date: D, lines: [{ type: 'inventory', itemId: t.ids.eggs, quantityMilli: 100_000, priceBasis: 'per_unit', unitPriceCents: 50_00 }] });
    const pay = (amt: number, extra = {}) => ({
      id: id(), direction: 'in' as const, partyId: b, date: D, method: 'cash' as const, amountCents: amt, moneyAccountId: t.ids.farmCash,
      allocations: [{ documentType: 'sale' as const, documentId: s.saleId, amountCents: amt }], ...extra,
    });
    await t.ok('settlement.create', pay(2_000_00));
    expect(await t.err('settlement.create', pay(2_000_00))).toBe('POSSIBLE_DUPLICATE_PAYMENT');
    await t.ok('settlement.create', pay(2_000_00, { confirmDuplicate: true }));
    expect(await t.err('settlement.create', pay(1_500_00))).toBe('ALLOCATION_EXCEEDS_DOCUMENT');
    await t.ok('settlement.create', pay(1_000_00));
    expect(t.bal('accounts_receivable', b)).toBe(0);
  });

  it('posted journal lines and documents are immutable at the database level', async () => {
    const t = await setup();
    const v = await t.vendor();
    const { purchaseId } = await t.buyChicks(v, 10, 100_00);
    expect(() => t.db.raw.exec(`UPDATE purchases SET total_cents = 1 WHERE id = '${purchaseId}'`)).toThrow(/POSTED_RECORD_IMMUTABLE/);
    expect(() => t.db.raw.exec('UPDATE journal_lines SET debit_cents = debit_cents + 1')).toThrow(/POSTED_RECORD_IMMUTABLE/);
    expect(() => t.db.raw.exec('DELETE FROM journal_entries')).toThrow(/POSTED_RECORD_IMMUTABLE/);
    expect(() => t.db.raw.exec('DELETE FROM audit_logs')).toThrow(/AUDIT_LOG_IMMUTABLE/);
  });

  it('unbalanced journal cannot be posted (trigger)', async () => {
    const t = await setup();
    const org = t.actor.orgId;
    const acc = t.acct('cogs');
    t.db.raw.exec(`INSERT INTO journal_entries (id, org_id, ref_no, entry_date, source_type, status) VALUES ('je1','${org}','X-1','${D}','test','draft')`);
    t.db.raw.exec(`INSERT INTO journal_lines (id, entry_id, org_id, line_no, account_id, business_unit_id, debit_cents) VALUES ('l1','je1','${org}',1,'${acc}','${t.ids.farm}',100)`);
    t.db.raw.exec(`INSERT INTO journal_lines (id, entry_id, org_id, line_no, account_id, business_unit_id, credit_cents) VALUES ('l2','je1','${org}',2,'${acc}','${t.ids.farm}',99)`);
    expect(() => t.db.raw.exec(`UPDATE journal_entries SET status='posted' WHERE id='je1'`)).toThrow(/JOURNAL_UNBALANCED/);
  });

  it('reversal mirrors the entry; double reversal and reversing a paid document are blocked', async () => {
    const t = await setup();
    const v = await t.vendor();
    await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.farmCash, amountCents: 50_000_00 });
    const exp = id();
    await t.ok('expense.create', { id: exp, date: D, categoryId: t.ids.cat('farm', 'Electricity'), amountCents: 5_000_00, moneyAccountId: t.ids.farmCash });
    expect(t.cashBal(t.ids.farmCash)).toBe(45_000_00);
    await t.ok('transaction.reverse', { sourceType: 'expense', sourceId: exp, date: D, reason: 'entered twice' });
    expect(t.cashBal(t.ids.farmCash)).toBe(50_000_00);
    expect(await t.err('transaction.reverse', { sourceType: 'expense', sourceId: exp, date: D, reason: 'again' })).toBe('ALREADY_REVERSED');

    const p = await t.ok('purchase.create', {
      id: id(), partyId: v, date: D, lines: [{ type: 'expense', categoryId: t.ids.cat('farm', 'Transport'), amountCents: 1_000_00 }],
      payments: [{ id: id(), method: 'cash', amountCents: 1_000_00, moneyAccountId: t.ids.farmCash }],
    });
    expect(await t.err('transaction.reverse', { sourceType: 'purchase', sourceId: p.purchaseId, date: D, reason: 'wrong vendor' })).toBe('DOCUMENT_HAS_SETTLEMENTS');
    await t.ok('transaction.reverse', { sourceType: 'purchase', sourceId: p.purchaseId, date: D, reason: 'wrong vendor', cascadeSettlements: true });
    expect(t.cashBal(t.ids.farmCash)).toBe(50_000_00);
    expect(t.bal('accounts_payable', v)).toBe(0);
    expect(t.trialBalanced()).toBe(true);
  });

  it('cheque received is not cash until cleared; bounce restores the receivable', async () => {
    const t = await setup();
    const b = await t.buyer();
    const bank = id();
    await t.ok('money.account.create', { id: bank, kind: 'bank', name: 'BOC current', businessUnitId: t.ids.farm });
    await t.ok('stock.adjust', { id: id(), date: D, itemId: t.ids.eggs, kind: 'opening', quantityMilli: 200_000, unitCostCents: 30_00, reason: 'count' });
    const sale = await t.ok('sale.create', { id: id(), partyId: b, date: D, lines: [{ type: 'inventory', itemId: t.ids.eggs, quantityMilli: 100_000, priceBasis: 'per_unit', unitPriceCents: 50_00 }] });
    const cheque = (no: string) => ({
      id: id(), direction: 'in' as const, partyId: b, date: D, method: 'cheque' as const, amountCents: 5_000_00,
      cheque: { chequeNo: no, bankName: 'BOC', chequeDate: D },
      allocations: [{ documentType: 'sale' as const, documentId: sale.saleId, amountCents: 5_000_00 }],
    });
    const c1 = await t.ok('settlement.create', cheque('100001'));
    expect(t.bal('accounts_receivable', b)).toBe(0);
    expect(t.cashBal(bank)).toBe(0);
    expect(t.bal('cheques_in_hand')).toBe(5_000_00);

    await t.ok('cheque.status', { chequeId: c1.chequeId, toStatus: 'deposited', date: D, moneyAccountId: bank });
    await t.ok('cheque.status', { chequeId: c1.chequeId, toStatus: 'bounced', date: D, notes: 'insufficient funds' });
    expect(t.bal('accounts_receivable', b)).toBe(5_000_00);
    expect(t.bal('cheques_in_hand')).toBe(0);
    expect(await t.err('cheque.status', { chequeId: c1.chequeId, toStatus: 'cleared', date: D, moneyAccountId: bank })).toBe('INVALID_CHEQUE_TRANSITION');

    // replacement cheque (allocation is free again because the bounced settlement was reversed)
    const c2 = await t.ok('settlement.create', cheque('100002'));
    await t.ok('cheque.status', { chequeId: c2.chequeId, toStatus: 'cleared', date: D, moneyAccountId: bank });
    expect(t.cashBal(bank)).toBe(5_000_00);
    expect(t.bal('accounts_receivable', b)).toBe(0);
    expect(t.trialBalanced()).toBe(true);
  });

  it('cash<->bank transfer is neither income nor expense; cash cannot go negative', async () => {
    const t = await setup();
    const bank = id();
    await t.ok('money.account.create', { id: bank, kind: 'bank', name: 'Bank', openingBalanceCents: 10_000_00, openingDate: D });
    await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.farmCash, amountCents: 3_000_00 });
    expect(await t.err('money.transfer', { id: id(), date: D, fromAccountId: t.ids.farmCash, toAccountId: bank, amountCents: 4_000_00 })).toBe('INSUFFICIENT_CASH');
    await t.ok('money.transfer', { id: id(), date: D, fromAccountId: t.ids.farmCash, toAccountId: bank, amountCents: 2_000_00 });
    expect(t.cashBal(bank)).toBe(12_000_00);
    const pl = t.db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE a.type IN ('income','expense')`);
    expect(pl.n).toBe(0);
  });

  it('household expense stays out of farm P&L; shared expense splits by cost centre', async () => {
    const t = await setup();
    await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.homeCash, amountCents: 20_000_00 });
    await t.ok('expense.create', { id: id(), date: D, categoryId: t.ids.cat('household', 'School fees'), amountCents: 7_000_00, moneyAccountId: t.ids.homeCash });
    await t.ok('expense.create', {
      id: id(), date: D, categoryId: t.ids.cat('shared', 'Shared utilities'), amountCents: 3_001_00, moneyAccountId: t.ids.homeCash,
      allocations: [{ businessUnitId: t.ids.farm, amountCents: 2_000_00 }, { businessUnitId: t.ids.home, amountCents: 1_001_00 }],
    });
    const byBu = t.db.q<{ bu: string; e: number }>(
      `SELECT l.business_unit_id AS bu, SUM(l.debit_cents - l.credit_cents) AS e FROM journal_lines l JOIN accounts a ON a.id = l.account_id
        WHERE a.type = 'expense' GROUP BY l.business_unit_id`,
    );
    expect(byBu.find((r) => r.bu === t.ids.farm)?.e).toBe(2_000_00);
    expect(byBu.find((r) => r.bu === t.ids.home)?.e).toBe(8_001_00);
  });

  it('salary accrual split farm/household, partial payment and advance', async () => {
    const t = await setup();
    const w = id();
    await t.ok('worker.create', {
      id: w, name: 'Sunil', payType: 'monthly', payRateCents: 40_000_00, startDate: '2026-01-01',
      assignments: [{ businessUnitId: t.ids.farm, shareBp: 7500 }, { businessUnitId: t.ids.home, shareBp: 2500 }],
    });
    await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.farmCash, amountCents: 100_000_00 });
    const s = await t.ok('salary.accrue', { id: id(), workerId: w, periodStart: '2026-10-01', periodEnd: '2026-10-31', grossCents: 40_000_00 });
    expect(s.split.map((x: any) => x.amountCents).sort()).toEqual([10_000_00, 30_000_00]);
    await t.ok('settlement.create', {
      id: id(), direction: 'out', workerId: w, date: D, method: 'cash', amountCents: 25_000_00, moneyAccountId: t.ids.farmCash,
      allocations: [{ documentType: 'salary', documentId: s.salaryId, amountCents: 25_000_00 }],
    });
    const payable = () =>
      t.db.one<{ b: number }>(`SELECT SUM(credit_cents - debit_cents) AS b FROM journal_lines WHERE worker_id = ? AND account_id = ?`, w, t.acct('salaries_payable')).b;
    expect(payable()).toBe(15_000_00);
    // advance (no allocation) beyond what is owed
    await t.ok('settlement.create', { id: id(), direction: 'out', workerId: w, date: D, method: 'cash', amountCents: 20_000_00, moneyAccountId: t.ids.farmCash });
    expect(payable()).toBe(-5_000_00);
  });

  it('permissions: staff cannot post sales or reversals', async () => {
    const t = await setup();
    const staff = { ...t.actor, permissions: new Set(['mortality.record', 'feed.record', 'poultry.read']) };
    expect(await t.err('transaction.reverse', { sourceType: 'expense', sourceId: id(), date: D, reason: 'nope' }, staff)).toBe('FORBIDDEN');
    expect(await t.err('expense.create', { id: id(), date: D, categoryId: t.ids.cat('household', 'Rent'), amountCents: 100, moneyAccountId: t.ids.homeCash }, staff)).toBe('FORBIDDEN');
  });
});
