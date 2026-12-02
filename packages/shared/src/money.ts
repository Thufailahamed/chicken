/**
 * Exact integer arithmetic for money, weights and quantities.
 * Money is stored as integer cents (LKR minor unit). Never use floats for these values.
 */

export class AmountError extends Error {}

export function assertInt(n: number, label = 'value'): number {
  if (!Number.isSafeInteger(n)) throw new AmountError(`${label} must be a safe integer, got ${n}`);
  return n;
}

/** round(a * b / d), half away from zero, using BigInt so the product never loses precision. */
export function mulDivRound(a: number, b: number, d: number): number {
  assertInt(a, 'a');
  assertInt(b, 'b');
  assertInt(d, 'd');
  if (d === 0) throw new AmountError('division by zero');
  const num = BigInt(a) * BigInt(b);
  const den = BigInt(d);
  const neg = num < 0n !== den < 0n;
  const an = num < 0n ? -num : num;
  const ad = den < 0n ? -den : den;
  let q = an / ad;
  const r = an % ad;
  if (r * 2n >= ad) q += 1n;
  const out = Number(neg ? -q : q);
  return assertInt(out, 'result');
}

/**
 * Split `total` across `weights` so the parts sum exactly to `total`
 * (largest-remainder method; ties go to the earliest index).
 */
export function allocateProportional(total: number, weights: number[]): number[] {
  assertInt(total, 'total');
  if (weights.length === 0) throw new AmountError('no weights');
  weights.forEach((w) => {
    assertInt(w, 'weight');
    if (w < 0) throw new AmountError('negative weight');
  });
  const sumW = weights.reduce((s, w) => s + w, 0);
  if (sumW === 0) throw new AmountError('weights sum to zero');
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = weights.map((w) => Number((BigInt(abs) * BigInt(w)) / BigInt(sumW)));
  const rem = weights.map((w, i) => ({
    i,
    r: (BigInt(abs) * BigInt(w)) % BigInt(sumW),
  }));
  let left = abs - base.reduce((s, x) => s + x, 0);
  rem.sort((x, y) => (x.r === y.r ? x.i - y.i : x.r > y.r ? -1 : 1));
  for (let k = 0; left > 0; k++, left--) base[rem[k % rem.length]!.i]! += 1;
  return base.map((x) => x * sign);
}

/** Parse a decimal string with up to `scale` fraction digits into an integer of minor units. */
export function parseDecimal(input: string, scale: number): number {
  const s = input.replace(/[,\s]/g, '').replace(/^LKR/i, '').replace(/^Rs\.?/i, '');
  const m = /^(-)?(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) throw new AmountError(`invalid number: "${input}"`);
  const frac = m[3] ?? '';
  if (frac.length > scale) throw new AmountError(`too many decimal places (max ${scale}): "${input}"`);
  const digits = m[2]! + frac.padEnd(scale, '0');
  const v = Number(digits);
  assertInt(v, 'parsed value');
  return m[1] ? -v : v;
}

export function formatDecimal(value: number, scale: number, minFraction = scale): string {
  assertInt(value, 'value');
  const neg = value < 0;
  const abs = Math.abs(value).toString().padStart(scale + 1, '0');
  const intPart = scale ? abs.slice(0, -scale) : abs;
  let frac = scale ? abs.slice(-scale) : '';
  while (frac.length > minFraction && frac.endsWith('0')) frac = frac.slice(0, -1);
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${grouped}${frac ? '.' + frac : ''}`;
}

export const parseLkr = (s: string) => parseDecimal(s, 2);
export const formatLkr = (cents: number, withSymbol = true) =>
  `${withSymbol ? 'LKR ' : ''}${formatDecimal(cents, 2)}`;

/** Quantities of divisible goods use milli-units (1 kg = 1000). */
export const parseQty = (s: string) => parseDecimal(s, 3);
export const formatQty = (milli: number) => formatDecimal(milli, 3, 0);

/** Weights in grams. */
export const parseKg = (s: string) => parseDecimal(s, 3);
export const formatKg = (g: number) => formatDecimal(g, 3, 0);

/** Basis points: 10000 = 100 %. */
export const formatPercentBp = (bp: number) => `${formatDecimal(bp, 2)} %`;

/** line total for per-unit pricing where quantity is in milli-units. */
export const lineTotalPerUnit = (quantityMilli: number, unitPriceCents: number) =>
  mulDivRound(quantityMilli, unitPriceCents, 1000);

/** line total for per-kg pricing where weight is in grams. */
export const lineTotalPerKg = (weightG: number, pricePerKgCents: number) =>
  mulDivRound(weightG, pricePerKgCents, 1000);

/** yield in basis points = dressed / live * 10000 */
export const yieldBp = (dressedG: number, liveG: number) => mulDivRound(dressedG, 10000, liveG);
