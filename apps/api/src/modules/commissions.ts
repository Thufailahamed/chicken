import { allocateProportional, mulDivRound, type CommandInput, type commissionInput } from '@farm/shared';
import type { z } from 'zod';
import type { CommandContext, JournalLineInput } from '../engine/context';
import { invalid, notFound, rule } from '../lib/errors';

type CommissionPayload = z.output<typeof commissionInput>;

async function ensureAccount(
  ctx: CommandContext,
  systemKey: string,
  code: string,
  name: string,
  type: 'liability' | 'expense',
): Promise<string> {
  const row = await ctx.first<{ id: string }>('SELECT id FROM accounts WHERE org_id = ? AND system_key = ?', ctx.orgId, systemKey);
  if (row) return row.id;
  const id = ctx.newId();
  ctx.insert('accounts', { id, org_id: ctx.orgId, code, name, type, system_key: systemKey, is_system: 1 });
  return id;
}

export async function commissionAgentCreate(ctx: CommandContext, a: CommandInput<'commission.agent.create'>) {
  ctx.insert('commission_agents', {
    id: a.id,
    org_id: ctx.orgId,
    name: a.name,
    phone: a.phone ?? null,
    address: a.address ?? null,
    notes: a.notes ?? null,
    default_calc_method: a.defaultCalcMethod,
    default_rate_cents: a.defaultRateCents,
    default_rate_bp: a.defaultRateBp,
    default_payer: a.defaultPayer,
    status: 'active',
    created_by: ctx.userId,
    created_at: ctx.now,
    updated_at: ctx.now,
  });
  ctx.audit('commission.agent.create', 'commission_agent', a.id, a);
  return { agentId: a.id };
}

export async function commissionAgentUpdate(ctx: CommandContext, a: CommandInput<'commission.agent.update'>) {
  const before = await ctx.mustGet('Commission agent', 'SELECT * FROM commission_agents WHERE id = ? AND org_id = ?', a.id, ctx.orgId);
  const map: [keyof typeof a, string][] = [
    ['name', 'name'],
    ['phone', 'phone'],
    ['address', 'address'],
    ['notes', 'notes'],
    ['defaultCalcMethod', 'default_calc_method'],
    ['defaultRateCents', 'default_rate_cents'],
    ['defaultRateBp', 'default_rate_bp'],
    ['defaultPayer', 'default_payer'],
    ['status', 'status'],
  ];
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of map) if (a[k] !== undefined) (sets.push(`${col} = ?`), vals.push(a[k]));
  if (sets.length) ctx.add(`UPDATE commission_agents SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...vals, ctx.now, a.id);
  ctx.audit('commission.agent.update', 'commission_agent', a.id, { before, after: a });
  return { agentId: a.id };
}

export async function commissionRuleCreate(ctx: CommandContext, r: CommandInput<'commission.rule.create'>) {
  if (r.agentId) await ctx.mustGet('Commission agent', 'SELECT id FROM commission_agents WHERE id = ? AND org_id = ?', r.agentId, ctx.orgId);
  ctx.insert('commission_rules', {
    id: r.id,
    org_id: ctx.orgId,
    agent_id: r.agentId ?? null,
    name: r.name,
    transaction_type: r.transactionType,
    product_category: r.productCategory,
    calc_method: r.calcMethod,
    rate_cents: r.rateCents,
    rate_bp: r.rateBp,
    default_payer: r.defaultPayer,
    seller_share_bp: r.sellerShareBp,
    is_active: 1,
    created_at: ctx.now,
  });
  ctx.audit('commission.rule.create', 'commission_rule', r.id, r);
  return { ruleId: r.id };
}

export async function commissionRuleUpdate(ctx: CommandContext, r: CommandInput<'commission.rule.update'>) {
  await ctx.mustGet('Commission rule', 'SELECT id FROM commission_rules WHERE id = ? AND org_id = ?', r.id, ctx.orgId);
  ctx.add('UPDATE commission_rules SET is_active = ? WHERE id = ?', r.isActive ? 1 : 0, r.id);
  ctx.audit('commission.rule.update', 'commission_rule', r.id, r);
  return { ruleId: r.id, isActive: r.isActive };
}

export function computeCommissionCents(
  c: CommissionPayload,
  grossAmountCents: number,
  defaultQtyMilli: number,
  ruleRow?: { rate_cents: number; rate_bp: number; calc_method: string } | null,
): { amount: number; rateCents: number; rateBp: number; qtyMilli: number } {
  if (c.isOverride || c.calcMethod === 'manual') {
    if (!c.commissionCents || c.commissionCents <= 0) throw invalid('Commission amount is required');
    return { amount: c.commissionCents, rateCents: c.rateCents ?? c.commissionCents, rateBp: c.rateBp ?? 0, qtyMilli: c.quantityMilli ?? defaultQtyMilli };
  }
  const rateCents = c.rateCents ?? ruleRow?.rate_cents ?? 0;
  const rateBp = c.rateBp ?? ruleRow?.rate_bp ?? 0;
  const qtyMilli = c.quantityMilli ?? defaultQtyMilli;

  if (c.calcMethod === 'fixed_tx') {
    const amount = c.commissionCents ?? rateCents;
    if (amount <= 0) throw invalid('Fixed commission amount must be positive');
    return { amount, rateCents: amount, rateBp: 0, qtyMilli };
  }
  if (c.calcMethod === 'fixed_unit') {
    if (rateCents <= 0 || qtyMilli <= 0) throw invalid('Rate per unit and quantity must be positive for per-unit commission');
    const amount = c.commissionCents ?? mulDivRound(qtyMilli, rateCents, 1000);
    if (amount <= 0) throw invalid('Calculated commission is zero');
    return { amount, rateCents, rateBp: 0, qtyMilli };
  }
  // percent
  if (rateBp <= 0) throw invalid('Commission percentage must be positive');
  const amount = c.commissionCents ?? mulDivRound(grossAmountCents, rateBp, 10000);
  if (amount <= 0) throw invalid('Calculated commission is zero');
  return { amount, rateCents: 0, rateBp, qtyMilli };
}

export async function recordCommissionInternal(
  ctx: CommandContext,
  opts: {
    input: CommissionPayload;
    sourceType: 'sale' | 'purchase';
    sourceId: string;
    partyId: string;
    buId: string;
    date: string;
    grossAmountCents: number;
    defaultQtyMilli: number;
    productCategory: string;
  },
) {
  const c = opts.input;
  const agent = await ctx.mustGet<{ id: string; status: string; name: string }>(
    'Commission agent',
    'SELECT id, status, name FROM commission_agents WHERE id = ? AND org_id = ?',
    c.agentId,
    ctx.orgId,
  );
  if (agent.status !== 'active') throw invalid(`Commission agent ${agent.name} is inactive`);

  let ruleRow: { id: string; rate_cents: number; rate_bp: number; calc_method: string; seller_share_bp: number } | null = null;
  if (c.ruleId) {
    ruleRow = await ctx.mustGet(
      'Commission rule',
      'SELECT id, rate_cents, rate_bp, calc_method, seller_share_bp FROM commission_rules WHERE id = ? AND org_id = ?',
      c.ruleId,
      ctx.orgId,
    );
  }

  const calc = computeCommissionCents(c, opts.grossAmountCents, opts.defaultQtyMilli, ruleRow);
  const total = calc.amount;

  let sellerShare = 0;
  let buyerShare = 0;
  let thirdShare = 0;

  if (c.payer === 'seller') {
    sellerShare = total;
  } else if (c.payer === 'buyer') {
    buyerShare = total;
  } else if (c.payer === 'third_party') {
    if (!c.thirdPartyId) throw invalid('Third party is required when commission is settled by another party');
    await ctx.mustGet('Third party', 'SELECT id FROM parties WHERE id = ? AND org_id = ?', c.thirdPartyId, ctx.orgId);
    thirdShare = total;
  } else {
    // shared
    if (c.sellerShareCents !== undefined && c.buyerShareCents !== undefined) {
      if (c.sellerShareCents + c.buyerShareCents !== total) throw invalid('Shared seller + buyer shares must equal total commission');
      sellerShare = c.sellerShareCents;
      buyerShare = c.buyerShareCents;
    } else if (c.sellerShareCents !== undefined) {
      if (c.sellerShareCents > total) throw invalid('Seller share cannot exceed total commission');
      sellerShare = c.sellerShareCents;
      buyerShare = total - c.sellerShareCents;
    } else {
      const bp = ruleRow?.seller_share_bp ?? 5000;
      const [sPart, bPart] = allocateProportional(total, [bp, 10000 - bp]);
      sellerShare = sPart!;
      buyerShare = bPart!;
    }
  }

  const expAccId = await ensureAccount(ctx, 'commission_expense', '5250', 'Commission expense', 'expense');
  const payAccId = await ensureAccount(ctx, 'commission_payable', '2120', 'Commission payable (agents)', 'liability');

  const lines: JournalLineInput[] = [];
  if (opts.sourceType === 'sale') {
    // Farm is the seller; opts.partyId is the buyer.
    if (sellerShare > 0) lines.push({ accountId: expAccId, bu: opts.buId, debit: sellerShare, memo: `Commission (${agent.name})` });
    if (buyerShare > 0) lines.push({ account: 'accounts_receivable', bu: opts.buId, partyId: opts.partyId, debit: buyerShare, memo: `Buyer commission (${agent.name})` });
  } else {
    // Farm is the buyer; opts.partyId is the vendor (seller).
    if (buyerShare > 0) lines.push({ accountId: expAccId, bu: opts.buId, debit: buyerShare, memo: `Purchase commission (${agent.name})` });
    if (sellerShare > 0) lines.push({ account: 'accounts_payable', bu: opts.buId, partyId: opts.partyId, debit: sellerShare, memo: `Vendor-borne commission (${agent.name})` });
  }
  if (thirdShare > 0 && c.thirdPartyId) {
    lines.push({ account: 'accounts_receivable', bu: opts.buId, partyId: c.thirdPartyId, debit: thirdShare, memo: `3rd-party commission (${agent.name})` });
  }
  lines.push({ accountId: payAccId, bu: opts.buId, credit: total, memo: `Agent ${agent.name}` });

  const id = c.id ?? ctx.newId();
  const refNo = await ctx.ref('COM');
  const je = await ctx.journal({
    date: opts.date,
    memo: `Commission ${refNo} (${agent.name})`,
    sourceType: 'commission',
    sourceId: id,
    lines,
  });

  ctx.insert('transaction_commissions', {
    id,
    org_id: ctx.orgId,
    ref_no: refNo,
    agent_id: agent.id,
    rule_id: c.ruleId ?? null,
    source_type: opts.sourceType,
    source_id: opts.sourceId,
    party_id: opts.partyId,
    product_category: opts.productCategory,
    transaction_date: opts.date,
    gross_amount_cents: opts.grossAmountCents,
    calc_method: c.calcMethod,
    rate_cents: calc.rateCents,
    rate_bp: calc.rateBp,
    quantity_milli: calc.qtyMilli,
    commission_cents: total,
    is_override: c.isOverride ? 1 : 0,
    payer: c.payer,
    seller_share_cents: sellerShare,
    buyer_share_cents: buyerShare,
    third_party_id: c.thirdPartyId ?? null,
    third_party_share_cents: thirdShare,
    journal_entry_id: je,
    notes: c.notes ?? null,
    created_by: ctx.userId,
    created_at: ctx.now,
  });
  ctx.audit('commission.record', 'commission', id, { refNo, sourceType: opts.sourceType, sourceId: opts.sourceId, commissionCents: total, payer: c.payer });

  return {
    commissionId: id,
    refNo,
    commissionCents: total,
    sellerShareCents: sellerShare,
    buyerShareCents: buyerShare,
    thirdPartyShareCents: thirdShare,
  };
}

export async function commissionRecord(ctx: CommandContext, r: CommandInput<'commission.record'>) {
  const existing = await ctx.first(
    `SELECT id FROM transaction_commissions WHERE source_type = ? AND source_id = ? AND org_id = ?
      AND NOT EXISTS (SELECT 1 FROM reversals x WHERE x.source_type = 'commission' AND x.source_id = transaction_commissions.id)`,
    r.sourceType,
    r.sourceId,
    ctx.orgId,
  );
  if (existing) throw rule('DUPLICATE', 'This transaction already has an active commission');

  if (r.sourceType === 'sale') {
    const s = await ctx.first<{ party_id: string; business_unit_id: string; total_cents: number }>(
      `SELECT party_id, business_unit_id, total_cents FROM sales WHERE id = ? AND org_id = ?`,
      r.sourceId,
      ctx.orgId,
    );
    if (!s) throw notFound('Sale');
    const items = await ctx.all<{ product_type: string; item_class: string | null; quantity_milli: number; weight_g: number | null }>(
      `SELECT si.product_type, i.item_class, si.quantity_milli, si.weight_g
         FROM sale_items si LEFT JOIN inventory_items i ON i.id = si.inventory_item_id
        WHERE si.sale_id = ?`,
      r.sourceId,
    );
    const qty = items.reduce((a, x) => a + (x.weight_g ?? x.quantity_milli), 0) || 1000;
    const cat = items[0]?.product_type === 'live_chicken' ? 'live_chicken' : items[0]?.item_class ?? 'other';
    return recordCommissionInternal(ctx, {
      input: r,
      sourceType: 'sale',
      sourceId: r.sourceId,
      partyId: s.party_id,
      buId: s.business_unit_id,
      date: r.date,
      grossAmountCents: s.total_cents,
      defaultQtyMilli: qty,
      productCategory: cat,
    });
  }

  const p = await ctx.first<{ party_id: string; business_unit_id: string; total_cents: number }>(
    `SELECT party_id, business_unit_id, total_cents FROM purchases WHERE id = ? AND org_id = ?`,
    r.sourceId,
    ctx.orgId,
  );
  if (!p) throw notFound('Purchase');
  const items = await ctx.all<{ line_type: string; item_class: string | null; quantity_milli: number }>(
    `SELECT pi.line_type, i.item_class, pi.quantity_milli
       FROM purchase_items pi LEFT JOIN inventory_items i ON i.id = pi.inventory_item_id
      WHERE pi.purchase_id = ?`,
    r.sourceId,
  );
  const qty = items.reduce((a, x) => a + x.quantity_milli, 0) || 1000;
  const cat = items[0]?.line_type === 'chicks' ? 'chicks' : items[0]?.item_class ?? 'other';
  return recordCommissionInternal(ctx, {
    input: r,
    sourceType: 'purchase',
    sourceId: r.sourceId,
    partyId: p.party_id,
    buId: p.business_unit_id,
    date: r.date,
    grossAmountCents: p.total_cents,
    defaultQtyMilli: qty,
    productCategory: cat,
  });
}

export async function commissionPay(ctx: CommandContext, p: CommandInput<'commission.pay'>) {
  const agent = await ctx.mustGet<{ id: string; name: string }>(
    'Commission agent',
    'SELECT id, name FROM commission_agents WHERE id = ? AND org_id = ?',
    p.agentId,
    ctx.orgId,
  );
  const acc = await ctx.mustGet<{ id: string; kind: string; ledger_account_id: string; business_unit_id: string; is_active: number }>(
    'Money account',
    'SELECT * FROM money_accounts WHERE id = ? AND org_id = ?',
    p.moneyAccountId,
    ctx.orgId,
  );
  if (!acc.is_active) throw invalid('Selected money account is inactive');
  if (acc.kind !== p.method) throw invalid(`Selected account is ${acc.kind}, not ${p.method}`);

  const allocSum = p.allocations.reduce((s, a) => s + a.amountCents, 0);
  if (allocSum > p.amountCents) throw rule('ALLOCATION_EXCEEDS_SETTLEMENT', 'Allocated amounts exceed total payment');

  for (const a of p.allocations) {
    const com = await ctx.mustGet<{ id: string; agent_id: string; commission_cents: number }>(
      'Commission',
      `SELECT id, agent_id, commission_cents FROM transaction_commissions
        WHERE id = ? AND org_id = ?
          AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'commission' AND r.source_id = transaction_commissions.id)`,
      a.commissionId,
      ctx.orgId,
    );
    if (com.agent_id !== p.agentId) throw invalid('Allocated commission belongs to a different agent');
    const paidRow = await ctx.first<{ paid: number | null }>(
      `SELECT SUM(al.amount_cents) AS paid FROM commission_payment_allocations al
         JOIN commission_payments cp ON cp.id = al.payment_id
        WHERE al.commission_id = ?
          AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'commission_payment' AND r.source_id = cp.id)`,
      a.commissionId,
    );
    const outstanding = com.commission_cents - (paidRow?.paid ?? 0);
    if (a.amountCents > outstanding) throw rule('ALLOCATION_EXCEEDS_DOCUMENT', 'Allocation exceeds commission outstanding');
  }

  const payAccId = await ensureAccount(ctx, 'commission_payable', '2120', 'Commission payable (agents)', 'liability');
  const refNo = await ctx.ref('CMP');
  const je = await ctx.journal({
    date: p.date,
    memo: `Commission payment ${refNo} (${agent.name})`,
    sourceType: 'commission_payment',
    sourceId: p.id,
    lines: [
      { accountId: payAccId, bu: acc.business_unit_id, debit: p.amountCents },
      { accountId: acc.ledger_account_id, bu: acc.business_unit_id, credit: p.amountCents },
    ],
  });

  ctx.insert('commission_payments', {
    id: p.id,
    org_id: ctx.orgId,
    ref_no: refNo,
    agent_id: p.agentId,
    payment_date: p.date,
    method: p.method,
    money_account_id: p.moneyAccountId,
    amount_cents: p.amountCents,
    reference: p.reference ?? null,
    notes: p.notes ?? null,
    journal_entry_id: je,
    created_by: ctx.userId,
    created_at: ctx.now,
  });

  for (const a of p.allocations) {
    ctx.insert('commission_payment_allocations', {
      id: ctx.newId(),
      payment_id: p.id,
      commission_id: a.commissionId,
      amount_cents: a.amountCents,
    });
  }
  ctx.audit('commission.pay', 'commission_payment', p.id, { refNo, agentId: p.agentId, amountCents: p.amountCents });
  return { paymentId: p.id, refNo, amountCents: p.amountCents };
}

export async function commissionAdjust(ctx: CommandContext, a: CommandInput<'commission.adjust'>) {
  const agent = await ctx.mustGet<{ id: string; name: string }>(
    'Commission agent',
    'SELECT id, name FROM commission_agents WHERE id = ? AND org_id = ?',
    a.agentId,
    ctx.orgId,
  );
  const buId = await ctx.defaultBu('farm');
  const expAccId = await ensureAccount(ctx, 'commission_expense', '5250', 'Commission expense', 'expense');
  const payAccId = await ensureAccount(ctx, 'commission_payable', '2120', 'Commission payable (agents)', 'liability');
  const abs = Math.abs(a.amountCents);
  const refNo = await ctx.ref('COM');

  const lines: JournalLineInput[] =
    a.amountCents > 0
      ? [
          { accountId: expAccId, bu: buId, debit: abs, memo: a.notes },
          { accountId: payAccId, bu: buId, credit: abs, memo: `Adjustment (${agent.name})` },
        ]
      : [
          { accountId: payAccId, bu: buId, debit: abs, memo: `Adjustment (${agent.name})` },
          { accountId: expAccId, bu: buId, credit: abs, memo: a.notes },
        ];

  const je = await ctx.journal({
    date: a.date,
    memo: `Commission adjustment ${refNo} (${agent.name})`,
    sourceType: 'commission',
    sourceId: a.id,
    lines,
  });

  ctx.insert('transaction_commissions', {
    id: a.id,
    org_id: ctx.orgId,
    ref_no: refNo,
    agent_id: a.agentId,
    source_type: 'adjustment',
    party_id: a.partyId ?? null,
    product_category: 'other',
    transaction_date: a.date,
    gross_amount_cents: 0,
    calc_method: 'adjustment',
    rate_cents: 0,
    rate_bp: 0,
    quantity_milli: 0,
    commission_cents: a.amountCents,
    is_override: 1,
    payer: a.payer,
    seller_share_cents: a.payer === 'seller' ? a.amountCents : 0,
    buyer_share_cents: a.payer === 'buyer' ? a.amountCents : 0,
    journal_entry_id: je,
    notes: a.notes,
    created_by: ctx.userId,
    created_at: ctx.now,
  });
  ctx.audit('commission.adjust', 'commission', a.id, { refNo, amountCents: a.amountCents });
  return { commissionId: a.id, refNo, amountCents: a.amountCents };
}
