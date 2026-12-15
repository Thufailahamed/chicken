import { QueryClient, dehydrate, hydrate, useQuery } from '@tanstack/react-query';
import * as SQLite from 'expo-sqlite';
import { apiGet } from './api';
import { useAuth } from './auth';

const cacheDb = SQLite.openDatabaseSync('farm-cache.db');
cacheDb.execSync(`CREATE TABLE IF NOT EXISTS query_cache (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL)`);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      gcTime: 7 * 24 * 60 * 60 * 1000,
      retry: 1,
      networkMode: 'offlineFirst',
      refetchOnMount: 'always',
    },
  },
});

// Hydrate cached reads immediately on startup so lists & balances work offline across restarts.
try {
  const row = cacheDb.getFirstSync<{ payload: string }>('SELECT payload FROM query_cache WHERE id = ?', 'default');
  if (row?.payload) hydrate(queryClient, JSON.parse(row.payload));
} catch {
  // ignore corrupt cache
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
queryClient.getQueryCache().subscribe(() => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const data = dehydrate(queryClient, { shouldDehydrateQuery: (q) => q.state.status === 'success' });
      cacheDb.runSync(
        `INSERT INTO query_cache (id, payload, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
        'default',
        JSON.stringify(data),
        new Date().toISOString(),
      );
    } catch {
      // ignore storage errors
    }
  }, 1000);
});

export function clearQueryCache() {
  queryClient.clear();
  try {
    cacheDb.runSync('DELETE FROM query_cache');
  } catch {
    // ignore
  }
}

/** Reads are disabled until a session exists, so nothing is requested before sign-in. */
export const useApi = <T,>(path: string | null, key?: unknown[]) => {
  const signedIn = useAuth((s) => !!s.session);
  return useQuery({ queryKey: key ?? [path], queryFn: () => apiGet<T>(path!), enabled: !!path && signedIn });
};

export interface Party { id: string; name: string; phone: string | null; roles: string | null; receivable_cents: number; payable_cents: number; status: string }
export interface Cage { id: string; code: string; name: string; capacity: number; occupancy: number; status: string; batches: { batchId: string; batchNo: string; quantity: number }[] }
export interface Batch { id: string; batch_no: string; status: string; initial_quantity: number; remaining: number; unhoused: number; purchase_date: string; expected_maturity_date: string; vendor_name: string; total_cost_cents: number }
export interface Item { id: string; name: string; item_class: string; unit: string; quantity_milli: number; value_cents: number; low_stock: boolean; default_selling_price_cents: number | null }
export interface MoneyAccount { id: string; kind: 'cash' | 'bank'; name: string; balance_cents: number; business_unit_id: string }
export interface Category { id: string; name: string; scope: 'farm' | 'household' | 'shared' }
export interface BusinessUnit { id: string; kind: string; name: string }
export interface OpenDoc { id: string; ref_no: string; doc_date: string; total_cents: number; outstanding_cents: number }
export interface CommissionAgent {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  default_calc_method: 'fixed_tx' | 'fixed_unit' | 'percent' | 'manual';
  default_rate_cents: number;
  default_rate_bp: number;
  default_payer: 'seller' | 'buyer' | 'shared' | 'third_party';
  status: 'active' | 'inactive';
  earned_cents: number;
  paid_cents: number;
  outstanding_cents: number;
  tx_count: number;
}

export const useParties = (role?: 'vendor' | 'buyer') => useApi<Party[]>(`/v1/parties${role ? `?role=${role}` : ''}`);
export const useCages = () => useApi<Cage[]>('/v1/cages');
export const useBatches = (status = 'active') => useApi<Batch[]>(`/v1/batches?status=${status}`);
export const useItems = () => useApi<Item[]>('/v1/inventory/items');
export const useMoneyAccounts = () => useApi<MoneyAccount[]>('/v1/money-accounts');
export const useCategories = () => useApi<Category[]>('/v1/expense-categories');
export const useBusinessUnits = () => useApi<BusinessUnit[]>('/v1/business-units');
export const useCommissionAgents = (q?: string) => useApi<CommissionAgent[]>(`/v1/commission-agents${q ? `?q=${encodeURIComponent(q)}` : ''}`);
