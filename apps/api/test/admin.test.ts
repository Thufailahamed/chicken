import { describe, expect, it } from 'vitest';
import * as L from '../src/queries/lists';
import { D, id, setup } from './helpers';

describe('admin & recurring', () => {
  it('user role change, disable, last-owner and self-lockout guards', async () => {
    const t = await setup();
    const u = id();
    await t.ok('user.create', { id: u, email: 'mgr@test.lk', fullName: 'Manager', password: 'manager-pass-1', roleKey: 'manager' });
    await t.ok('user.update', { userId: u, roleKey: 'accountant' });
    expect(((await L.members(t.db, t.actor.orgId)) as any[]).find((m) => m.user_id === u).role_key).toBe('accountant');
    await t.ok('user.update', { userId: u, status: 'disabled' });
    expect(await t.err('user.update', { userId: t.actor.userId!, roleKey: 'staff' })).toBe('SELF_LOCKOUT');
    // owner 2 demotes owner 1; owner 2 is now the only owner and cannot be disabled
    const o2 = id();
    await t.ok('user.create', { id: o2, email: 'o2@test.lk', fullName: 'Owner 2', password: 'owner-pass-12', roleKey: 'owner' });
    await t.ok('user.update', { userId: t.actor.userId!, roleKey: 'manager' }, { ...t.actor, userId: o2 });
    expect(await t.err('user.update', { userId: o2, status: 'disabled' })).toBe('LAST_OWNER');
    const roles = (await L.roles(t.db, t.actor.orgId)) as any[];
    expect(roles.find((r) => r.key === 'staff').permissions).toContain('mortality.record');
  });

  it('recurring expense posts split by shares and advances due date', async () => {
    const t = await setup();
    const r = id();
    await t.ok('owner.capital', { id: id(), date: D, kind: 'contribution', moneyAccountId: t.ids.homeCash, amountCents: 50_000_00 });
    await t.ok('recurring.create', {
      id: r, categoryId: t.ids.cat('shared', 'Shared utilities'), description: 'Electricity', amountCents: 10_001_00, frequency: 'monthly', nextDueDate: '2026-11-30',
      split: [{ businessUnitId: t.ids.farm, shareBp: 6000 }, { businessUnitId: t.ids.home, shareBp: 4000 }],
    });
    const res = await t.ok('recurring.post', { recurringId: r, expenseId: id(), date: D, moneyAccountId: t.ids.homeCash });
    expect(res.nextDueDate).toBe('2026-12-30');
    const alloc = t.db.q<{ amount_cents: number }>('SELECT amount_cents FROM expense_allocations ORDER BY amount_cents DESC').map((a) => a.amount_cents);
    expect(alloc).toEqual([6_000_60, 4_000_40]);
    const list = (await L.recurring(t.db, t.actor.orgId)) as any[];
    expect(list[0].last_posted).toBe(D);
    await t.ok('recurring.update', { recurringId: r, isActive: false });
    expect(await t.err('recurring.post', { recurringId: r, expenseId: id(), date: D, moneyAccountId: t.ids.homeCash })).toBe('VALIDATION_FAILED');
  });

  it('reversible transactions list hides reversed records and includes bird operations', async () => {
    const t = await setup();
    const v = await t.vendor();
    const { batchId } = await t.buyChicks(v, 10, 100_00);
    const op = await t.allocate(batchId, t.ids.cages[0]!, 10);
    const rows = (await L.reversibleTransactions(t.db, t.actor.orgId, '2026-01-01', '2026-12-31')) as any[];
    expect(rows.map((r) => r.source_type).sort()).toEqual(['bird_operation', 'purchase']);
    expect(rows.find((r) => r.source_type === 'purchase').amount_cents).toBe(1_000_00);
    await t.ok('transaction.reverse', { sourceType: 'bird_operation', sourceId: op.operationId, date: D, reason: 'wrong cage' });
    const after = (await L.reversibleTransactions(t.db, t.actor.orgId, '2026-01-01', '2026-12-31')) as any[];
    expect(after.map((r) => r.source_type)).toEqual(['purchase']);
  });
});

describe('worker split edits', () => {
  it('same-day split change replaces, later accrual uses the new split', async () => {
    const t = await setup();
    const w = id();
    await t.ok('worker.create', { id: w, name: 'Kamal', payType: 'monthly', startDate: '2026-01-01', assignments: [{ businessUnitId: t.ids.farm, shareBp: 10000 }] });
    await t.ok('worker.update', { id: w, assignments: [{ businessUnitId: t.ids.farm, shareBp: 5000 }, { businessUnitId: t.ids.home, shareBp: 5000 }], assignmentsEffectiveFrom: '2026-11-01' });
    await t.ok('worker.update', { id: w, assignments: [{ businessUnitId: t.ids.farm, shareBp: 8000 }, { businessUnitId: t.ids.home, shareBp: 2000 }], assignmentsEffectiveFrom: '2026-11-01' });
    const s = await t.ok('salary.accrue', { id: id(), workerId: w, periodStart: '2026-11-01', periodEnd: '2026-11-30', grossCents: 10_000_00 });
    expect(s.split.map((x: any) => x.amountCents).sort((a: number, b: number) => a - b)).toEqual([2_000_00, 8_000_00]);
    const old = await t.ok('salary.accrue', { id: id(), workerId: w, periodStart: '2026-10-01', periodEnd: '2026-10-31', grossCents: 10_000_00 });
    expect(old.split.map((x: any) => x.amountCents)).toEqual([10_000_00]);
    const [row] = (await (await import('../src/queries/lists')).workers(t.db, t.actor.orgId)) as any[];
    expect(row.farm_share_bp).toBe(8000);
  });
});

describe('reversible list amounts', () => {
  it('shows the document total, not the sum of all journal debits (sale has COGS lines)', async () => {
    const t = await setup();
    const v = await t.vendor();
    const b = await t.buyer();
    const { batchId } = await t.buyChicks(v, 10, 100_00);
    await t.allocate(batchId, t.ids.cages[0]!, 10);
    await t.ok('sale.create', { id: id(), partyId: b, date: D, lines: [{ type: 'live_chicken', batchId, cageId: t.ids.cages[0]!, headCount: 2, priceBasis: 'per_unit', unitPriceCents: 900_00 }] });
    const rows = (await L.reversibleTransactions(t.db, t.actor.orgId, '2026-01-01', '2026-12-31')) as any[];
    expect(rows.find((r) => r.source_type === 'sale').amount_cents).toBe(1_800_00);
  });
});
