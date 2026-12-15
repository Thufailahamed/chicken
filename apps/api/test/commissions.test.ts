import { describe, expect, it } from 'vitest';
import { uuidv7 } from '@farm/shared';
import { commissionAgentDetail, commissionAgents } from '../src/queries/lists';
import { commissionsReport } from '../src/queries/reports';
import { D, setup } from './helpers';

describe('commission and intermediary management', () => {
  it('handles seller-paid commission on sale (LKR 14,000 sale, LKR 50 commission)', async () => {
    const { db, ok, bal, trialBalanced, buyer, ids } = await setup();
    const b = await buyer('Wholesale Buyer');
    const agentId = uuidv7();
    await ok('commission.agent.create', {
      id: agentId,
      name: 'Broker Kamal',
      phone: '+94771112233',
      defaultCalcMethod: 'fixed_tx',
      defaultRateCents: 5_000,
      defaultPayer: 'seller',
    });

    // Seed egg stock: 1,000 eggs @ 10 LKR = 10,000 LKR
    const v = await (async () => {
      const id = uuidv7();
      await ok('party.create', { id, name: 'Egg Supplier', roles: ['vendor'] });
      return id;
    })();
    await ok('purchase.create', {
      id: uuidv7(),
      partyId: v,
      date: D,
      lines: [{ type: 'inventory', itemId: ids.eggs, quantityMilli: 1_000_000, unitPriceCents: 1_000 }],
    });

    // Sell 1,000 eggs @ 14 LKR = 14,000 LKR (1,400,000 cents) with LKR 50 (5,000 cents) seller-paid commission
    const saleRes = await ok('sale.create', {
      id: uuidv7(),
      partyId: b,
      date: D,
      lines: [{ type: 'inventory', itemId: ids.eggs, quantityMilli: 1_000_000, priceBasis: 'per_unit', unitPriceCents: 1_400 }],
      commission: { agentId, calcMethod: 'fixed_tx', rateCents: 5_000, payer: 'seller' },
    });

    expect(saleRes.totalCents).toBe(1_400_000);
    expect(saleRes.commission.commissionCents).toBe(5_000);
    expect(bal('accounts_receivable', b)).toBe(1_400_000);
    expect(bal('commission_expense')).toBe(5_000);
    expect(-bal('commission_payable')).toBe(5_000);
    expect(trialBalanced()).toBe(true);

    const rep = await commissionsReport(db, db.one<{ id: string }>('SELECT id FROM organizations').id, D, D);
    expect(rep.grossSalesCents).toBe(1_400_000);
    expect(rep.sellerPaidCommissionCents).toBe(5_000);
    expect(rep.netRevenueCents).toBe(1_395_000);
    expect(rep.totalOutstandingCents).toBe(5_000);
  });

  it('supports buyer-paid, shared, and third-party commission payers', async () => {
    const { ok, bal, trialBalanced, buyer, vendor, ids } = await setup();
    const b = await buyer('Buyer A');
    const tp = await buyer('Sponsor Party');
    const v = await vendor('Supplier');
    await ok('purchase.create', {
      id: uuidv7(),
      partyId: v,
      date: D,
      lines: [{ type: 'inventory', itemId: ids.eggs, quantityMilli: 300_000, unitPriceCents: 1_000 }],
    });

    const agentId = uuidv7();
    await ok('commission.agent.create', { id: agentId, name: 'Broker Nimal' });

    // 1. Buyer-paid percentage (5% of 100,000 = 5,000)
    await ok('sale.create', {
      id: uuidv7(),
      partyId: b,
      date: D,
      lines: [{ type: 'inventory', itemId: ids.eggs, quantityMilli: 100_000, priceBasis: 'per_unit', unitPriceCents: 1_000 }],
      commission: { agentId, calcMethod: 'percent', rateBp: 500, payer: 'buyer' },
    });
    expect(bal('accounts_receivable', b)).toBe(105_000);
    expect(bal('commission_expense')).toBe(0);

    // 2. Shared (60/40 split of 10,000 = 6,000 seller, 4,000 buyer)
    await ok('sale.create', {
      id: uuidv7(),
      partyId: b,
      date: D,
      lines: [{ type: 'inventory', itemId: ids.eggs, quantityMilli: 100_000, priceBasis: 'per_unit', unitPriceCents: 1_000 }],
      commission: { agentId, calcMethod: 'manual', commissionCents: 10_000, payer: 'shared', sellerShareCents: 6_000, buyerShareCents: 4_000 },
    });
    expect(bal('accounts_receivable', b)).toBe(105_000 + 104_000);
    expect(bal('commission_expense')).toBe(6_000);

    // 3. Third-party payer
    await ok('sale.create', {
      id: uuidv7(),
      partyId: b,
      date: D,
      lines: [{ type: 'inventory', itemId: ids.eggs, quantityMilli: 100_000, priceBasis: 'per_unit', unitPriceCents: 1_000 }],
      commission: { agentId, calcMethod: 'fixed_unit', rateCents: 100, payer: 'third_party', thirdPartyId: tp },
    });
    expect(bal('accounts_receivable', tp)).toBe(10_000);
    expect(-bal('commission_payable')).toBe(5_000 + 10_000 + 10_000);
    expect(trialBalanced()).toBe(true);
  });

  it('handles purchase commission, partial payments, adjustments, ledger, and reversal guards', async () => {
    const { db, ok, err, bal, cashBal, trialBalanced, vendor, ids } = await setup();
    const v = await vendor('Hatchery');
    const agentId = uuidv7();
    await ok('commission.agent.create', { id: agentId, name: 'Broker Sunil' });

    await ok('owner.capital', { id: uuidv7(), date: D, kind: 'contribution', moneyAccountId: ids.farmCash, amountCents: 100_000 });

    // Chick purchase with vendor-borne (seller) commission of 10,000 cents
    const purId = uuidv7();
    const purRes = await ok('purchase.create', {
      id: purId,
      partyId: v,
      date: D,
      lines: [{ type: 'chicks', quantity: 100, unitPriceCents: 1_000, batch: { id: uuidv7() } }],
      commission: { agentId, calcMethod: 'fixed_tx', rateCents: 10_000, payer: 'seller' },
    });
    const comId = purRes.commission.commissionId as string;
    expect(-bal('accounts_payable', v)).toBe(90_000); // 100,000 - 10,000 seller-borne commission

    // Partial payment of 4,000 cents
    const payId = uuidv7();
    await ok('commission.pay', {
      id: payId,
      agentId,
      date: D,
      method: 'cash',
      moneyAccountId: ids.farmCash,
      amountCents: 4_000,
      allocations: [{ commissionId: comId, amountCents: 4_000 }],
    });
    expect(cashBal(ids.farmCash)).toBe(96_000);
    expect(-bal('commission_payable')).toBe(6_000);

    // Adjustment +1,000 cents
    await ok('commission.adjust', { id: uuidv7(), agentId, date: D, amountCents: 1_000, payer: 'seller', notes: 'Bonus' });
    expect(-bal('commission_payable')).toBe(7_000);

    // Reversing commission while payment is allocated must fail
    expect(await err('transaction.reverse', { sourceType: 'commission', sourceId: comId, date: D, reason: 'Test' })).toBe('DOCUMENT_HAS_SETTLEMENTS');

    // Reverse payment first, then reverse purchase (cascades to commission!)
    await ok('transaction.reverse', { sourceType: 'commission_payment', sourceId: payId, date: D, reason: 'Undo payout' });
    await ok('transaction.reverse', { sourceType: 'purchase', sourceId: purId, date: D, reason: 'Undo purchase' });
    expect(-bal('commission_payable')).toBe(1_000); // only the adjustment remains
    expect(trialBalanced()).toBe(true);

    const orgId = db.one<{ id: string }>('SELECT id FROM organizations').id;
    const list = await commissionAgents(db, orgId);
    expect((list[0] as { outstanding_cents: number }).outstanding_cents).toBe(1_000);
    const detail = await commissionAgentDetail(db, orgId, agentId);
    expect(detail!.ledger.length).toBe(1);
    expect(detail!.outstandingCents).toBe(1_000);
  });
});
