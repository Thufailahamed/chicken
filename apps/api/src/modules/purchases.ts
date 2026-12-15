import { allocateProportional, lineTotalPerUnit, mulDivRound, type CommandInput } from '@farm/shared';
import type { CommandContext, JournalLineInput } from '../engine/context';
import { inventoryAccountKey } from '../engine/chart';
import { invalid, rule } from '../lib/errors';
import { getItem, getParty } from './common';
import { recordCommissionInternal } from './commissions';
import { createSettlement } from './settlements';

/**
 * Purchase from a vendor (chicks, feed, eggs, other stock, supplies, services).
 * - every chicks line creates a chicken batch + 'purchase' bird movement (unhoused, cage NULL)
 * - inventory lines add stock at landed cost
 * - discount/charges are spread over lines (landed cost) so batch and stock cost are correct
 * - Dr live birds / inventory / expense, Cr accounts payable(vendor)
 * - embedded payments are separate settlements allocated to this purchase
 */
export async function purchaseCreate(ctx: CommandContext, p: CommandInput<'purchase.create'>) {
  await getParty(ctx, p.partyId, 'vendor');
  const bu = p.businessUnitId ? (await ctx.bu(p.businessUnitId)).id : await ctx.defaultBu('farm');
  const homeBu = await ctx.defaultBu('household');
  const growthDefault = await ctx.setting<number>('batch.default_growth_days', 45);

  const gross = p.lines.map((l) =>
    l.type === 'chicks' ? l.quantity * l.unitPriceCents : l.type === 'inventory' ? lineTotalPerUnit(l.quantityMilli, l.unitPriceCents) : l.amountCents,
  );
  const subtotal = gross.reduce((a, b) => a + b, 0);
  if (p.discountCents > subtotal) throw invalid('Discount exceeds subtotal');
  const total = subtotal - p.discountCents + p.chargesCents;
  const adj = p.chargesCents - p.discountCents;
  const landed =
    adj === 0 ? gross : subtotal > 0 ? allocateProportional(adj, gross).map((a, i) => gross[i]! + a) : gross.map((g, i) => (i === 0 ? g + adj : g));

  const refNo = await ctx.ref('PUR');
  const lines: JournalLineInput[] = [];
  const batchIds: string[] = [];
  const itemRows: Record<string, unknown>[] = [];
  const after: (() => Promise<void> | void)[] = [];
  let totalQtyMilli = 0;
  let primaryCategory = 'other';

  for (const [i, l] of p.lines.entries()) {
    const cost = landed[i]!;
    const itemId = ctx.newId();
    if (l.type === 'chicks') {
      const batchNo = await ctx.ref('B');
      batchIds.push(l.batch.id);
      itemRows.push({
        id: itemId, purchase_id: p.id, line_no: i + 1, line_type: 'chicks', batch_id: l.batch.id,
        description: l.batch.breed ?? 'Chicks', quantity_milli: l.quantity * 1000,
        unit_price_cents: l.unitPriceCents, line_total_cents: gross[i],
      });
      after.push(() => {
        ctx.insert('chicken_batches', {
          id: l.batch.id,
          org_id: ctx.orgId,
          business_unit_id: bu,
          batch_no: batchNo,
          purchase_id: p.id,
          party_id: p.partyId,
          purchase_date: p.date,
          breed: l.batch.breed ?? null,
          age_days_at_purchase: l.batch.ageDays ?? 0,
          expected_growth_days: l.batch.expectedGrowthDays ?? growthDefault,
          initial_quantity: l.quantity,
          unit_cost_cents: mulDivRound(cost, 1, l.quantity),
          total_cost_cents: cost,
          status: 'active',
          notes: l.batch.notes ?? null,
          created_by: ctx.userId,
          created_at: ctx.now,
        });
        ctx.birdMovement({
          batchId: l.batch.id, cageId: null, date: p.date, type: 'purchase', qty: l.quantity, cost,
          groupId: p.id, sourceType: 'purchase', sourceId: p.id,
        });
      });
      lines.push({ account: 'live_birds', bu, debit: cost, memo: `Batch ${batchNo}` });
      totalQtyMilli += l.quantity * 1000;
      if (i === 0) primaryCategory = 'chicks';
    } else if (l.type === 'inventory') {
      const item = await getItem(ctx, l.itemId);
      itemRows.push({
        id: itemId, purchase_id: p.id, line_no: i + 1, line_type: 'inventory', inventory_item_id: item.id,
        description: item.name, quantity_milli: l.quantityMilli, unit_price_cents: l.unitPriceCents, line_total_cents: gross[i],
      });
      after.push(() =>
        ctx.inventoryMovement({ itemId: item.id, buId: bu, date: p.date, type: 'purchase', qty: l.quantityMilli, cost, sourceType: 'purchase', sourceId: p.id }),
      );
      lines.push({ account: inventoryAccountKey(item.item_class), bu, debit: cost, memo: item.name });
      totalQtyMilli += l.quantityMilli;
      if (i === 0) primaryCategory = item.item_class;
    } else {
      const cat = await ctx.mustGet<{ ledger_account_id: string; scope: string; name: string }>(
        'Expense category',
        'SELECT ledger_account_id, scope, name FROM expense_categories WHERE id = ? AND org_id = ?',
        l.categoryId,
        ctx.orgId,
      );
      if (cat.scope === 'household') ctx.require('expenses.household');
      itemRows.push({
        id: itemId, purchase_id: p.id, line_no: i + 1, line_type: 'expense', expense_category_id: l.categoryId,
        description: l.description ?? cat.name, quantity_milli: 1000, unit_price_cents: l.amountCents, line_total_cents: gross[i],
      });
      lines.push({ accountId: cat.ledger_account_id, bu: cat.scope === 'household' ? homeBu : bu, debit: cost, memo: l.description ?? cat.name });
    }
  }
  lines.push({ account: 'accounts_payable', bu, partyId: p.partyId, credit: total, memo: refNo });

  const paid = p.payments.reduce((a, x) => a + x.amountCents, 0);
  if (paid > total) throw rule('OVERPAYMENT', 'Payments exceed the purchase total; record the excess as a separate advance');

  const je = await ctx.journal({ date: p.date, memo: `Purchase ${refNo}`, sourceType: 'purchase', sourceId: p.id, lines });
  if (!je) throw invalid('Purchase total is zero');
  ctx.insert('purchases', {
    id: p.id,
    org_id: ctx.orgId,
    ref_no: refNo,
    vendor_ref: p.vendorRef ?? null,
    party_id: p.partyId,
    business_unit_id: bu,
    purchase_date: p.date,
    due_date: p.dueDate ?? null,
    subtotal_cents: subtotal,
    discount_cents: p.discountCents,
    charges_cents: p.chargesCents,
    total_cents: total,
    journal_entry_id: je,
    notes: p.notes ?? null,
    created_by: ctx.userId,
    created_at: ctx.now,
  });
  for (const r of itemRows) ctx.insert('purchase_items', r);
  for (const f of after) await f();

  const pending = new Map([[p.id, total]]);
  const payments = [];
  for (const pay of p.payments)
    payments.push(
      await createSettlement(
        ctx,
        { ...pay, direction: 'out', partyId: p.partyId, date: p.date, allocations: [{ documentType: 'purchase', documentId: p.id, amountCents: pay.amountCents }] },
        { pendingDocs: pending, skipDuplicateCheck: true },
      ),
    );
  let commission = null;
  if (p.commission) {
    commission = await recordCommissionInternal(ctx, {
      input: p.commission,
      sourceType: 'purchase',
      sourceId: p.id,
      partyId: p.partyId,
      buId: bu,
      date: p.date,
      grossAmountCents: total,
      defaultQtyMilli: totalQtyMilli || 1000,
      productCategory: primaryCategory,
    });
  }
  ctx.audit('purchase.create', 'purchase', p.id, { refNo, totalCents: total });
  return { purchaseId: p.id, refNo, totalCents: total, paidCents: paid, outstandingCents: total - paid, batchIds, payments, commission };
}
