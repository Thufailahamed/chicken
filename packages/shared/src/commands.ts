import { z } from 'zod';
import type { Permission } from './permissions';

/** Write-side contract. Every state change in the system is one of these commands. */

const id = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const cents = z.number().int().min(0);
const posCents = z.number().int().positive();
const posInt = z.number().int().positive();
const text = (max = 500) => z.string().trim().max(max);
const optText = (max = 500) => text(max).optional().nullable();

export const chequeInput = z.object({
  chequeNo: text(40).min(1),
  bankName: text(80).min(1),
  chequeDate: date,
  moneyAccountId: id.optional().nullable(),
});

export const barterInput = z.object({
  itemId: id,
  quantityMilli: posInt,
  valuation: z.enum(['market', 'cost', 'agreed']),
  /** inbound barter only: where the received goods go */
  destination: z.enum(['farm_inventory', 'household_inventory', 'household_expense']).optional(),
  /** inbound barter to household_expense: which household category */
  expenseCategoryId: id.optional(),
});

export const commissionInput = z.object({
  id: id.optional(),
  agentId: id,
  ruleId: id.optional().nullable(),
  calcMethod: z.enum(['fixed_tx', 'fixed_unit', 'percent', 'manual']),
  rateCents: cents.optional(),
  rateBp: z.number().int().min(0).max(10000).optional(),
  quantityMilli: posInt.optional(),
  commissionCents: posCents.optional(),
  isOverride: z.boolean().default(false),
  payer: z.enum(['seller', 'buyer', 'shared', 'third_party']).default('seller'),
  sellerShareCents: cents.optional(),
  buyerShareCents: cents.optional(),
  thirdPartyId: id.optional().nullable(),
  notes: optText(),
});

/** Payment embedded in a purchase/sale; allocated in full to that document. */
export const inlinePayment = z
  .object({
    id,
    method: z.enum(['cash', 'bank', 'cheque', 'barter']),
    amountCents: posCents,
    moneyAccountId: id.optional().nullable(),
    cheque: chequeInput.optional(),
    barter: barterInput.optional(),
  })
  .superRefine((p, ctx) => {
    if ((p.method === 'cash' || p.method === 'bank') && !p.moneyAccountId)
      ctx.addIssue({ code: 'custom', message: 'moneyAccountId required for cash/bank', path: ['moneyAccountId'] });
    if (p.method === 'cheque' && !p.cheque)
      ctx.addIssue({ code: 'custom', message: 'cheque details required', path: ['cheque'] });
    if (p.method === 'barter' && !p.barter)
      ctx.addIssue({ code: 'custom', message: 'barter details required', path: ['barter'] });
  });

export const commandSchemas = {
  // ---------------------------------------------------------------- parties
  'party.create': z.object({
    id,
    name: text(120).min(1),
    roles: z.array(z.enum(['vendor', 'buyer'])).min(1),
    phone: optText(30),
    address: optText(300),
    idNumber: optText(40),
    businessRegNo: optText(40),
    notes: optText(),
  }),
  'party.update': z.object({
    id,
    name: text(120).min(1).optional(),
    roles: z.array(z.enum(['vendor', 'buyer'])).min(1).optional(),
    phone: optText(30),
    address: optText(300),
    idNumber: optText(40),
    businessRegNo: optText(40),
    notes: optText(),
    status: z.enum(['active', 'inactive']).optional(),
  }),

  // ---------------------------------------------------------------- cages
  'cage.create': z.object({
    id,
    code: text(20).min(1),
    name: text(80).min(1),
    capacity: posInt,
    location: optText(120),
    allowMixedBatches: z.boolean().optional(),
    businessUnitId: id.optional(),
    notes: optText(),
  }),
  'cage.update': z.object({
    id,
    name: text(80).min(1).optional(),
    capacity: posInt.optional(),
    location: optText(120),
    status: z.enum(['active', 'maintenance', 'inactive']).optional(),
    allowMixedBatches: z.boolean().optional(),
    notes: optText(),
  }),
  'cage.maintenance': z.object({
    id,
    cageId: id,
    kind: z.enum(['cleaning', 'maintenance', 'repair', 'inspection']),
    date,
    notes: optText(),
    /** optional cost; recorded once as a farm expense */
    cost: z.object({ expenseId: id, categoryId: id, amountCents: posCents, moneyAccountId: id }).optional(),
  }),

  // ---------------------------------------------------------------- purchases
  'purchase.create': z.object({
    id,
    partyId: id,
    date,
    dueDate: date.optional().nullable(),
    vendorRef: optText(60),
    businessUnitId: id.optional(),
    discountCents: cents.default(0),
    chargesCents: cents.default(0),
    notes: optText(),
    lines: z
      .array(
        z.discriminatedUnion('type', [
          z.object({
            type: z.literal('chicks'),
            quantity: posInt,
            unitPriceCents: cents,
            batch: z.object({
              id,
              breed: optText(60),
              ageDays: z.number().int().min(0).optional(),
              expectedGrowthDays: posInt.optional(),
              notes: optText(),
            }),
          }),
          z.object({ type: z.literal('inventory'), itemId: id, quantityMilli: posInt, unitPriceCents: cents }),
          z.object({ type: z.literal('expense'), categoryId: id, description: optText(200), amountCents: posCents }),
        ]),
      )
      .min(1),
    payments: z.array(inlinePayment).default([]),
    commission: commissionInput.optional(),
  }),

  // ---------------------------------------------------------------- sales
  'sale.create': z.object({
    id,
    partyId: id,
    date,
    dueDate: date.optional().nullable(),
    paymentTerms: z.enum(['immediate', 'credit']).default('credit'),
    businessUnitId: id.optional(),
    discountCents: cents.default(0),
    chargesCents: cents.default(0),
    notes: optText(),
    lines: z
      .array(
        z.discriminatedUnion('type', [
          z.object({
            type: z.literal('live_chicken'),
            batchId: id,
            cageId: id,
            headCount: posInt,
            weightG: posInt.optional(),
            priceBasis: z.enum(['per_unit', 'per_kg']),
            unitPriceCents: cents,
            dailyPriceId: id.optional(),
          }),
          z.object({
            type: z.literal('inventory'),
            itemId: id,
            quantityMilli: posInt,
            weightG: posInt.optional(),
            priceBasis: z.enum(['per_unit', 'per_kg']),
            unitPriceCents: cents,
            dailyPriceId: id.optional(),
          }),
        ]),
      )
      .min(1),
    payments: z.array(inlinePayment).default([]),
    commission: commissionInput.optional(),
  }),

  // ---------------------------------------------------------------- settlements
  'settlement.create': z
    .object({
      id,
      direction: z.enum(['in', 'out']),
      partyId: id.optional(),
      workerId: id.optional(),
      date,
      method: z.enum(['cash', 'bank', 'cheque', 'barter']),
      amountCents: posCents,
      moneyAccountId: id.optional().nullable(),
      cheque: chequeInput.optional(),
      barter: barterInput.optional(),
      allocations: z
        .array(z.object({ documentType: z.enum(['purchase', 'sale', 'salary', 'expense']), documentId: id, amountCents: posCents }))
        .default([]),
      /** set true after the user has seen the duplicate-payment warning */
      confirmDuplicate: z.boolean().default(false),
      notes: optText(),
    })
    .superRefine((s, ctx) => {
      if (!!s.partyId === !!s.workerId)
        ctx.addIssue({ code: 'custom', message: 'exactly one of partyId or workerId', path: ['partyId'] });
      if (s.workerId && s.direction !== 'out')
        ctx.addIssue({ code: 'custom', message: 'worker settlements are payments (out)', path: ['direction'] });
      if ((s.method === 'cash' || s.method === 'bank') && !s.moneyAccountId)
        ctx.addIssue({ code: 'custom', message: 'moneyAccountId required', path: ['moneyAccountId'] });
      if (s.method === 'cheque' && !s.cheque) ctx.addIssue({ code: 'custom', message: 'cheque required', path: ['cheque'] });
      if (s.method === 'barter' && !s.barter) ctx.addIssue({ code: 'custom', message: 'barter required', path: ['barter'] });
      const alloc = s.allocations.reduce((a, x) => a + x.amountCents, 0);
      if (alloc > s.amountCents)
        ctx.addIssue({ code: 'custom', message: 'allocations exceed amount', path: ['allocations'] });
    }),
  'cheque.status': z.object({
    chequeId: id,
    toStatus: z.enum(['deposited', 'cleared', 'bounced', 'cancelled']),
    date,
    moneyAccountId: id.optional().nullable(),
    notes: optText(),
  }),

  // ---------------------------------------------------------------- poultry
  'batch.allocate': z.object({
    id,
    batchId: id,
    cageId: id,
    quantity: posInt,
    date,
    maintenanceOverride: z.boolean().default(false),
    notes: optText(),
  }),
  'birds.transfer': z.object({
    id,
    batchId: id,
    fromCageId: id,
    toCageId: id,
    quantity: posInt,
    date,
    reason: optText(200),
    notes: optText(),
    maintenanceOverride: z.boolean().default(false),
  }),
  'batch.update': z.object({
    batchId: id,
    breed: optText(60),
    expectedGrowthDays: posInt.optional(),
    notes: optText(),
  }),
  'batch.complete': z.object({ batchId: id }),
  'mortality.record': z.object({
    id,
    date,
    cageId: id,
    quantity: posInt,
    /** known batch */
    batchId: id.optional(),
    /** unknown batch: confirmed allocation (from the suggestion endpoint, possibly edited) */
    allocations: z.array(z.object({ batchId: id, quantity: posInt })).optional(),
    costingMethod: z.enum(['fifo', 'weighted_average', 'manual']).optional(),
    cause: optText(200),
    notes: optText(),
  }),
  'feed.record': z.object({
    id,
    date,
    cageId: id.optional().nullable(),
    itemId: id,
    quantityMilli: posInt,
    allocation: z.object({
      method: z.enum(['none', 'single_batch', 'proportional', 'manual']),
      batchId: id.optional(),
      manual: z.array(z.object({ batchId: id, quantityMilli: z.number().int().min(0) })).optional(),
    }),
    notes: optText(),
  }),
  'processing.record': z.object({
    id,
    date,
    outputItemId: id,
    totalDressedWeightG: posInt,
    processingCostCents: cents.default(0),
    moneyAccountId: id.optional().nullable(),
    notes: optText(),
    sources: z
      .array(z.object({ batchId: id, cageId: id, quantity: posInt, liveWeightG: posInt, dressedWeightG: posInt.optional() }))
      .min(1),
  }),

  // ---------------------------------------------------------------- pricing
  'pricing.version.create': z.object({
    id,
    productType: z.enum(['live_chicken', 'dressed_chicken', 'egg', 'other']),
    ruleName: text(60).min(1).default('Default'),
    formula: z.enum(['direct', 'divide_by_yield', 'multiply_by_yield', 'markup']),
    params: z.object({ markupCents: cents.optional(), markupBp: z.number().int().optional() }).default({}),
    effectiveFrom: date,
    confirmedByOwner: z.boolean().default(false),
  }),
  'price.daily.set': z.object({
    id,
    date,
    productType: z.enum(['live_chicken', 'dressed_chicken', 'egg', 'other']),
    marketPriceCents: cents,
    priceUnit: z.enum(['per_kg', 'per_bird', 'per_unit']),
    priceBasis: z.enum(['live_weight', 'dressed_weight', 'unit']),
    yieldBp: z.number().int().min(1).max(10000).optional().nullable(),
    ruleVersionId: id.optional().nullable(),
    notes: optText(),
  }),

  // ---------------------------------------------------------------- inventory
  'inventory.item.create': z.object({
    id,
    name: text(120).min(1),
    itemClass: z.enum(['feed', 'egg', 'dressed_chicken', 'grocery', 'medicine', 'supply', 'other']),
    unit: text(20).min(1),
    categoryName: optText(60),
    sku: optText(40),
    defaultSellingPriceCents: cents.optional().nullable(),
    reorderLevelMilli: z.number().int().min(0).optional().nullable(),
  }),
  'inventory.item.update': z.object({
    id,
    name: text(120).min(1).optional(),
    defaultSellingPriceCents: cents.optional().nullable(),
    reorderLevelMilli: z.number().int().min(0).optional().nullable(),
    status: z.enum(['active', 'inactive']).optional(),
  }),
  'stock.consume': z.object({
    id,
    date,
    itemId: id,
    quantityMilli: posInt,
    kind: z.enum(['farm_consumption', 'home_consumption']),
    fromBusinessUnitId: id.optional(),
    notes: optText(),
  }),
  'stock.transfer': z.object({
    id,
    date,
    itemId: id,
    quantityMilli: posInt,
    fromBusinessUnitId: id,
    toBusinessUnitId: id,
    notes: optText(),
  }),
  'stock.adjust': z.object({
    id,
    date,
    itemId: id,
    businessUnitId: id.optional(),
    kind: z.enum(['opening', 'adjustment']),
    quantityMilli: z.number().int().refine((n) => n !== 0, 'must be non-zero'),
    /** required when adding stock */
    unitCostCents: cents.optional(),
    reason: text(300).min(1),
  }),

  // ---------------------------------------------------------------- expenses / household / workers
  'expense.create': z.object({
    id,
    date,
    categoryId: id,
    description: optText(200),
    amountCents: posCents,
    moneyAccountId: id.optional().nullable(),
    /** unpaid expense owed to a vendor */
    partyId: id.optional().nullable(),
    workerId: id.optional().nullable(),
    personResponsible: optText(80),
    /** cost-centre split; defaults from the category scope */
    allocations: z.array(z.object({ businessUnitId: id, amountCents: posCents })).optional(),
    notes: optText(),
  }),
  'expense.category.create': z.object({ id, name: text(60).min(1), scope: z.enum(['farm', 'household', 'shared']) }),
  'recurring.create': z.object({
    id,
    categoryId: id,
    description: text(200).min(1),
    amountCents: posCents,
    frequency: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']),
    nextDueDate: date,
    split: z.array(z.object({ businessUnitId: id, shareBp: z.number().int().min(1).max(10000) })).min(1),
  }),
  'worker.create': z.object({
    id,
    name: text(120).min(1),
    phone: optText(30),
    address: optText(300),
    roleTitle: optText(60),
    startDate: date.optional().nullable(),
    payType: z.enum(['monthly', 'weekly', 'daily', 'piece']),
    payRateCents: cents.default(0),
    notes: optText(),
    assignments: z.array(z.object({ businessUnitId: id, shareBp: z.number().int().min(1).max(10000) })).min(1),
  }),
  'worker.update': z.object({
    id,
    name: text(120).min(1).optional(),
    phone: optText(30),
    roleTitle: optText(60),
    payRateCents: cents.optional(),
    status: z.enum(['active', 'inactive']).optional(),
    notes: optText(),
    assignments: z
      .array(z.object({ businessUnitId: id, shareBp: z.number().int().min(1).max(10000) }))
      .min(1)
      .optional(),
    assignmentsEffectiveFrom: date.optional(),
  }),
  'salary.accrue': z.object({
    id,
    workerId: id,
    periodStart: date,
    periodEnd: date,
    grossCents: posCents,
    notes: optText(),
  }),

  // ---------------------------------------------------------------- cash & bank
  'money.account.create': z.object({
    id,
    kind: z.enum(['cash', 'bank']),
    name: text(80).min(1),
    bankName: optText(80),
    accountLast4: optText(4),
    businessUnitId: id.optional(),
    openingBalanceCents: cents.default(0),
    openingDate: date.optional(),
  }),
  'money.transfer': z.object({
    id,
    date,
    fromAccountId: id,
    toAccountId: id,
    amountCents: posCents,
    notes: optText(),
  }),
  'owner.capital': z.object({
    id,
    date,
    kind: z.enum(['contribution', 'drawing']),
    moneyAccountId: id,
    amountCents: posCents,
    notes: optText(),
  }),
  'bank.reconcile': z.object({
    id,
    moneyAccountId: id,
    statementDate: date,
    statementBalanceCents: z.number().int(),
    notes: optText(),
  }),

  // ---------------------------------------------------------------- integrity / admin
  'transaction.reverse': z.object({
    sourceType: z.enum([
      'purchase', 'sale', 'settlement', 'expense', 'salary', 'money_transfer', 'capital',
      'mortality', 'feed', 'processing', 'stock_operation', 'bird_operation',
      'commission', 'commission_payment',
    ]),
    sourceId: id,
    date,
    reason: text(300).min(3),
    /** also reverse settlements allocated only to this document */
    cascadeSettlements: z.boolean().default(false),
  }),
  'settings.update': z.object({
    key: text(80).min(1),
    value: z.unknown(),
    confirm: z.boolean().default(false),
  }),
  'user.create': z.object({
    id,
    email: z.email(),
    fullName: text(120).min(1),
    phone: optText(30),
    password: z.string().min(10).max(200),
    roleKey: z.string().min(1),
  }),
  'role.permissions.set': z.object({ roleKey: z.string().min(1), permissions: z.array(z.string()).min(0) }),
  'user.update': z.object({
    userId: id,
    roleKey: z.string().min(1).optional(),
    status: z.enum(['active', 'disabled']).optional(),
  }),
  /** Posts one occurrence of a recurring expense and moves its next due date forward. */
  'recurring.post': z.object({
    recurringId: id,
    expenseId: id,
    date,
    moneyAccountId: id,
    amountCents: posCents.optional(),
  }),
  'recurring.update': z.object({ recurringId: id, isActive: z.boolean() }),
  'integration.create': z.object({
    id,
    kind: z.enum(['shop', 'other']).default('shop'),
    name: text(80).min(1),
    businessUnitId: id,
  }),
  'integration.update': z.object({
    id,
    status: z.enum(['active', 'disabled']).optional(),
    rotateKey: z.boolean().optional(),
  }),

  // ---------------------------------------------------------------- commissions
  'commission.agent.create': z.object({
    id,
    name: text(120).min(1),
    phone: optText(30),
    address: optText(300),
    notes: optText(),
    defaultCalcMethod: z.enum(['fixed_tx', 'fixed_unit', 'percent', 'manual']).default('fixed_tx'),
    defaultRateCents: cents.default(0),
    defaultRateBp: z.number().int().min(0).max(10000).default(0),
    defaultPayer: z.enum(['seller', 'buyer', 'shared', 'third_party']).default('seller'),
  }),
  'commission.agent.update': z.object({
    id,
    name: text(120).min(1).optional(),
    phone: optText(30),
    address: optText(300),
    notes: optText(),
    defaultCalcMethod: z.enum(['fixed_tx', 'fixed_unit', 'percent', 'manual']).optional(),
    defaultRateCents: cents.optional(),
    defaultRateBp: z.number().int().min(0).max(10000).optional(),
    defaultPayer: z.enum(['seller', 'buyer', 'shared', 'third_party']).optional(),
    status: z.enum(['active', 'inactive']).optional(),
  }),
  'commission.rule.create': z.object({
    id,
    agentId: id.optional().nullable(),
    name: text(100).min(1),
    transactionType: z.enum(['all', 'sale', 'purchase']).default('all'),
    productCategory: z.enum(['all', 'live_chicken', 'dressed_chicken', 'egg', 'feed', 'chicks', 'other']).default('all'),
    calcMethod: z.enum(['fixed_tx', 'fixed_unit', 'percent', 'manual']),
    rateCents: cents.default(0),
    rateBp: z.number().int().min(0).max(10000).default(0),
    defaultPayer: z.enum(['seller', 'buyer', 'shared', 'third_party']).default('seller'),
    sellerShareBp: z.number().int().min(0).max(10000).default(5000),
  }),
  'commission.rule.update': z.object({
    id,
    isActive: z.boolean(),
  }),
  'commission.record': commissionInput.extend({
    id,
    sourceType: z.enum(['sale', 'purchase']),
    sourceId: id,
    date,
  }),
  'commission.pay': z.object({
    id,
    agentId: id,
    date,
    method: z.enum(['cash', 'bank']),
    moneyAccountId: id,
    amountCents: posCents,
    reference: optText(80),
    notes: optText(),
    allocations: z.array(z.object({ commissionId: id, amountCents: posCents })).default([]),
  }),
  'commission.adjust': z.object({
    id,
    agentId: id,
    date,
    amountCents: z.number().int().refine((n) => n !== 0, 'Adjustment cannot be zero'),
    payer: z.enum(['seller', 'buyer']).default('seller'),
    partyId: id.optional().nullable(),
    notes: text(300).min(2),
  }),
} as const;

export type CommandName = keyof typeof commandSchemas;
export type CommandInput<N extends CommandName> = z.output<(typeof commandSchemas)[N]>;
export type CommandPayload<N extends CommandName> = z.input<(typeof commandSchemas)[N]>;

/** Permission required for each command (checked before the handler runs). */
/** null = the handler checks permissions itself (depends on payload, e.g. farm vs household). */
export const commandPermissions: Record<CommandName, Permission | null> = {
  'party.create': 'parties.write',
  'party.update': 'parties.write',
  'cage.create': 'cages.manage',
  'cage.update': 'cages.manage',
  'cage.maintenance': 'cages.manage',
  'purchase.create': 'purchases.create',
  'sale.create': 'sales.create',
  'settlement.create': 'settlements.create',
  'cheque.status': 'cheques.manage',
  'batch.allocate': 'poultry.write',
  'birds.transfer': 'poultry.write',
  'batch.update': 'poultry.write',
  'batch.complete': 'poultry.write',
  'mortality.record': 'mortality.record',
  'feed.record': 'feed.record',
  'processing.record': 'processing.record',
  'pricing.version.create': 'pricing.manage',
  'price.daily.set': 'pricing.manage',
  'inventory.item.create': 'inventory.write',
  'inventory.item.update': 'inventory.write',
  'stock.consume': 'inventory.write',
  'stock.transfer': 'inventory.write',
  'stock.adjust': 'inventory.adjust',
  'expense.create': null, // expenses.farm and/or expenses.household depending on cost centres
  'expense.category.create': 'settings.manage',
  'recurring.create': 'expenses.household',
  'worker.create': 'workers.manage',
  'worker.update': 'workers.manage',
  'salary.accrue': 'workers.manage',
  'money.account.create': 'money.manage',
  'money.transfer': 'money.manage',
  'owner.capital': 'money.manage',
  'bank.reconcile': 'money.manage',
  'transaction.reverse': 'transactions.reverse',
  'settings.update': 'settings.manage',
  'user.create': 'users.manage',
  'role.permissions.set': 'users.manage',
  'user.update': 'users.manage',
  'recurring.post': null, // expense permissions checked per cost centre
  'recurring.update': 'expenses.household',
  'integration.create': 'settings.manage',
  'integration.update': 'settings.manage',
  'commission.agent.create': 'commissions.manage',
  'commission.agent.update': 'commissions.manage',
  'commission.rule.create': 'commissions.manage',
  'commission.rule.update': 'commissions.manage',
  'commission.record': 'commissions.manage',
  'commission.pay': 'commissions.manage',
  'commission.adjust': 'commissions.manage',
};
