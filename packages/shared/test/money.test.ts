import { describe, expect, it } from 'vitest';
import { allocateProportional, formatLkr, lineTotalPerKg, mulDivRound, parseLkr, parseQty, yieldBp } from '../src/money';
import { commandSchemas } from '../src/commands';

describe('money', () => {
  it('parses and formats LKR without floats', () => {
    expect(parseLkr('1,234.50')).toBe(123450);
    expect(parseLkr('Rs. 10')).toBe(1000);
    expect(() => parseLkr('1.234')).toThrow();
    expect(() => parseLkr('abc')).toThrow();
    expect(formatLkr(123450)).toBe('LKR 1,234.50');
    expect(formatLkr(-5)).toBe('LKR -0.05');
    expect(parseQty('2.5')).toBe(2500);
  });
  it('rounds half away from zero exactly', () => {
    expect(mulDivRound(1, 1, 2)).toBe(1);
    expect(mulDivRound(-1, 1, 2)).toBe(-1);
    expect(mulDivRound(10, 1, 3)).toBe(3);
    expect(mulDivRound(9_007_199_254, 1000, 1000)).toBe(9_007_199_254);
    expect(lineTotalPerKg(2_345, 750_00)).toBe(1_758_75); // 2.345 kg x 750.00
    expect(yieldBp(1_450, 2_000)).toBe(7250);
  });
  it('proportional allocation always sums exactly', () => {
    expect(allocateProportional(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateProportional(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    for (let i = 0; i < 200; i++) {
      const w = Array.from({ length: 1 + (i % 7) }, (_, k) => (k * 37 + i) % 101);
      if (w.every((x) => x === 0)) continue;
      const total = i * 9973;
      expect(allocateProportional(total, w).reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});

describe('command schemas', () => {
  it('rejects settlement allocations above the amount and missing account', () => {
    const base = { id: '0190f5e0-0000-7000-8000-000000000001', direction: 'in', partyId: '0190f5e0-0000-7000-8000-000000000002', date: '2026-11-01', method: 'cash', amountCents: 100 };
    expect(commandSchemas['settlement.create'].safeParse(base).success).toBe(false);
    expect(commandSchemas['settlement.create'].safeParse({ ...base, moneyAccountId: base.id }).success).toBe(true);
    expect(
      commandSchemas['settlement.create'].safeParse({ ...base, moneyAccountId: base.id, allocations: [{ documentType: 'sale', documentId: base.id, amountCents: 101 }] }).success,
    ).toBe(false);
  });
});
