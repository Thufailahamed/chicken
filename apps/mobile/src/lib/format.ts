import { formatLkr, formatQty, formatKg, formatPercentBp } from '@farm/shared';
export const lkr = (c: number | null | undefined) => formatLkr(c ?? 0);
export const qty = (m: number | null | undefined) => formatQty(m ?? 0);
export const kg = (g: number | null | undefined) => `${formatKg(g ?? 0)} kg`;
export const pct = (bp: number | null | undefined) => formatPercentBp(bp ?? 0);

const SOURCE: Record<string, string> = {
  purchase: 'Purchase', sale: 'Sale', settlement: 'Payment / collection', expense: 'Expense', salary: 'Salary',
  money_transfer: 'Cash/bank transfer', capital: 'Owner money', mortality: 'Mortality', feed: 'Feed', processing: 'Processing',
  stock_operation: 'Stock', bird_operation: 'Bird housing', reversal: 'Reversal', opening_balance: 'Opening balance', cheque: 'Cheque',
};
export const sourceLabel = (t: string) => SOURCE[t] ?? t;
