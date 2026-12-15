import { lineTotalPerKg, lineTotalPerUnit, type CommandInput } from '@farm/shared';
import type { CommandContext, JournalLineInput } from '../engine/context';
import { inventoryAccountKey, salesAccountKey } from '../engine/chart';
import { invalid, rule } from '../lib/errors';
import { getBatch, getCage, getItem, getParty } from './common';
import { recordCommissionInternal } from './commissions';
import { createSettlement } from './settlements';

/**
 * Sale / invoice to a buyer.
 *  Dr AR(buyer) total, Dr sales discounts, Cr sales (per product), Cr charges income
 *  Dr COGS, Cr live birds / inventory  (cost = batch average remaining cost / weighted average stock cost)
 * Stock can never go below zero (checked here and by DB triggers).
 */
export async function saleCreate(ctx: CommandContext, s: CommandInput<'sale.create'>) {
  await getParty(ctx, s.partyId, 'buyer');
  const bu = s.businessUnitId ? (await ctx.bu(s.businessUnitId)).id : await ctx.defaultBu('farm');
  const refNo = await ctx.ref('INV');
  const lines: JournalLineInput[] = [];
  const itemRows: Record<string, unknown>[] = [];
  let subtotal = 0;
  let totalCost = 0;
  let totalQtyMilli = 0;
  let primaryCategory = 'other';

  for (const [i, l] of s.lines.entries()) {
    if (l.dailyPriceId)
      await ctx.mustGet('Daily price', 'SELECT id FROM daily_prices WHERE id = ? AND org_id = ?', l.dailyPriceId, ctx.orgId);
    if (l.type === 'live_chicken') {
      const batch = await getBatch(ctx, l.batchId);
      const cage = await getCage(ctx, l.cageId);
      const available = await ctx.birdsAt(batch.id, cage.id);
      if (l.headCount > available)
        throw rule('NEGATIVE_BIRD_STOCK', `${cage.name} has only ${available} birds of batch ${batch.batch_no}`, { available });
      if (l.priceBasis === 'per_kg' && !l.weightG) throw invalid(`Line ${i + 1}: weight is required for per-kg pricing`);
      const amount = l.priceBasis === 'per_kg' ? lineTotalPerKg(l.weightG!, l.unitPriceCents) : l.headCount * l.unitPriceCents;
      const cost = await ctx.birdIssueCost(batch.id, l.headCount);
      ctx.birdMovement({
        batchId: batch.id, cageId: cage.id, date: s.date, type: 'sale', qty: -l.headCount, cost: -cost,
        groupId: s.id, sourceType: 'sale', sourceId: s.id,
      });
      lines.push({ account: 'sales_live_birds', bu, credit: amount, memo: `Batch ${batch.batch_no}` });
      lines.push({ account: 'cogs', bu, debit: cost });
      lines.push({ account: 'live_birds', bu, credit: cost });
      itemRows.push({
        id: ctx.newId(), sale_id: s.id, line_no: i + 1, product_type: 'live_chicken', batch_id: batch.id, cage_id: cage.id,
        head_count: l.headCount, quantity_milli: l.headCount * 1000, weight_g: l.weightG ?? null, price_basis: l.priceBasis,
        unit_price_cents: l.unitPriceCents, line_total_cents: amount, cost_cents: cost, daily_price_id: l.dailyPriceId ?? null,
      });
      subtotal += amount;
      totalCost += cost;
      totalQtyMilli += l.weightG ?? l.headCount * 1000;
      if (i === 0) primaryCategory = 'live_chicken';
    } else {
      const item = await getItem(ctx, l.itemId);
      const weight = l.weightG ?? (item.unit === 'kg' ? l.quantityMilli : undefined);
      if (l.priceBasis === 'per_kg' && !weight) throw invalid(`Line ${i + 1}: weight is required for per-kg pricing`);
      const amount = l.priceBasis === 'per_kg' ? lineTotalPerKg(weight!, l.unitPriceCents) : lineTotalPerUnit(l.quantityMilli, l.unitPriceCents);
      const cost = await ctx.issueCost(item.id, bu, l.quantityMilli, item.name);
      ctx.inventoryMovement({ itemId: item.id, buId: bu, date: s.date, type: 'sale', qty: -l.quantityMilli, cost: -cost, sourceType: 'sale', sourceId: s.id });
      lines.push({ account: salesAccountKey(item.item_class), bu, credit: amount, memo: item.name });
      lines.push({ account: 'cogs', bu, debit: cost });
      lines.push({ account: inventoryAccountKey(item.item_class), bu, credit: cost });
      itemRows.push({
        id: ctx.newId(), sale_id: s.id, line_no: i + 1, product_type: 'inventory', inventory_item_id: item.id,
        quantity_milli: l.quantityMilli, weight_g: weight ?? null, price_basis: l.priceBasis, unit_price_cents: l.unitPriceCents,
        line_total_cents: amount, cost_cents: cost, daily_price_id: l.dailyPriceId ?? null,
      });
      subtotal += amount;
      totalCost += cost;
      totalQtyMilli += weight ?? l.quantityMilli;
      if (i === 0) primaryCategory = item.item_class;
    }
  }

  if (s.discountCents > subtotal) throw invalid('Discount exceeds subtotal');
  const total = subtotal - s.discountCents + s.chargesCents;
  lines.push({ account: 'sales_discounts', bu, debit: s.discountCents });
  lines.push({ account: 'sales_charges', bu, credit: s.chargesCents });
  lines.push({ account: 'accounts_receivable', bu, partyId: s.partyId, debit: total, memo: refNo });

  const paid = s.payments.reduce((a, x) => a + x.amountCents, 0);
  if (paid > total) throw rule('OVERPAYMENT', 'Payments exceed the invoice total; record the excess as a separate advance');
  if (s.paymentTerms === 'immediate' && paid !== total)
    throw rule('PAYMENT_REQUIRED', 'Immediate-payment sales must be fully paid; use credit terms for partial payment');

  const je = await ctx.journal({ date: s.date, memo: `Sale ${refNo}`, sourceType: 'sale', sourceId: s.id, lines });
  if (!je) throw invalid('Sale total is zero');
  ctx.insert('sales', {
    id: s.id,
    org_id: ctx.orgId,
    ref_no: refNo,
    party_id: s.partyId,
    business_unit_id: bu,
    sale_date: s.date,
    due_date: s.dueDate ?? null,
    payment_terms: s.paymentTerms,
    subtotal_cents: subtotal,
    discount_cents: s.discountCents,
    charges_cents: s.chargesCents,
    total_cents: total,
    cost_cents: totalCost,
    journal_entry_id: je,
    notes: s.notes ?? null,
    created_by: ctx.userId,
    created_at: ctx.now,
  });
  for (const r of itemRows) ctx.insert('sale_items', r);

  const pending = new Map([[s.id, total]]);
  const payments = [];
  for (const pay of s.payments)
    payments.push(
      await createSettlement(
        ctx,
        { ...pay, direction: 'in', partyId: s.partyId, date: s.date, allocations: [{ documentType: 'sale', documentId: s.id, amountCents: pay.amountCents }] },
        { pendingDocs: pending, skipDuplicateCheck: true },
      ),
    );
  let commission = null;
  if (s.commission) {
    commission = await recordCommissionInternal(ctx, {
      input: s.commission,
      sourceType: 'sale',
      sourceId: s.id,
      partyId: s.partyId,
      buId: bu,
      date: s.date,
      grossAmountCents: total,
      defaultQtyMilli: totalQtyMilli || 1000,
      productCategory: primaryCategory,
    });
  }
  ctx.audit('sale.create', 'sale', s.id, { refNo, totalCents: total });
  return { saleId: s.id, refNo, totalCents: total, costCents: totalCost, paidCents: paid, outstandingCents: total - paid, payments, commission };
}
