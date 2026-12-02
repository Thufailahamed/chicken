import { QueryClient, useQuery } from '@tanstack/react-query';
import { apiGet } from './api';
import { useAuth } from './auth';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, retry: 1, networkMode: 'offlineFirst', refetchOnMount: 'always' } },
});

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

export const useParties = (role?: 'vendor' | 'buyer') => useApi<Party[]>(`/v1/parties${role ? `?role=${role}` : ''}`);
export const useCages = () => useApi<Cage[]>('/v1/cages');
export const useBatches = (status = 'active') => useApi<Batch[]>(`/v1/batches?status=${status}`);
export const useItems = () => useApi<Item[]>('/v1/inventory/items');
export const useMoneyAccounts = () => useApi<MoneyAccount[]>('/v1/money-accounts');
export const useCategories = () => useApi<Category[]>('/v1/expense-categories');
export const useBusinessUnits = () => useApi<BusinessUnit[]>('/v1/business-units');
