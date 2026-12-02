import type { CommandInput } from '@farm/shared';
import type { CommandContext, JournalLineInput } from '../engine/context';
import { inventoryAccountKey, salesAccountKey } from '../engine/chart';
import { invalid, rule } from '../lib/errors';
import { documentOutstanding, getItem, getMoneyAccount, getParty } from './common';
import { reverseSource } from './reversal';

type SettlementInput = Omit<CommandInput<'settlement.create'>, 'confirmDuplicate'> & { confirmDuplicate?: boolean };

/**
 * Records one settlement (payment out / collection in) and allocates it to documents.
 * Used directly by `settlement.create` and for payments embedded in purchases/sales
 * (then `pendingDocs` lists documents being created in the same batch).
 *
 * Accounting:
 *   in  cash/bank : Dr cash/bank          Cr AR(party)
 *   in  cheque    : Dr cheques in hand    Cr AR(party)          (not cash until cleared)
 *   in  barter    : Dr inventory|expense  Cr AR(party)          (+ barter_receipt stock movement)
 *   out cash/bank : Dr AP(party)|salaries payable(worker)  Cr cash/bank
 *   out cheque    : Dr AP                 Cr issued cheques      (bank reduced only when cleared)
 *   out barter    : Dr AP                 Cr sales(item)  + Dr COGS Cr inventory (barter_issue)
 * Barter is therefore never counted as a cash payment, and the goods are recorded exactly once.
 */
export async function createSettlement(
  ctx: CommandContext,
  s: SettlementInput,
  opts: { pendingDocs?: Map<string, number>; skipDuplicateCheck?: boolean } = {},
) {
  const farmBu = await ctx.defaultBu('farm');
  const homeBu = await ctx.defaultBu('household');

  let control: JournalLineInput;
  if (s.workerId) {
    await ctx.mustGet('Worker', 'SELECT id FROM workers WHERE id = ? AND org_id = ?', s.workerId, ctx.orgId);
    control = { account: 'salaries_payable', bu: farmBu, workerId: s.workerId };
  } else {
    await getParty(ctx, s.partyId!, s.direction === 'in' ? 'buyer' : 'vendor');
    control = { account: s.direction === 'in' ? 'accounts_receivable' : 'accounts_payable', bu: farmBu, partyId: s.partyId! };
  }

  // ---- allocations: validate against outstanding balances (DB trigger re-checks atomically)
  for (const a of s.allocations) {
    if (s.direction === 'in' && a.documentType !== 'sale') throw invalid('Collections can only be allocated to sales');
    if (s.direction === 'out' && a.documentType === 'sale') throw invalid('Payments cannot be allocated to sales');
    const pending = opts.pendingDocs?.get(a.documentId);
    if (pending !== undefined) {
      if (a.amountCents > pending) throw rule('ALLOCATION_EXCEEDS_DOCUMENT', 'Payment exceeds document total');
      opts.pendingDocs!.set(a.documentId, pending - a.amountCents);
      continue;
    }
    const doc = await documentOutstanding(ctx, a.documentType, a.documentId);
    if (doc.partyOrWorker !== (s.partyId ?? s.workerId)) throw rule('ALLOCATION_PARTY_MISMATCH', 'Document belongs to another party');
    if (a.amountCents > doc.outstanding)
      throw rule('ALLOCATION_EXCEEDS_DOCUMENT', `Only ${doc.outstanding / 100} is outstanding on that document`, {
        documentId: a.documentId,
        outstandingCents: doc.outstanding,
      });
  }

  // ---- duplicate guard (same counterparty, direction, method, amount, date)
  if (!opts.skipDuplicateCheck && !s.confirmDuplicate) {
    const dup = await ctx.first<{ ref_no: string }>(
      `SELECT ref_no FROM settlements s
        WHERE org_id = ? AND direction = ? AND method = ? AND amount_cents = ? AND settlement_date = ?
          AND COALESCE(party_id, worker_id) = ?
          AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'settlement' AND r.source_id = s.id)
        LIMIT 1`,
      ctx.orgId,
      s.direction,
      s.method,
      s.amountCents,
      s.date,
      s.partyId ?? s.workerId,
    );
    if (dup)
      throw rule('POSSIBLE_DUPLICATE_PAYMENT', `A matching ${s.direction === 'in' ? 'collection' : 'payment'} (${dup.ref_no}) already exists. Resend with confirmDuplicate=true if this is intentional.`, {
        existingRef: dup.ref_no,
      });
  }

  const lines: JournalLineInput[] = [];
  const dr = (l: JournalLineInput, amt: number) => lines.push({ ...l, debit: amt, credit: 0 });
  const cr = (l: JournalLineInput, amt: number) => lines.push({ ...l, debit: 0, credit: amt });
  let chequeId: string | null = null;
  let barterDestination: string | null = null;

  if (s.method === 'cash' || s.method === 'bank') {
    const acc = await getMoneyAccount(ctx, s.moneyAccountId!, s.method);
    const cash: JournalLineInput = { accountId: acc.ledger_account_id, bu: acc.business_unit_id };
    if (s.direction === 'in') {
      dr(cash, s.amountCents);
      cr(control, s.amountCents);
    } else {
      dr(control, s.amountCents);
      cr(cash, s.amountCents);
    }
  } else if (s.method === 'cheque') {
    const c = s.cheque!;
    if (s.direction === 'out') {
      if (!c.moneyAccountId) throw invalid('Issued cheques need the bank account they are drawn on');
      await getMoneyAccount(ctx, c.moneyAccountId, 'bank');
    }
    chequeId = ctx.newId();
    ctx.insert('cheques', {
      id: chequeId,
      org_id: ctx.orgId,
      direction: s.direction === 'in' ? 'received' : 'issued',
      party_id: s.partyId ?? null,
      cheque_no: c.chequeNo,
      bank_name: c.bankName,
      cheque_date: c.chequeDate,
      amount_cents: s.amountCents,
      status: 'pending',
      money_account_id: c.moneyAccountId ?? null,
      created_by: ctx.userId,
      created_at: ctx.now,
    });
    ctx.insert('cheque_status_history', {
      id: ctx.newId(),
      cheque_id: chequeId,
      from_status: null,
      to_status: 'pending',
      status_date: s.date,
      changed_by: ctx.userId,
      changed_at: ctx.now,
    });
    if (s.direction === 'in') {
      dr({ account: 'cheques_in_hand', bu: farmBu }, s.amountCents);
      cr(control, s.amountCents);
    } else {
      dr(control, s.amountCents);
      cr({ account: 'cheques_issued', bu: farmBu }, s.amountCents);
    }
  } else {
    const b = s.barter!;
    const item = await getItem(ctx, b.itemId);
    if (s.direction === 'in') {
      barterDestination = b.destination ?? (await ctx.setting('barter.buyer_goods_destination', 'household_expense'));
      if (barterDestination === 'household_expense') {
        if (!b.expenseCategoryId) throw invalid('expenseCategoryId is required when buyer goods are a household expense');
        const cat = await ctx.mustGet<{ ledger_account_id: string; scope: string }>(
          'Expense category',
          'SELECT ledger_account_id, scope FROM expense_categories WHERE id = ? AND org_id = ?',
          b.expenseCategoryId,
          ctx.orgId,
        );
        if (cat.scope !== 'household') throw invalid('Category must be a household category');
        dr({ accountId: cat.ledger_account_id, bu: homeBu, memo: `Barter: ${item.name}` }, s.amountCents);
      } else {
        const bu = barterDestination === 'farm_inventory' ? farmBu : homeBu;
        ctx.inventoryMovement({
          itemId: item.id,
          buId: bu,
          date: s.date,
          type: 'barter_receipt',
          qty: b.quantityMilli,
          cost: s.amountCents,
          sourceType: 'settlement',
          sourceId: s.id,
        });
        dr({ account: inventoryAccountKey(item.item_class), bu, memo: `Barter: ${item.name}` }, s.amountCents);
      }
      cr(control, s.amountCents);
    } else {
      const cost = await ctx.issueCost(item.id, farmBu, b.quantityMilli, item.name);
      if (b.valuation === 'cost' && cost !== s.amountCents)
        throw rule('BARTER_VALUE_MISMATCH', `At cost valuation the amount must equal stock cost (${cost / 100})`, { costCents: cost });
      ctx.inventoryMovement({
        itemId: item.id,
        buId: farmBu,
        date: s.date,
        type: 'barter_issue',
        qty: -b.quantityMilli,
        cost: -cost,
        sourceType: 'settlement',
        sourceId: s.id,
      });
      dr(control, s.amountCents);
      cr({ account: salesAccountKey(item.item_class), bu: farmBu, memo: `Barter: ${item.name}` }, s.amountCents);
      dr({ account: 'cogs', bu: farmBu }, cost);
      cr({ account: inventoryAccountKey(item.item_class), bu: farmBu }, cost);
    }
  }

  const refNo = await ctx.ref(s.direction === 'in' ? 'RCPT' : 'PAY');
  const je = await ctx.journal({
    date: s.date,
    memo: `${s.direction === 'in' ? 'Collection' : 'Payment'} ${refNo}`,
    sourceType: 'settlement',
    sourceId: s.id,
    lines,
  });
  ctx.insert('settlements', {
    id: s.id,
    org_id: ctx.orgId,
    ref_no: refNo,
    direction: s.direction,
    party_id: s.partyId ?? null,
    worker_id: s.workerId ?? null,
    method: s.method,
    amount_cents: s.amountCents,
    settlement_date: s.date,
    money_account_id: s.method === 'cash' || s.method === 'bank' ? s.moneyAccountId : (s.cheque?.moneyAccountId ?? null),
    cheque_id: chequeId,
    barter_item_id: s.barter?.itemId ?? null,
    barter_quantity_milli: s.barter?.quantityMilli ?? null,
    barter_valuation: s.barter?.valuation ?? null,
    barter_destination: barterDestination,
    journal_entry_id: je,
    notes: s.notes ?? null,
    created_by: ctx.userId,
    created_at: ctx.now,
  });
  for (const a of s.allocations)
    ctx.insert('settlement_allocations', {
      id: ctx.newId(),
      org_id: ctx.orgId,
      settlement_id: s.id,
      document_type: a.documentType,
      document_id: a.documentId,
      amount_cents: a.amountCents,
      created_at: ctx.now,
    });
  ctx.audit('settlement.create', 'settlement', s.id, { refNo, amountCents: s.amountCents, method: s.method });
  const allocated = s.allocations.reduce((x, a) => x + a.amountCents, 0);
  return { settlementId: s.id, refNo, chequeId, unallocatedCents: s.amountCents - allocated };
}

export const settlementCreate = (ctx: CommandContext, input: CommandInput<'settlement.create'>) => createSettlement(ctx, input);

/**
 * Cheque life-cycle. Received: pending → deposited → cleared | bounced; issued: pending → cleared | bounced/cancelled.
 * Clearing moves value into the bank account. Bounce/cancel reverses the original settlement, which
 * restores the receivable/payable and frees the invoice allocations.
 */
export async function chequeStatus(ctx: CommandContext, input: CommandInput<'cheque.status'>) {
  const ch = await ctx.mustGet<{
    id: string;
    direction: 'received' | 'issued';
    status: string;
    amount_cents: number;
    money_account_id: string | null;
    cheque_no: string;
  }>('Cheque', 'SELECT id, direction, status, amount_cents, money_account_id, cheque_no FROM cheques WHERE id = ? AND org_id = ?', input.chequeId, ctx.orgId);
  const allowed: Record<string, string[]> = {
    'received:pending': ['deposited', 'cleared', 'bounced', 'cancelled'],
    'received:deposited': ['cleared', 'bounced'],
    'issued:pending': ['cleared', 'bounced', 'cancelled'],
  };
  if (!(allowed[`${ch.direction}:${ch.status}`] ?? []).includes(input.toStatus))
    throw rule('INVALID_CHEQUE_TRANSITION', `Cannot change a ${ch.direction} cheque from ${ch.status} to ${input.toStatus}`);

  const settlement = await ctx.mustGet<{ id: string }>('Settlement', 'SELECT id FROM settlements WHERE cheque_id = ?', ch.id);
  const farmBu = await ctx.defaultBu('farm');
  let bankAccountId = input.moneyAccountId ?? ch.money_account_id;
  let je: string | null = null;

  if (input.toStatus === 'deposited') {
    if (!bankAccountId) throw invalid('Choose the bank account the cheque was deposited to');
    await getMoneyAccount(ctx, bankAccountId, 'bank');
  } else if (input.toStatus === 'cleared') {
    if (!bankAccountId) throw invalid('Choose the bank account');
    const bank = await getMoneyAccount(ctx, bankAccountId, 'bank');
    const bankLine = { accountId: bank.ledger_account_id, bu: bank.business_unit_id };
    je = await ctx.journal({
      date: input.date,
      memo: `Cheque ${ch.cheque_no} cleared`,
      sourceType: 'cheque',
      sourceId: ch.id,
      lines:
        ch.direction === 'received'
          ? [
              { ...bankLine, debit: ch.amount_cents },
              { account: 'cheques_in_hand', bu: farmBu, credit: ch.amount_cents },
            ]
          : [
              { account: 'cheques_issued', bu: farmBu, debit: ch.amount_cents },
              { ...bankLine, credit: ch.amount_cents },
            ],
    });
  } else {
    await reverseSource(ctx, {
      sourceType: 'settlement',
      sourceId: settlement.id,
      date: input.date,
      reason: `Cheque ${ch.cheque_no} ${input.toStatus}${input.notes ? ': ' + input.notes : ''}`,
      fromCheque: true,
    });
    bankAccountId = bankAccountId ?? null;
  }

  ctx.add('UPDATE cheques SET status = ?, money_account_id = ? WHERE id = ?', input.toStatus, bankAccountId, ch.id);
  ctx.insert('cheque_status_history', {
    id: ctx.newId(),
    cheque_id: ch.id,
    from_status: ch.status,
    to_status: input.toStatus,
    status_date: input.date,
    journal_entry_id: je,
    notes: input.notes ?? null,
    changed_by: ctx.userId,
    changed_at: ctx.now,
  });
  ctx.audit('cheque.status', 'cheque', ch.id, { from: ch.status, to: input.toStatus });
  return { chequeId: ch.id, status: input.toStatus };
}
