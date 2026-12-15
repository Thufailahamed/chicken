import type { CommandInput } from '@farm/shared';
import type { CommandContext } from '../engine/context';
import { notFound, rule } from '../lib/errors';

const SOURCE_TABLE: Record<string, string | null> = {
  purchase: 'purchases',
  sale: 'sales',
  settlement: 'settlements',
  expense: 'expenses',
  salary: 'salary_records',
  money_transfer: 'money_transfers',
  capital: null, // journal-only source
  mortality: 'mortality_records',
  feed: 'feed_consumption_records',
  processing: 'processing_sessions',
  stock_operation: 'stock_operations',
  bird_operation: 'bird_operations',
  commission: 'transaction_commissions',
  commission_payment: 'commission_payments',
};

const DOCUMENT_TYPES = new Set(['purchase', 'sale', 'salary', 'expense']);

/**
 * Generic, auditable correction: mirrors every journal entry, inventory movement and bird movement
 * produced by the source record, then marks the source reversed. Nothing is edited or deleted.
 * Fails (atomically) if the reversal would make stock negative, e.g. birds of a reversed purchase
 * have already been moved; later operations must be reversed first.
 */
export async function reverseSource(
  ctx: CommandContext,
  r: { sourceType: string; sourceId: string; date: string; reason: string; cascadeSettlements?: boolean; fromCheque?: boolean },
) {
  const table = SOURCE_TABLE[r.sourceType];
  if (table === undefined) throw rule('NOT_REVERSIBLE', `${r.sourceType} cannot be reversed`);
  const exists = table
    ? await ctx.first(`SELECT id FROM ${table} WHERE id = ? AND org_id = ?`, r.sourceId, ctx.orgId)
    : await ctx.first('SELECT id FROM journal_entries WHERE source_type = ? AND source_id = ? AND org_id = ?', r.sourceType, r.sourceId, ctx.orgId);
  if (!exists) throw notFound(r.sourceType);
  if (await ctx.first('SELECT id FROM reversals WHERE source_type = ? AND source_id = ?', r.sourceType, r.sourceId))
    throw rule('ALREADY_REVERSED', `This ${r.sourceType} has already been reversed`);

  // ---- documents must have no live settlements (or cascade to settlements dedicated to them)
  if (DOCUMENT_TYPES.has(r.sourceType)) {
    const live = await ctx.all<{ settlement_id: string; other_docs: number }>(
      `SELECT a.settlement_id,
              (SELECT COUNT(*) FROM settlement_allocations a2
                WHERE a2.settlement_id = a.settlement_id AND a2.document_id <> a.document_id) AS other_docs
         FROM settlement_allocations a
        WHERE a.document_type = ? AND a.document_id = ?
          AND NOT EXISTS (SELECT 1 FROM reversals x WHERE x.source_type = 'settlement' AND x.source_id = a.settlement_id)`,
      r.sourceType,
      r.sourceId,
    );
    if (live.length) {
      if (!r.cascadeSettlements || live.some((l) => l.other_docs > 0))
        throw rule(
          'DOCUMENT_HAS_SETTLEMENTS',
          'Payments are allocated to this document. Reverse those payments first (or use cascade when they belong only to this document).',
          { settlementIds: live.map((l) => l.settlement_id) },
        );
      for (const l of live)
        await reverseSource(ctx, { sourceType: 'settlement', sourceId: l.settlement_id, date: r.date, reason: `Cascade: ${r.reason}` });
    }
  }

  // ---- commissions: block if allocated to an active commission payment; cascade when reversing a sale/purchase
  if (r.sourceType === 'commission') {
    const livePay = await ctx.first(
      `SELECT a.payment_id FROM commission_payment_allocations a
         JOIN commission_payments p ON p.id = a.payment_id
        WHERE a.commission_id = ?
          AND NOT EXISTS (SELECT 1 FROM reversals x WHERE x.source_type = 'commission_payment' AND x.source_id = p.id)`,
      r.sourceId,
    );
    if (livePay) throw rule('DOCUMENT_HAS_SETTLEMENTS', 'Commission payments are allocated to this commission. Reverse the payment first.');
  }
  if (r.sourceType === 'sale' || r.sourceType === 'purchase') {
    const com = await ctx.first<{ id: string }>(
      `SELECT id FROM transaction_commissions WHERE source_type = ? AND source_id = ? AND org_id = ?
        AND NOT EXISTS (SELECT 1 FROM reversals x WHERE x.source_type = 'commission' AND x.source_id = transaction_commissions.id)`,
      r.sourceType,
      r.sourceId,
      ctx.orgId,
    );
    if (com) await reverseSource(ctx, { sourceType: 'commission', sourceId: com.id, date: r.date, reason: `Cascade: ${r.reason}` });
  }

  // ---- cheque settlements: cancel the cheque unless it already cleared
  if (r.sourceType === 'settlement' && !r.fromCheque) {
    const ch = await ctx.first<{ id: string; status: string }>(
      'SELECT c.id, c.status FROM settlements s JOIN cheques c ON c.id = s.cheque_id WHERE s.id = ?',
      r.sourceId,
    );
    if (ch) {
      if (ch.status === 'cleared') throw rule('CHEQUE_CLEARED', 'The cheque has cleared; record a refund instead of reversing');
      if (ch.status !== 'bounced' && ch.status !== 'cancelled') {
        ctx.add(`UPDATE cheques SET status = 'cancelled' WHERE id = ?`, ch.id);
        ctx.insert('cheque_status_history', {
          id: ctx.newId(),
          cheque_id: ch.id,
          from_status: ch.status,
          to_status: 'cancelled',
          status_date: r.date,
          notes: `Settlement reversed: ${r.reason}`,
          changed_by: ctx.userId,
          changed_at: ctx.now,
        });
      }
    }
  }

  // ---- mirror journal entries
  const entries = await ctx.all<{ id: string; ref_no: string }>(
    `SELECT id, ref_no FROM journal_entries WHERE org_id = ? AND source_type = ? AND source_id = ? AND reversal_of_id IS NULL AND status = 'posted'`,
    ctx.orgId,
    r.sourceType,
    r.sourceId,
  );
  let firstReversal: string | null = null;
  for (const e of entries) {
    const lines = await ctx.all<{
      account_id: string;
      business_unit_id: string;
      party_id: string | null;
      worker_id: string | null;
      debit_cents: number;
      credit_cents: number;
      memo: string | null;
    }>('SELECT account_id, business_unit_id, party_id, worker_id, debit_cents, credit_cents, memo FROM journal_lines WHERE entry_id = ? ORDER BY line_no', e.id);
    const id = await ctx.journal({
      date: r.date,
      memo: `Reversal of ${e.ref_no}: ${r.reason}`,
      sourceType: 'reversal',
      sourceId: r.sourceId,
      reversalOfId: e.id,
      lines: lines.map((l) => ({
        accountId: l.account_id,
        bu: l.business_unit_id,
        partyId: l.party_id,
        workerId: l.worker_id,
        debit: l.credit_cents,
        credit: l.debit_cents,
        memo: l.memo,
      })),
    });
    firstReversal ??= id;
  }

  // ---- mirror stock movements (outflows first so capacity checks see the freed space)
  const inv = await ctx.all<{ item_id: string; business_unit_id: string; quantity_milli: number; total_cost_cents: number; cage_id: string | null; batch_id: string | null }>(
    `SELECT item_id, business_unit_id, quantity_milli, total_cost_cents, cage_id, batch_id
       FROM inventory_movements WHERE source_type = ? AND source_id = ? AND movement_type <> 'reversal'`,
    r.sourceType,
    r.sourceId,
  );
  for (const m of inv.sort((a, b) => b.quantity_milli - a.quantity_milli)) {
    if (m.quantity_milli > 0) {
      const bal = await ctx.inventoryBalance(m.item_id, m.business_unit_id);
      if (bal.qty < m.quantity_milli)
        throw rule('NEGATIVE_INVENTORY', 'Stock received by this record has already been used; reverse the later usage first');
    }
    ctx.inventoryMovement({
      itemId: m.item_id,
      buId: m.business_unit_id,
      date: r.date,
      type: 'reversal',
      qty: -m.quantity_milli,
      cost: -m.total_cost_cents,
      sourceType: r.sourceType,
      sourceId: r.sourceId,
      cageId: m.cage_id,
      batchId: m.batch_id,
      notes: r.reason,
    });
  }

  const birds = await ctx.all<{ batch_id: string; cage_id: string | null; quantity: number; cost_cents: number }>(
    `SELECT batch_id, cage_id, quantity, cost_cents FROM chicken_movements
      WHERE source_type = ? AND source_id = ? AND movement_type <> 'reversal'`,
    r.sourceType,
    r.sourceId,
  );
  const groupId = ctx.newId();
  const reopened = new Set<string>();
  for (const m of birds.sort((a, b) => b.quantity - a.quantity)) {
    if (m.quantity > 0 && (await ctx.birdsAt(m.batch_id, m.cage_id)) < m.quantity)
      throw rule('NEGATIVE_BIRD_STOCK', 'These birds have since been moved, sold, processed or died; reverse those records first');
    ctx.birdMovement({
      batchId: m.batch_id,
      cageId: m.cage_id,
      date: r.date,
      type: 'reversal',
      qty: -m.quantity,
      cost: -m.cost_cents,
      groupId,
      sourceType: r.sourceType,
      sourceId: r.sourceId,
      maintenanceOverride: true,
      reason: r.reason,
    });
    if (m.quantity < 0 && !reopened.has(m.batch_id)) {
      reopened.add(m.batch_id);
      ctx.add(`UPDATE chicken_batches SET status = 'active', completed_at = NULL WHERE id = ? AND status = 'completed'`, m.batch_id);
    }
  }
  if (r.sourceType === 'purchase') ctx.add(`UPDATE chicken_batches SET status = 'cancelled' WHERE purchase_id = ?`, r.sourceId);

  const id = ctx.newId();
  ctx.insert('reversals', {
    id,
    org_id: ctx.orgId,
    source_type: r.sourceType,
    source_id: r.sourceId,
    reversal_entry_id: firstReversal,
    reason: r.reason,
    reversed_by: ctx.userId,
    reversed_at: ctx.now,
  });
  ctx.audit('transaction.reverse', r.sourceType, r.sourceId, { reason: r.reason });
  return { reversalId: id, journalEntryId: firstReversal };
}

export const transactionReverse = (ctx: CommandContext, i: CommandInput<'transaction.reverse'>) => reverseSource(ctx, i);
