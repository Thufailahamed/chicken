import { z } from 'zod';
import { parseDecimal } from '@farm/shared';

/** Form-level validators (strings from inputs) — converted to integer cents/grams before sending. */
export const zReq = (msg = 'Required') => z.string({ error: msg }).trim().min(1, msg);

const dec = (scale: number, msg: string) =>
  z.string({ error: 'Required' }).trim().min(1, 'Required').refine((s) => {
    try {
      return parseDecimal(s, scale) >= 0;
    } catch {
      return false;
    }
  }, msg);

export const zMoney = dec(2, 'Enter an amount like 1250.50');
export const zKg = dec(3, 'Enter weight in kg, e.g. 2.35');
export const zQty = dec(3, 'Enter a quantity');
export const zInt = z.string({ error: 'Required' }).trim().regex(/^\d+$/, 'Whole number').refine((s) => Number(s) > 0, 'Must be more than 0');
export const zDate = z.string({ error: 'Required' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
export const zId = z.string({ error: 'Required' }).min(1, 'Required');
export const optMoney = z.string().trim().optional().refine((s) => !s || /^\d+(\.\d{1,2})?$/.test(s.replace(/,/g, '')), 'Invalid amount');

export const cents = (s?: string) => (s && s.trim() ? parseDecimal(s, 2) : 0);
export const grams = (s?: string) => (s && s.trim() ? parseDecimal(s, 3) : 0);
export const milli = grams;
