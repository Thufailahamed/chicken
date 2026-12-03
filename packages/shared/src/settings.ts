/**
 * Configurable business rules. Every entry flagged `needsConfirmation` is an ASSUMPTION
 * that the owner must confirm (brief §29). The app shows these on the Settings screen.
 */
export interface SettingDef<T> {
  default: T;
  needsConfirmation: boolean;
  question: string;
  options?: readonly T[];
}

export const SETTINGS = {
  'pricing.default_formula': {
    default: 'direct',
    needsConfirmation: true,
    question:
      'Q1 Chicken pricing: is the daily market price based on live or dressed weight, and is yield multiplied or divided? (direct | divide_by_yield | multiply_by_yield | markup)',
    options: ['direct', 'divide_by_yield', 'multiply_by_yield', 'markup'],
  },
  'mortality.default_costing': {
    default: 'fifo',
    needsConfirmation: true,
    question: 'Q3 Mortality costing when batch is unknown: fifo | weighted_average | manual',
    options: ['fifo', 'weighted_average', 'manual'],
  },
  'feed.default_allocation': {
    default: 'proportional',
    needsConfirmation: true,
    question: 'Q4 Feed cost allocation: none (farm level) | proportional (by birds in cage) | manual',
    options: ['none', 'proportional', 'manual'],
  },
  'cages.allow_mixed_batches_default': {
    default: true,
    needsConfirmation: true,
    question: 'Q5 Can chickens from different purchase batches share a cage?',
  },
  'barter.default_valuation': {
    default: 'agreed',
    needsConfirmation: true,
    question: 'Q7 Barter valuation: market | cost | agreed',
    options: ['market', 'cost', 'agreed'],
  },
  'barter.buyer_goods_destination': {
    default: 'household_expense',
    needsConfirmation: true,
    question: 'Q8 Goods supplied by buyers go to: farm_inventory | household_inventory | household_expense',
    options: ['farm_inventory', 'household_inventory', 'household_expense'],
  },
  'cash.separate_household_cash': {
    default: true,
    needsConfirmation: true,
    question: 'Q9 Are household and farm cash kept in separate cash accounts?',
  },
  'profit.include_closing_stock': {
    default: true,
    needsConfirmation: true,
    question:
      'Q11 Include closing inventory and live birds (at cost) in profit? (accrual = true; cash-like = false)',
  },
  'cheques.recognise_on_clearance': {
    default: true,
    needsConfirmation: true,
    question:
      'Q12 Received cheques reduce the receivable immediately but are held in "Cheques in hand" (not cash) until cleared. Confirm.',
  },
  'inventory.costing_method': {
    default: 'weighted_average',
    needsConfirmation: false,
    question: 'Inventory valuation method (weighted_average | fifo)',
    options: ['weighted_average', 'fifo'],
  },
  'batch.default_growth_days': {
    default: 45,
    needsConfirmation: false,
    question: 'Default expected growth period for new batches (days)',
  },
  'feed.capitalise_to_batch': {
    default: false,
    needsConfirmation: true,
    question:
      'Feed is expensed when consumed (false) and allocated to batches for batch profitability reports. Capitalising feed into bird cost is not enabled.',
  },
  'recurring.auto_post': {
    default: false,
    needsConfirmation: false,
    question: 'Automatically post due recurring expenses during the daily 06:00 job using the default cash account.',
  },
} as const satisfies Record<string, SettingDef<unknown>>;

export type SettingKey = keyof typeof SETTINGS;
