export const PERMISSIONS = [
  'parties.read',
  'parties.write',
  'purchases.create',
  'sales.create',
  'settlements.create',
  'cheques.manage',
  'transactions.reverse',
  'poultry.read',
  'poultry.write',
  'cages.manage',
  'mortality.record',
  'feed.record',
  'processing.record',
  'pricing.manage',
  'inventory.read',
  'inventory.write',
  'inventory.adjust',
  'expenses.farm',
  'expenses.household',
  'workers.manage',
  'money.read',
  'money.manage',
  'reports.farm',
  'reports.financial',
  'reports.household',
  'settings.manage',
  'users.manage',
  'audit.read',
  'commissions.read',
  'commissions.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Default role templates seeded for every new organisation. Editable afterwards (role_permissions). */
export const DEFAULT_ROLES: Record<'owner' | 'manager' | 'staff' | 'accountant', { name: string; permissions: Permission[] }> = {
  owner: { name: 'Owner', permissions: [...PERMISSIONS] },
  manager: {
    name: 'Manager',
    permissions: [
      'parties.read', 'parties.write', 'purchases.create', 'sales.create', 'settlements.create',
      'poultry.read', 'poultry.write', 'cages.manage', 'mortality.record', 'feed.record',
      'processing.record', 'pricing.manage', 'inventory.read', 'inventory.write', 'expenses.farm',
      'money.read', 'reports.farm', 'commissions.read',
    ],
  },
  staff: {
    name: 'Staff',
    permissions: ['parties.read', 'poultry.read', 'mortality.record', 'feed.record', 'processing.record', 'inventory.read'],
  },
  accountant: {
    name: 'Accountant',
    permissions: [
      'parties.read', 'settlements.create', 'cheques.manage', 'money.read', 'money.manage',
      'expenses.farm', 'expenses.household', 'workers.manage', 'inventory.read', 'poultry.read',
      'reports.farm', 'reports.financial', 'reports.household', 'audit.read',
      'commissions.read', 'commissions.manage',
    ],
  },
};
