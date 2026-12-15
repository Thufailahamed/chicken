/** Chart of accounts seeded for every organisation. system_key is how the engine finds them. */
export const SYSTEM_ACCOUNTS: { key: string; code: string; name: string; type: 'asset' | 'liability' | 'equity' | 'income' | 'expense' }[] = [
  { key: 'cheques_in_hand', code: '1150', name: 'Cheques in hand (uncleared)', type: 'asset' },
  { key: 'accounts_receivable', code: '1200', name: 'Accounts receivable (buyers)', type: 'asset' },
  { key: 'inventory_feed', code: '1310', name: 'Inventory - feed', type: 'asset' },
  { key: 'inventory_eggs', code: '1320', name: 'Inventory - eggs', type: 'asset' },
  { key: 'inventory_dressed', code: '1330', name: 'Inventory - dressed chicken', type: 'asset' },
  { key: 'inventory_other', code: '1340', name: 'Inventory - other goods', type: 'asset' },
  { key: 'live_birds', code: '1400', name: 'Live birds (at purchase cost)', type: 'asset' },
  { key: 'accounts_payable', code: '2000', name: 'Accounts payable (vendors)', type: 'liability' },
  { key: 'salaries_payable', code: '2100', name: 'Salaries payable', type: 'liability' },
  { key: 'commission_payable', code: '2120', name: 'Commission payable (agents)', type: 'liability' },
  { key: 'cheques_issued', code: '2150', name: 'Issued cheques (uncleared)', type: 'liability' },
  { key: 'owner_capital', code: '3000', name: 'Owner capital', type: 'equity' },
  { key: 'owner_drawings', code: '3100', name: 'Owner drawings', type: 'equity' },
  { key: 'opening_balance_equity', code: '3900', name: 'Opening balance equity', type: 'equity' },
  { key: 'sales_live_birds', code: '4000', name: 'Sales - live chickens', type: 'income' },
  { key: 'sales_dressed', code: '4010', name: 'Sales - dressed chicken', type: 'income' },
  { key: 'sales_eggs', code: '4020', name: 'Sales - eggs', type: 'income' },
  { key: 'sales_feed', code: '4030', name: 'Sales - feed', type: 'income' },
  { key: 'sales_other', code: '4040', name: 'Sales - other products', type: 'income' },
  { key: 'sales_discounts', code: '4050', name: 'Sales discounts', type: 'income' },
  { key: 'sales_charges', code: '4100', name: 'Delivery & other charges billed', type: 'income' },
  { key: 'inventory_gain', code: '4200', name: 'Stock adjustment gains', type: 'income' },
  { key: 'cogs', code: '5000', name: 'Cost of goods sold', type: 'expense' },
  { key: 'feed_expense', code: '5100', name: 'Feed consumed', type: 'expense' },
  { key: 'mortality_loss', code: '5110', name: 'Mortality loss', type: 'expense' },
  { key: 'supplies_consumed', code: '5120', name: 'Farm supplies consumed', type: 'expense' },
  { key: 'inventory_loss', code: '5130', name: 'Stock adjustment losses', type: 'expense' },
  { key: 'salaries_expense', code: '5200', name: 'Salaries & wages', type: 'expense' },
  { key: 'commission_expense', code: '5250', name: 'Commission expense', type: 'expense' },
  { key: 'household_consumption', code: '6100', name: 'Household use of farm goods', type: 'expense' },
];

export const DEFAULT_EXPENSE_CATEGORIES: { scope: 'farm' | 'household' | 'shared'; names: string[] }[] = [
  {
    scope: 'farm',
    names: ['Medicines', 'Vaccinations', 'Electricity', 'Water', 'Transport', 'Cleaning', 'Repairs', 'Labour', 'Cage maintenance', 'Other farm expenses'],
  },
  {
    scope: 'household',
    names: ['Groceries', 'Electricity', 'Water', 'Fuel', 'Rent', 'School fees', 'Household maintenance', 'Salaries', 'Medical expenses', 'Other household expenses'],
  },
  { scope: 'shared', names: ['Shared utilities', 'Shared transport'] },
];

export const inventoryAccountKey = (itemClass: string) =>
  ({ feed: 'inventory_feed', egg: 'inventory_eggs', dressed_chicken: 'inventory_dressed' })[itemClass] ?? 'inventory_other';

export const salesAccountKey = (itemClass: string) =>
  ({ feed: 'sales_feed', egg: 'sales_eggs', dressed_chicken: 'sales_dressed' })[itemClass] ?? 'sales_other';
