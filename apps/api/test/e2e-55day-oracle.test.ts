import { describe, expect, it } from 'vitest';
import * as L from '../src/queries/lists';
import * as R from '../src/queries/reports';
import { id, setup } from './helpers';

const day = (offset: number) => {
  const base = new Date('2026-12-26T00:00:00Z');
  base.setUTCDate(base.getUTCDate() + offset);
  return base.toISOString().slice(0, 10);
};

describe('ChatGPT 55-day E2E business simulation (D-55 to D0)', () => {
  it('reconciles purchases, cages, mortality, feed, processing, sales, barter, cheques, home/farm, workers & reports', async () => {
    const t = await setup();
    const org = t.actor.orgId;

    // Seed opening balances: Cash 200,000, Bank 100,000
    const bankId = id();
    await t.ok('money.account.create', { id: bankId, name: 'Main Bank', kind: 'bank', businessUnitId: t.ids.farm, openingBalanceCents: 100_000_00, openingDate: day(-56) });
    await t.ok('owner.capital', { id: id(), date: day(-56), kind: 'contribution', moneyAccountId: t.ids.farmCash, amountCents: 200_000_00 });

    // Parties: V1, V2, X1 (both), B1-B5
    const v1 = id(), v2 = id(), x1 = id();
    const b1 = id(), b2 = id(), b3 = id(), b4 = id(), b5 = id();
    await t.ok('party.create', { id: v1, name: 'V1 Chick & Egg Supply', roles: ['vendor'] });
    await t.ok('party.create', { id: v2, name: 'V2 Farm Feed Supply', roles: ['vendor'] });
    await t.ok('party.create', { id: x1, name: 'X1 Mixed Farm Trading', roles: ['buyer', 'vendor'] });
    for (const [bid, name] of [[b1, 'B1 Cash'], [b2, 'B2 Credit'], [b3, 'B3 Grocery'], [b4, 'B4 Cheque'], [b5, 'B5 Mixed']] as const) {
      await t.ok('party.create', { id: bid, name, roles: ['buyer'] });
    }

    // Items: Feed, Medicine, Groceries
    const feed = await t.feedItem();
    const med = id(), groc = id();
    await t.ok('inventory.item.create', { id: med, name: 'Medicine Lot', itemClass: 'medicine', unit: 'lot' });
    await t.ok('inventory.item.create', { id: groc, name: 'Groceries', itemClass: 'other', unit: 'lot' });

    // Workers: W1 (Farm 10,000), W2 (Home 12,000)
    const w1 = id(), w2 = id();
    await t.ok('worker.create', { id: w1, name: 'W1 Farm', payType: 'monthly', payRateCents: 10_000_00, startDate: day(-56), assignments: [{ businessUnitId: t.ids.farm, shareBp: 10_000 }] });
    await t.ok('worker.create', { id: w2, name: 'W2 Home', payType: 'monthly', payRateCents: 12_000_00, startDate: day(-56), assignments: [{ businessUnitId: t.ids.home, shareBp: 10_000 }] });

    // Purchases P01-P07
    const p01 = await t.ok('purchase.create', { id: id(), partyId: v1, date: day(-55), lines: [{ type: 'chicks', quantity: 60, unitPriceCents: 200_00, batch: { id: id(), expectedGrowthDays: 45 } }], payments: [{ id: id(), method: 'cash', amountCents: 12_000_00, moneyAccountId: t.ids.farmCash }] });
    const p02 = await t.ok('purchase.create', { id: id(), partyId: v2, date: day(-51), lines: [{ type: 'chicks', quantity: 70, unitPriceCents: 220_00, batch: { id: id(), expectedGrowthDays: 45 } }], payments: [] });
    const p03ChequeId = id();
    const p03 = await t.ok('purchase.create', { id: id(), partyId: x1, date: day(-45), lines: [{ type: 'chicks', quantity: 50, unitPriceCents: 240_00, batch: { id: id(), expectedGrowthDays: 45 } }], payments: [{ id: p03ChequeId, method: 'cheque', amountCents: 12_000_00, cheque: { chequeNo: 'CHQ-P03', bankName: 'BOC', chequeDate: day(-45), moneyAccountId: bankId } }] });
    const p04 = await t.ok('purchase.create', { id: id(), partyId: v2, date: day(-44), lines: [{ type: 'inventory', itemId: feed, quantityMilli: 200_000, unitPriceCents: 100_00 }], payments: [{ id: id(), method: 'cash', amountCents: 8_000_00, moneyAccountId: t.ids.farmCash }] });
    const p05 = await t.ok('purchase.create', { id: id(), partyId: v1, date: day(-41), lines: [{ type: 'inventory', itemId: t.ids.eggs, quantityMilli: 300_000, unitPriceCents: 30_00 }], payments: [] });
    // P06: 30 eggs @ 30 = 900 full barter with 9 kg feed @ 100
    const p06 = await t.ok('purchase.create', { id: id(), partyId: v1, date: day(-40), lines: [{ type: 'inventory', itemId: t.ids.eggs, quantityMilli: 30_000, unitPriceCents: 30_00 }], payments: [] });
    await t.ok('settlement.create', { id: id(), direction: 'out', partyId: v1, date: day(-40), method: 'barter', amountCents: 900_00, barter: { itemId: feed, quantityMilli: 9_000, valuation: 'agreed', destination: 'farm_inventory' }, allocations: [{ documentType: 'purchase', documentId: p06.purchaseId, amountCents: 900_00 }] });
    // P07: Medicine 4,000 (1,000 cash + 3,000 cheque pending)
    const p07ChqSetId = id();
    const p07 = await t.ok('purchase.create', { id: id(), partyId: x1, date: day(-38), lines: [{ type: 'inventory', itemId: med, quantityMilli: 1_000, unitPriceCents: 4_000_00 }], payments: [{ id: id(), method: 'cash', amountCents: 1_000_00, moneyAccountId: t.ids.farmCash }, { id: p07ChqSetId, method: 'cheque', amountCents: 3_000_00, cheque: { chequeNo: 'CHQ-P07', bankName: 'BOC', chequeDate: day(-38), moneyAccountId: bankId } }] });

    // Vendor settlements VP01-VP08
    await t.ok('settlement.create', { id: id(), direction: 'out', partyId: v2, date: day(-35), method: 'cash', amountCents: 5_400_00, moneyAccountId: t.ids.farmCash, allocations: [{ documentType: 'purchase', documentId: p02.purchaseId, amountCents: 5_400_00 }] });
    await t.ok('settlement.create', { id: id(), direction: 'out', partyId: v1, date: day(-34), method: 'barter', amountCents: 3_000_00, barter: { itemId: feed, quantityMilli: 30_000, valuation: 'agreed', destination: 'farm_inventory' }, allocations: [{ documentType: 'purchase', documentId: p05.purchaseId, amountCents: 3_000_00 }] });
    await t.ok('settlement.create', { id: id(), direction: 'out', partyId: v2, date: day(-33), method: 'barter', amountCents: 2_000_00, barter: { itemId: t.ids.eggs, quantityMilli: 50_000, valuation: 'agreed', destination: 'farm_inventory' }, allocations: [{ documentType: 'purchase', documentId: p04.purchaseId, amountCents: 2_000_00 }] });

    // Clear P03 cheque (12,000), bounce P07 cheque (3,000) then pay 3,000 cash
    const cheques = (await L.cheques(t.db, org)) as any[];
    const chqP03 = cheques.find((c: any) => c.cheque_no === 'CHQ-P03');
    const chqP07 = cheques.find((c: any) => c.cheque_no === 'CHQ-P07');
    await t.ok('cheque.status', { chequeId: chqP03.id, toStatus: 'cleared', date: day(-32), moneyAccountId: bankId });
    await t.ok('cheque.status', { chequeId: chqP07.id, toStatus: 'bounced', date: day(-31), notes: 'Insufficient funds' });
    await t.ok('settlement.create', { id: id(), direction: 'out', partyId: x1, date: day(-30), method: 'cash', amountCents: 3_000_00, moneyAccountId: t.ids.farmCash, allocations: [{ documentType: 'purchase', documentId: p07.purchaseId, amountCents: 3_000_00 }] });
    await t.ok('settlement.create', { id: id(), direction: 'out', partyId: v1, date: day(-29), method: 'cash', amountCents: 6_000_00, moneyAccountId: t.ids.farmCash, allocations: [{ documentType: 'purchase', documentId: p05.purchaseId, amountCents: 6_000_00 }] });
    await t.ok('settlement.create', { id: id(), direction: 'out', partyId: v2, date: day(-25), method: 'bank', amountCents: 10_000_00, moneyAccountId: bankId, allocations: [{ documentType: 'purchase', documentId: p02.purchaseId, amountCents: 5_000_00 }, { documentType: 'purchase', documentId: p04.purchaseId, amountCents: 5_000_00 }] });

    // Cages & Transfers: A=60->C1, B=70->C2, C=50->C3; transfer 10 A C1->C2
    const [c1, c2, c3] = t.ids.cages as [string, string, string];
    const bA = p01.batchIds[0]!, bB = p02.batchIds[0]!, bC = p03.batchIds[0]!;
    await t.allocate(bA, c1, 60);
    await t.allocate(bB, c2, 70);
    await t.allocate(bC, c3, 50);
    await t.ok('birds.transfer', { id: id(), date: day(-42), batchId: bA, fromCageId: c1, toCageId: c2, quantity: 10 });

    // Mortality: 3 A in C1, 2 B in C2, 5 unknown in C2 confirmed 2 A + 3 B
    await t.ok('mortality.record', { id: id(), date: day(-35), cageId: c1, batchId: bA, quantity: 3 });
    await t.ok('mortality.record', { id: id(), date: day(-34), cageId: c2, batchId: bB, quantity: 2 });
    await t.ok('mortality.record', { id: id(), date: day(-33), cageId: c2, quantity: 5, costingMethod: 'manual', allocations: [{ batchId: bA, quantity: 2 }, { batchId: bB, quantity: 3 }] });

    // Feed 30kg each (90kg total) & Medicine 1 lot & Farm transport 1,500
    await t.ok('feed.record', { id: id(), date: day(-30), cageId: c1, itemId: feed, quantityMilli: 30_000, allocation: { method: 'manual', manual: [{ batchId: bA, quantityMilli: 30_000 }] } });
    await t.ok('feed.record', { id: id(), date: day(-20), cageId: c2, itemId: feed, quantityMilli: 30_000, allocation: { method: 'manual', manual: [{ batchId: bB, quantityMilli: 30_000 }] } });
    await t.ok('feed.record', { id: id(), date: day(-10), cageId: c3, itemId: feed, quantityMilli: 30_000, allocation: { method: 'manual', manual: [{ batchId: bC, quantityMilli: 30_000 }] } });
    await t.ok('stock.consume', { id: id(), date: day(-28), itemId: med, quantityMilli: 1_000, kind: 'farm_consumption', fromBusinessUnitId: t.ids.farm });
    await t.ok('expense.create', { id: id(), date: day(0), categoryId: t.ids.cat('farm', 'Transport'), amountCents: 1_500_00, moneyAccountId: t.ids.farmCash });

    // Processing PR01-PR03: 90 birds, 180kg live -> 128kg dressed
    await t.ok('processing.record', { id: id(), date: day(-2), outputItemId: t.ids.dressed, totalDressedWeightG: 56_000, processingCostCents: 0, sources: [{ cageId: c1, batchId: bA, quantity: 40, liveWeightG: 80_000 }] });
    await t.ok('processing.record', { id: id(), date: day(-2), outputItemId: t.ids.dressed, totalDressedWeightG: 42_000, processingCostCents: 0, sources: [{ cageId: c2, batchId: bB, quantity: 30, liveWeightG: 60_000 }] });
    await t.ok('processing.record', { id: id(), date: day(-1), outputItemId: t.ids.dressed, totalDressedWeightG: 30_000, processingCostCents: 0, sources: [{ cageId: c3, batchId: bC, quantity: 20, liveWeightG: 40_000 }] });

    // Sales S01-S12 & Home use H01
    await t.ok('sale.create', { id: id(), partyId: b1, date: day(-2), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 20_000, priceBasis: 'per_kg', unitPriceCents: 1_200_00 }], payments: [{ id: id(), method: 'cash', amountCents: 24_000_00, moneyAccountId: t.ids.farmCash }] });
    const s02 = await t.ok('sale.create', { id: id(), partyId: b2, date: day(-2), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 15_000, priceBasis: 'per_kg', unitPriceCents: 1_200_00 }], payments: [] });
    await t.ok('sale.create', { id: id(), partyId: b3, date: day(-2), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 10_000, priceBasis: 'per_kg', unitPriceCents: 1_200_00 }], payments: [{ id: id(), method: 'barter', amountCents: 12_000_00, barter: { itemId: groc, quantityMilli: 1_000, valuation: 'agreed', destination: 'household_expense', expenseCategoryId: t.ids.cat('household', 'Groceries') } }] });
    const s04 = await t.ok('sale.create', { id: id(), partyId: x1, date: day(-2), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 20_000, priceBasis: 'per_kg', unitPriceCents: 1_200_00 }], payments: [{ id: id(), method: 'cash', amountCents: 9_000_00, moneyAccountId: t.ids.farmCash }] });
    await t.ok('sale.create', { id: id(), partyId: b4, date: day(-2), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 15_000, priceBasis: 'per_kg', unitPriceCents: 1_200_00 }], payments: [{ id: id(), method: 'cheque', amountCents: 18_000_00, cheque: { chequeNo: 'CHQ-S05', bankName: 'BOC', chequeDate: day(-2) } }] });
    const s06 = await t.ok('sale.create', { id: id(), partyId: b5, date: day(-2), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 18_000, priceBasis: 'per_kg', unitPriceCents: 1_200_00 }], payments: [{ id: id(), method: 'cash', amountCents: 6_600_00, moneyAccountId: t.ids.farmCash }, { id: id(), method: 'cheque', amountCents: 15_000_00, cheque: { chequeNo: 'CHQ-S06', bankName: 'BOC', chequeDate: day(-2) } }] });
    await t.ok('sale.create', { id: id(), partyId: b3, date: day(-1), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 10_000, priceBasis: 'per_kg', unitPriceCents: 1_300_00 }], payments: [{ id: id(), method: 'cash', amountCents: 5_000_00, moneyAccountId: t.ids.farmCash }, { id: id(), method: 'barter', amountCents: 8_000_00, barter: { itemId: groc, quantityMilli: 1_000, valuation: 'agreed', destination: 'household_expense', expenseCategoryId: t.ids.cat('household', 'Groceries') } }] });
    const s08 = await t.ok('sale.create', { id: id(), partyId: b2, date: day(-1), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 8_000, priceBasis: 'per_kg', unitPriceCents: 1_300_00 }], payments: [] });
    await t.ok('sale.create', { id: id(), partyId: b1, date: day(-1), lines: [{ type: 'inventory', itemId: t.ids.dressed, quantityMilli: 12_000, priceBasis: 'per_kg', unitPriceCents: 1_300_00 }], payments: [{ id: id(), method: 'bank', amountCents: 15_600_00, moneyAccountId: bankId }] });
    await t.ok('sale.create', { id: id(), partyId: b2, date: day(-1), lines: [{ type: 'live_chicken', batchId: bC, cageId: c3, headCount: 10, priceBasis: 'per_unit', unitPriceCents: 2_000_00 }], payments: [] });
    await t.ok('sale.create', { id: id(), partyId: b1, date: day(-1), lines: [{ type: 'inventory', itemId: t.ids.eggs, quantityMilli: 150_000, priceBasis: 'per_unit', unitPriceCents: 40_00 }], payments: [{ id: id(), method: 'cash', amountCents: 6_000_00, moneyAccountId: t.ids.farmCash }] });
    await t.ok('sale.create', { id: id(), partyId: b2, date: day(-1), lines: [{ type: 'inventory', itemId: feed, quantityMilli: 40_000, priceBasis: 'per_unit', unitPriceCents: 150_00 }], payments: [] });
    await t.ok('stock.consume', { id: id(), date: day(-1), itemId: t.ids.eggs, quantityMilli: 30_000, kind: 'home_consumption', fromBusinessUnitId: t.ids.farm });

    // Collections & Cheques BC01-BC05 on D0
    const chqs2 = (await L.cheques(t.db, org)) as any[];
    await t.ok('cheque.status', { chequeId: chqs2.find((c: any) => c.cheque_no === 'CHQ-S05').id, toStatus: 'cleared', date: day(0), moneyAccountId: bankId });
    await t.ok('cheque.status', { chequeId: chqs2.find((c: any) => c.cheque_no === 'CHQ-S06').id, toStatus: 'bounced', date: day(0), notes: 'Bounced' });
    await t.ok('settlement.create', { id: id(), direction: 'in', partyId: b5, date: day(0), method: 'cash', amountCents: 5_000_00, moneyAccountId: t.ids.farmCash, allocations: [{ documentType: 'sale', documentId: s06.saleId, amountCents: 5_000_00 }] });
    await t.ok('settlement.create', { id: id(), direction: 'in', partyId: b2, date: day(0), method: 'bank', amountCents: 16_000_00, moneyAccountId: bankId, allocations: [{ documentType: 'sale', documentId: s02.saleId, amountCents: 10_000_00 }, { documentType: 'sale', documentId: s08.saleId, amountCents: 6_000_00 }] });
    await t.ok('settlement.create', { id: id(), direction: 'in', partyId: x1, date: day(0), method: 'bank', amountCents: 5_000_00, moneyAccountId: bankId, allocations: [{ documentType: 'sale', documentId: s04.saleId, amountCents: 5_000_00 }] });

    // Home expenses H02-H08 & Workers W1, W2 & Internal Transfer 15,000 cash -> bank
    await t.ok('expense.create', { id: id(), date: day(0), categoryId: t.ids.cat('household', 'Groceries'), amountCents: 4_500_00, moneyAccountId: t.ids.farmCash });
    await t.ok('expense.create', { id: id(), date: day(0), categoryId: t.ids.cat('household', 'Electricity'), amountCents: 3_500_00, moneyAccountId: bankId });
    await t.ok('expense.create', { id: id(), date: day(0), categoryId: t.ids.cat('household', 'Water'), amountCents: 1_200_00, moneyAccountId: t.ids.farmCash });
    await t.ok('expense.create', { id: id(), date: day(0), categoryId: t.ids.cat('household', 'Fuel'), amountCents: 1_800_00, moneyAccountId: t.ids.farmCash });
    await t.ok('expense.create', { id: id(), date: day(0), categoryId: t.ids.cat('household', 'Rent'), amountCents: 6_000_00, moneyAccountId: bankId });
    const eduCat = id();
    await t.ok('expense.category.create', { id: eduCat, name: 'Education', scope: 'household' });
    await t.ok('expense.create', { id: id(), date: day(0), categoryId: eduCat, amountCents: 2_000_00, moneyAccountId: t.ids.farmCash });
    const sharedCat = t.db.one<{ id: string }>(`SELECT id FROM expense_categories WHERE scope = 'shared' LIMIT 1`).id;
    await t.ok('expense.create', { id: id(), date: day(0), categoryId: sharedCat, amountCents: 2_000_00, moneyAccountId: bankId, allocations: [{ businessUnitId: t.ids.farm, amountCents: 1_200_00 }, { businessUnitId: t.ids.home, amountCents: 800_00 }] });

    // W1: 10,000 earned, paid 5,000 cash + 5,000 bank
    const salW1 = await t.ok('salary.accrue', { id: id(), workerId: w1, periodStart: day(-30), periodEnd: day(0), grossCents: 10_000_00 });
    await t.ok('settlement.create', { id: id(), direction: 'out', workerId: w1, date: day(0), method: 'cash', amountCents: 5_000_00, moneyAccountId: t.ids.farmCash, allocations: [{ documentType: 'salary', documentId: salW1.salaryId, amountCents: 5_000_00 }] });
    await t.ok('settlement.create', { id: id(), direction: 'out', workerId: w1, date: day(0), method: 'bank', amountCents: 5_000_00, moneyAccountId: bankId, allocations: [{ documentType: 'salary', documentId: salW1.salaryId, amountCents: 5_000_00 }] });

    // W2: 3,000 cash advance, 12,000 earned, 7,000 cash paid (total 10,000 paid, 2,000 due)
    await t.ok('settlement.create', { id: id(), direction: 'out', workerId: w2, date: day(-15), method: 'cash', amountCents: 3_000_00, moneyAccountId: t.ids.farmCash, allocations: [] });
    const salW2 = await t.ok('salary.accrue', { id: id(), workerId: w2, periodStart: day(-30), periodEnd: day(0), grossCents: 12_000_00 });
    await t.ok('settlement.create', { id: id(), direction: 'out', workerId: w2, date: day(0), method: 'cash', amountCents: 7_000_00, moneyAccountId: t.ids.farmCash, allocations: [{ documentType: 'salary', documentId: salW2.salaryId, amountCents: 7_000_00 }] });

    // Internal transfer: 15,000 cash -> bank
    await t.ok('money.transfer', { id: id(), date: day(0), fromAccountId: t.ids.farmCash, toAccountId: bankId, amountCents: 15_000_00 });

    // === ORACLE CHECKPOINTS ===
    // 1. Live birds: 70 total (C1=7, C2=43, C3=20)
    const cages = await L.cages(t.db, org);
    const occ = Object.fromEntries(cages.map((c: any) => [c.code, c.occupancy]));
    expect(occ).toEqual({ C1: 7, C2: 43, C3: 20 });

    // 2. Inventory closing: Dressed=0, Feed=31 kg, Eggs=100
    const invItems = await L.inventoryItems(t.db, org);
    const byId = Object.fromEntries(invItems.map((i: any) => [i.id, i.quantity_milli]));
    expect(byId[t.ids.dressed] ?? 0).toBe(0);
    expect(byId[feed]).toBe(31_000);
    expect(byId[t.ids.eggs]).toBe(100_000);

    // 3. Cash & Bank: Cash = 179,200, Bank = 131,100, Combined = 310,300
    const accts = (await L.moneyAccounts(t.db, org)) as any[];
    const cashBal = accts.find((a: any) => a.id === t.ids.farmCash)!.balance_cents;
    const bankBal = accts.find((a: any) => a.id === bankId)!.balance_cents;
    expect(cashBal).toBe(179_200_00);
    expect(bankBal).toBe(131_100_00);
    expect(cashBal + bankBal).toBe(310_300_00);

    // 4. Buyer AR = 58,400 (B2 38,400; B5 10,000; X1 10,000) & Vendor AP = 10,000 (V2)
    const ar = await R.receivables(t.db, org, day(0));
    const ap = await R.payables(t.db, org, day(0));
    expect(ar.totalCents).toBe(58_400_00);
    expect(ap.totalCents).toBe(10_000_00);

    // 5. Processing weighted yield: 128 / 180 = 7111 bp (71.11%)
    const proc = await R.processingReport(t.db, org, day(-10), day(0));
    const totLive = proc.reduce((s: number, r: any) => s + r.total_live_weight_g, 0);
    const totDressed = proc.reduce((s: number, r: any) => s + r.total_dressed_weight_g, 0);
    expect(totLive).toBe(180_000);
    expect(totDressed).toBe(128_000);
    expect(Math.round((totDressed * 10000) / totLive)).toBe(7111);

    // 6. Home vs Farm separation & Trial balance
    const pl = await R.profitLoss(t.db, org, day(-56), day(0));
    expect(pl.household.totalHouseholdExpenseCents).toBe(52_700_00);
    const tb = await R.trialBalance(t.db, org, day(0));
    expect(tb.totals.debitCents).toBeGreaterThan(0);
    expect(tb.totals.debitCents).toBe(tb.totals.creditCents);
    expect(tb.totals.balanced).toBe(true);
  });
});
