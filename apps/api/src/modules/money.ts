import type { CommandInput } from '@farm/shared';
import type { CommandContext } from '../engine/context';
import { invalid, rule } from '../lib/errors';
import { getMoneyAccount, moneyBalance } from './common';

export async function moneyAccountCreate(ctx: CommandContext, a: CommandInput<'money.account.create'>) {
  const bu = a.businessUnitId ? (await ctx.bu(a.businessUnitId)).id : await ctx.defaultBu('farm');
  const prefix = a.kind === 'cash' ? '10' : '11';
  const n = await ctx.first<{ n: number }>(`SELECT COUNT(*) AS n FROM accounts WHERE org_id = ? AND code LIKE ? AND type = 'asset'`, ctx.orgId, `${prefix}%`);
  const ledger = ctx.newId();
  ctx.insert('accounts', { id: ledger, org_id: ctx.orgId, code: `${prefix}${String(20 + (n?.n ?? 0)).padStart(2, '0')}`, name: a.name, type: 'asset' });
  ctx.insert('money_accounts', {
    id: a.id, org_id: ctx.orgId, kind: a.kind, name: a.name, bank_name: a.bankName ?? null, account_last4: a.accountLast4 ?? null,
    business_unit_id: bu, ledger_account_id: ledger, created_at: ctx.now,
  });
  if (a.openingBalanceCents > 0) {
    if (!a.openingDate) throw invalid('openingDate is required with an opening balance');
    await ctx.journal({
      date: a.openingDate,
      memo: `Opening balance: ${a.name}`,
      sourceType: 'opening_balance',
      sourceId: a.id,
      lines: [
        { accountId: ledger, bu, debit: a.openingBalanceCents },
        { account: 'opening_balance_equity', bu, credit: a.openingBalanceCents },
      ],
    });
  }
  ctx.audit('money.account.create', 'money_account', a.id, a);
  return { moneyAccountId: a.id };
}

/** Transfers between own accounts: not income or expense. Cash may not go negative. */
export async function moneyTransfer(ctx: CommandContext, t: CommandInput<'money.transfer'>) {
  if (t.fromAccountId === t.toAccountId) throw invalid('Choose two different accounts');
  const from = await getMoneyAccount(ctx, t.fromAccountId);
  const to = await getMoneyAccount(ctx, t.toAccountId);
  if (from.kind === 'cash') {
    const bal = await moneyBalance(ctx, from.ledger_account_id);
    if (bal < t.amountCents) throw rule('INSUFFICIENT_CASH', `${from.name} holds only ${bal / 100}`, { balanceCents: bal });
  }
  const refNo = await ctx.ref('TRF');
  const je = await ctx.journal({
    date: t.date,
    memo: `Transfer ${refNo}: ${from.name} -> ${to.name}`,
    sourceType: 'money_transfer',
    sourceId: t.id,
    lines: [
      { accountId: to.ledger_account_id, bu: to.business_unit_id, debit: t.amountCents },
      { accountId: from.ledger_account_id, bu: from.business_unit_id, credit: t.amountCents },
    ],
  });
  ctx.insert('money_transfers', {
    id: t.id, org_id: ctx.orgId, ref_no: refNo, transfer_date: t.date, from_account_id: from.id, to_account_id: to.id,
    amount_cents: t.amountCents, journal_entry_id: je, notes: t.notes ?? null, created_by: ctx.userId, created_at: ctx.now,
  });
  ctx.audit('money.transfer', 'money_transfer', t.id, { refNo, amountCents: t.amountCents });
  return { transferId: t.id, refNo };
}

/** Owner puts money in (capital) or takes money out (drawings). Equity, not income/expense. */
export async function ownerCapital(ctx: CommandContext, c: CommandInput<'owner.capital'>) {
  const acc = await getMoneyAccount(ctx, c.moneyAccountId);
  const cash = { accountId: acc.ledger_account_id, bu: acc.business_unit_id };
  const eq = { account: c.kind === 'contribution' ? 'owner_capital' : 'owner_drawings', bu: acc.business_unit_id };
  if (c.kind === 'drawing' && acc.kind === 'cash') {
    const bal = await moneyBalance(ctx, acc.ledger_account_id);
    if (bal < c.amountCents) throw rule('INSUFFICIENT_CASH', `${acc.name} holds only ${bal / 100}`);
  }
  const refNo = await ctx.ref('CAP');
  const je = await ctx.journal({
    date: c.date,
    memo: `${c.kind === 'contribution' ? 'Owner contribution' : 'Owner drawing'} ${refNo}${c.notes ? ': ' + c.notes : ''}`,
    sourceType: 'capital',
    sourceId: c.id,
    lines: c.kind === 'contribution' ? [{ ...cash, debit: c.amountCents }, { ...eq, credit: c.amountCents }] : [{ ...eq, debit: c.amountCents }, { ...cash, credit: c.amountCents }],
  });
  ctx.audit('owner.capital', 'capital', c.id, { refNo, kind: c.kind, amountCents: c.amountCents });
  return { capitalId: c.id, refNo, journalEntryId: je };
}

export async function bankReconcile(ctx: CommandContext, r: CommandInput<'bank.reconcile'>) {
  const acc = await getMoneyAccount(ctx, r.moneyAccountId);
  const row = await ctx.first<{ b: number | null }>(
    `SELECT SUM(l.debit_cents - l.credit_cents) AS b FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE l.account_id = ? AND e.status = 'posted' AND e.entry_date <= ?`,
    acc.ledger_account_id,
    r.statementDate,
  );
  const ledger = row?.b ?? 0;
  ctx.insert('bank_reconciliations', {
    id: r.id, org_id: ctx.orgId, money_account_id: acc.id, statement_date: r.statementDate, statement_balance_cents: r.statementBalanceCents,
    ledger_balance_cents: ledger, notes: r.notes ?? null, created_by: ctx.userId, created_at: ctx.now,
  });
  ctx.audit('bank.reconcile', 'money_account', acc.id, { statement: r.statementBalanceCents, ledger });
  return { reconciliationId: r.id, ledgerBalanceCents: ledger, statementBalanceCents: r.statementBalanceCents, differenceCents: r.statementBalanceCents - ledger };
}
