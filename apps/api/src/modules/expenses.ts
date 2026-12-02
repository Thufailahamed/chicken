import { allocateProportional, type CommandInput } from '@farm/shared';
import type { CommandContext, JournalLineInput } from '../engine/context';
import { forbidden, invalid } from '../lib/errors';
import { getMoneyAccount, getParty } from './common';

type ExpenseInput = CommandInput<'expense.create'>;

/**
 * Farm, household or shared expense. Cost-centre split via allocations (defaults from the category
 * scope). Paid now (cash/bank) or owed to a vendor (Cr AP, settled later and allocated to the expense).
 * Household amounts never enter farm operating profit because they carry the household business unit.
 */
export async function createExpense(ctx: CommandContext, e: ExpenseInput, opts: { recurringId?: string } = {}) {
  const cat = await ctx.mustGet<{ id: string; name: string; scope: 'farm' | 'household' | 'shared'; ledger_account_id: string }>(
    'Expense category',
    'SELECT id, name, scope, ledger_account_id FROM expense_categories WHERE id = ? AND org_id = ? AND is_active = 1',
    e.categoryId,
    ctx.orgId,
  );
  if (!!e.moneyAccountId === !!e.partyId) throw invalid('Give either the paying cash/bank account or the vendor owed');
  const farmBu = await ctx.defaultBu('farm');
  const homeBu = await ctx.defaultBu('household');

  let allocations = e.allocations;
  if (!allocations?.length) {
    if (cat.scope === 'shared') throw invalid('Shared expenses need a farm/household split');
    allocations = [{ businessUnitId: cat.scope === 'household' ? homeBu : farmBu, amountCents: e.amountCents }];
  }
  const sum = allocations.reduce((a, x) => a + x.amountCents, 0);
  if (sum !== e.amountCents) throw invalid(`Cost-centre split (${sum}) must equal the amount (${e.amountCents})`);

  // permission depends on which cost centres are charged
  for (const a of allocations) {
    const bu = await ctx.bu(a.businessUnitId);
    const perm = bu.kind === 'household' ? 'expenses.household' : 'expenses.farm';
    if (!ctx.can(perm)) throw forbidden(perm);
  }

  const refNo = await ctx.ref('EXP');
  const lines: JournalLineInput[] = allocations.map((a) => ({
    accountId: cat.ledger_account_id,
    bu: a.businessUnitId,
    debit: a.amountCents,
    memo: e.description ?? cat.name,
  }));
  if (e.moneyAccountId) {
    const acc = await getMoneyAccount(ctx, e.moneyAccountId);
    lines.push({ accountId: acc.ledger_account_id, bu: acc.business_unit_id, credit: e.amountCents });
  } else {
    await getParty(ctx, e.partyId!, 'vendor');
    lines.push({ account: 'accounts_payable', bu: farmBu, partyId: e.partyId!, credit: e.amountCents });
  }
  if (e.workerId) await ctx.mustGet('Worker', 'SELECT id FROM workers WHERE id = ? AND org_id = ?', e.workerId, ctx.orgId);

  const je = await ctx.journal({ date: e.date, memo: `Expense ${refNo}: ${cat.name}`, sourceType: 'expense', sourceId: e.id, lines });
  ctx.insert('expenses', {
    id: e.id,
    org_id: ctx.orgId,
    ref_no: refNo,
    expense_date: e.date,
    category_id: cat.id,
    description: e.description ?? null,
    total_cents: e.amountCents,
    money_account_id: e.moneyAccountId ?? null,
    party_id: e.partyId ?? null,
    worker_id: e.workerId ?? null,
    person_responsible: e.personResponsible ?? null,
    recurring_id: opts.recurringId ?? null,
    journal_entry_id: je,
    notes: e.notes ?? null,
    created_by: ctx.userId,
    created_at: ctx.now,
  });
  for (const a of allocations)
    ctx.insert('expense_allocations', { id: ctx.newId(), expense_id: e.id, business_unit_id: a.businessUnitId, amount_cents: a.amountCents });
  ctx.audit('expense.create', 'expense', e.id, { refNo, amountCents: e.amountCents, category: cat.name });
  return { expenseId: e.id, refNo };
}

export const expenseCreate = (ctx: CommandContext, e: ExpenseInput) => createExpense(ctx, e);

export async function expenseCategoryCreate(ctx: CommandContext, c: CommandInput<'expense.category.create'>) {
  const prefix = { farm: '54', household: '62', shared: '59' }[c.scope];
  const n = await ctx.first<{ n: number }>(`SELECT COUNT(*) AS n FROM accounts WHERE org_id = ? AND code LIKE ?`, ctx.orgId, `${prefix}%`);
  const accId = ctx.newId();
  const label = `${c.scope === 'household' ? 'Household' : c.scope === 'shared' ? 'Shared' : 'Farm'} - ${c.name}`;
  ctx.insert('accounts', { id: accId, org_id: ctx.orgId, code: `${prefix}${String(100 + (n?.n ?? 0)).padStart(3, '0')}`, name: label, type: 'expense' });
  ctx.insert('expense_categories', { id: c.id, org_id: ctx.orgId, name: c.name, scope: c.scope, ledger_account_id: accId });
  ctx.audit('expense.category.create', 'expense_category', c.id, c);
  return { categoryId: c.id };
}

export async function recurringCreate(ctx: CommandContext, r: CommandInput<'recurring.create'>) {
  const total = r.split.reduce((a, s) => a + s.shareBp, 0);
  if (total !== 10000) throw invalid('Split shares must total 100%');
  await ctx.mustGet('Expense category', 'SELECT id FROM expense_categories WHERE id = ? AND org_id = ?', r.categoryId, ctx.orgId);
  ctx.insert('recurring_expenses', {
    id: r.id, org_id: ctx.orgId, category_id: r.categoryId, description: r.description, amount_cents: r.amountCents,
    frequency: r.frequency, next_due_date: r.nextDueDate, split_json: JSON.stringify(r.split), created_at: ctx.now,
  });
  ctx.audit('recurring.create', 'recurring_expense', r.id, r);
  return { recurringId: r.id };
}

// ============================================================================ workers & salaries
function checkShares(assignments: { shareBp: number }[]) {
  if (assignments.reduce((a, s) => a + s.shareBp, 0) !== 10000) throw invalid('Cost-centre shares must total 100%');
}

export async function workerCreate(ctx: CommandContext, w: CommandInput<'worker.create'>) {
  checkShares(w.assignments);
  ctx.insert('workers', {
    id: w.id, org_id: ctx.orgId, name: w.name, phone: w.phone ?? null, address: w.address ?? null, role_title: w.roleTitle ?? null,
    start_date: w.startDate ?? null, pay_type: w.payType, pay_rate_cents: w.payRateCents, notes: w.notes ?? null,
    created_at: ctx.now, updated_at: ctx.now,
  });
  const from = w.startDate ?? ctx.now.slice(0, 10);
  for (const a of w.assignments) {
    await ctx.bu(a.businessUnitId);
    ctx.insert('worker_assignments', { id: ctx.newId(), worker_id: w.id, business_unit_id: a.businessUnitId, share_bp: a.shareBp, effective_from: from });
  }
  ctx.audit('worker.create', 'worker', w.id, w);
  return { workerId: w.id };
}

export async function workerUpdate(ctx: CommandContext, w: CommandInput<'worker.update'>) {
  await ctx.mustGet('Worker', 'SELECT id FROM workers WHERE id = ? AND org_id = ?', w.id, ctx.orgId);
  const sets: string[] = [];
  const vals: unknown[] = [];
  const cols: [keyof typeof w, string][] = [['name', 'name'], ['phone', 'phone'], ['roleTitle', 'role_title'], ['payRateCents', 'pay_rate_cents'], ['status', 'status'], ['notes', 'notes']];
  for (const [k, col] of cols) if (w[k] !== undefined) (sets.push(`${col} = ?`), vals.push(w[k]));
  if (sets.length) ctx.add(`UPDATE workers SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...vals, ctx.now, w.id);
  if (w.assignments) {
    checkShares(w.assignments);
    const from = w.assignmentsEffectiveFrom ?? ctx.now.slice(0, 10);
    // same-day edits replace that day's split; earlier splits stay as history
    ctx.add('DELETE FROM worker_assignments WHERE worker_id = ? AND effective_from = ?', w.id, from);
    for (const a of w.assignments) {
      await ctx.bu(a.businessUnitId);
      ctx.insert('worker_assignments', { id: ctx.newId(), worker_id: w.id, business_unit_id: a.businessUnitId, share_bp: a.shareBp, effective_from: from });
    }
  }
  ctx.audit('worker.update', 'worker', w.id, w);
  return { workerId: w.id };
}

/** Accrues salary for a period: Dr salaries expense split by cost centre, Cr salaries payable(worker). */
export async function salaryAccrue(ctx: CommandContext, s: CommandInput<'salary.accrue'>) {
  if (s.periodEnd < s.periodStart) throw invalid('Period end is before start');
  await ctx.mustGet('Worker', 'SELECT id FROM workers WHERE id = ? AND org_id = ?', s.workerId, ctx.orgId);
  const asg = await ctx.all<{ business_unit_id: string; share_bp: number; kind: string }>(
    `SELECT a.business_unit_id, a.share_bp, b.kind FROM worker_assignments a JOIN business_units b ON b.id = a.business_unit_id
      WHERE a.worker_id = ? AND a.effective_from = (SELECT MAX(effective_from) FROM worker_assignments WHERE worker_id = ? AND effective_from <= ?)
      ORDER BY a.business_unit_id`,
    s.workerId,
    s.workerId,
    s.periodEnd,
  );
  if (!asg.length) throw invalid('Worker has no cost-centre assignment for this period');
  const parts = allocateProportional(s.grossCents, asg.map((a) => a.share_bp));
  const hhCat = await ctx.first<{ ledger_account_id: string }>(
    `SELECT ledger_account_id FROM expense_categories WHERE org_id = ? AND scope = 'household' AND name = 'Salaries'`,
    ctx.orgId,
  );
  const refNo = await ctx.ref('SAL');
  const lines: JournalLineInput[] = asg.map((a, i) =>
    a.kind === 'household' && hhCat
      ? { accountId: hhCat.ledger_account_id, bu: a.business_unit_id, debit: parts[i]!, workerId: s.workerId }
      : { account: 'salaries_expense', bu: a.business_unit_id, debit: parts[i]!, workerId: s.workerId },
  );
  lines.push({ account: 'salaries_payable', bu: await ctx.defaultBu('farm'), workerId: s.workerId, credit: s.grossCents });
  const je = await ctx.journal({ date: s.periodEnd, memo: `Salary ${refNo} ${s.periodStart}..${s.periodEnd}`, sourceType: 'salary', sourceId: s.id, lines });
  ctx.insert('salary_records', {
    id: s.id, org_id: ctx.orgId, ref_no: refNo, worker_id: s.workerId, period_start: s.periodStart, period_end: s.periodEnd,
    gross_cents: s.grossCents, journal_entry_id: je, notes: s.notes ?? null, created_by: ctx.userId, created_at: ctx.now,
  });
  ctx.audit('salary.accrue', 'salary', s.id, { refNo, grossCents: s.grossCents });
  return { salaryId: s.id, refNo, split: asg.map((a, i) => ({ businessUnitId: a.business_unit_id, amountCents: parts[i] })) };
}

const nextDue = (date: string, f: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  if (f === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + ({ monthly: 1, quarterly: 3, yearly: 12 } as Record<string, number>)[f]!);
  return d.toISOString().slice(0, 10);
};

/** Posts the due occurrence of a recurring expense (split by its stored shares) and advances the due date. */
export async function recurringPost(ctx: CommandContext, r: CommandInput<'recurring.post'>) {
  const rec = await ctx.mustGet<{ id: string; category_id: string; description: string; amount_cents: number; frequency: string; next_due_date: string; split_json: string; is_active: number }>(
    'Recurring expense',
    'SELECT * FROM recurring_expenses WHERE id = ? AND org_id = ?',
    r.recurringId,
    ctx.orgId,
  );
  if (!rec.is_active) throw invalid('This recurring expense is paused');
  const amount = r.amountCents ?? rec.amount_cents;
  const split = JSON.parse(rec.split_json) as { businessUnitId: string; shareBp: number }[];
  const parts = allocateProportional(amount, split.map((s) => s.shareBp));
  const res = await createExpense(ctx, {
    id: r.expenseId,
    date: r.date,
    categoryId: rec.category_id,
    description: `${rec.description} (due ${rec.next_due_date})`,
    amountCents: amount,
    moneyAccountId: r.moneyAccountId,
    allocations: split.map((s, i) => ({ businessUnitId: s.businessUnitId, amountCents: parts[i]! })).filter((a) => a.amountCents > 0),
  }, { recurringId: rec.id });
  ctx.add('UPDATE recurring_expenses SET next_due_date = ? WHERE id = ?', nextDue(rec.next_due_date, rec.frequency), rec.id);
  return { ...res, nextDueDate: nextDue(rec.next_due_date, rec.frequency) };
}

export async function recurringUpdate(ctx: CommandContext, r: CommandInput<'recurring.update'>) {
  await ctx.mustGet('Recurring expense', 'SELECT id FROM recurring_expenses WHERE id = ? AND org_id = ?', r.recurringId, ctx.orgId);
  ctx.add('UPDATE recurring_expenses SET is_active = ? WHERE id = ?', r.isActive ? 1 : 0, r.recurringId);
  ctx.audit('recurring.update', 'recurring_expense', r.recurringId, r);
  return { recurringId: r.recurringId, isActive: r.isActive };
}
