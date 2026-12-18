import { mulDivRound, type CommandInput } from '@farm/shared';
import type { CommandContext } from '../engine/context';
import type { Db } from '../db';
import { first } from '../db';
import { invalid } from '../lib/errors';

export type Formula = 'direct' | 'divide_by_yield' | 'multiply_by_yield' | 'markup';

/**
 * The owner has NOT yet confirmed the formula (brief §13, Q1). All supported variants are
 * implemented; which one applies is a versioned pricing rule the owner selects and confirms.
 *   direct            rate = market price
 *   divide_by_yield   rate = market price / yield     (e.g. live price per kg -> dressed price per kg)
 *   multiply_by_yield rate = market price x yield
 *   markup            rate = market price + markupCents + market price x markupBp
 */
export function computeRate(formula: Formula, marketCents: number, yieldBp: number | null | undefined, params: { markupCents?: number; markupBp?: number } = {}) {
  switch (formula) {
    case 'direct':
      return marketCents;
    case 'divide_by_yield':
      if (!yieldBp) throw invalid('Yield % is required for this pricing formula');
      return mulDivRound(marketCents, 10000, yieldBp);
    case 'multiply_by_yield':
      if (!yieldBp) throw invalid('Yield % is required for this pricing formula');
      return mulDivRound(marketCents, yieldBp, 10000);
    case 'markup':
      return marketCents + (params.markupCents ?? 0) + mulDivRound(marketCents, params.markupBp ?? 0, 10000);
  }
}

export async function activeRuleVersion(db: Db, orgId: string, productType: string, date: string) {
  const versioned = await first<{ id: string | null; formula: Formula; params_json: string; version: number; confirmed_by_owner: number }>(
    db,
    `SELECT v.id, v.formula, v.params_json, v.version, v.confirmed_by_owner
       FROM pricing_rule_versions v JOIN pricing_rules r ON r.id = v.rule_id
      WHERE r.org_id = ? AND r.product_type = ? AND r.is_active = 1 AND v.effective_from <= ?
      ORDER BY v.effective_from DESC, v.version DESC LIMIT 1`,
    orgId,
    productType,
    date,
  );
  if (versioned && versioned.confirmed_by_owner) return versioned;
  try {
    const setting = await first<{ value_json: string; needs_confirmation: number }>(
      db,
      `SELECT value_json, needs_confirmation FROM settings WHERE org_id = ? AND key = 'pricing.default_formula'`,
      orgId,
    );
    if (setting && (setting.needs_confirmation === 0 || !versioned)) {
      return {
        id: versioned?.id ?? null,
        formula: JSON.parse(setting.value_json) as Formula,
        params_json: versioned?.params_json ?? '{}',
        version: versioned?.version ?? 0,
        confirmed_by_owner: setting.needs_confirmation === 0 ? 1 : 0,
      };
    }
  } catch {
    // Minimal unit-test schemas may omit the settings table
  }
  return versioned;
}

export async function pricingVersionCreate(ctx: CommandContext, v: CommandInput<'pricing.version.create'>) {
  let rule = await ctx.first<{ id: string }>('SELECT id FROM pricing_rules WHERE org_id = ? AND product_type = ? AND name = ?', ctx.orgId, v.productType, v.ruleName);
  let ruleId = rule?.id;
  if (!ruleId) {
    ruleId = ctx.newId();
    ctx.insert('pricing_rules', { id: ruleId, org_id: ctx.orgId, product_type: v.productType, name: v.ruleName, created_at: ctx.now });
  }
  const max = rule ? await ctx.first<{ m: number }>('SELECT MAX(version) AS m FROM pricing_rule_versions WHERE rule_id = ?', ruleId) : null;
  const version = (max?.m ?? 0) + 1;
  ctx.insert('pricing_rule_versions', {
    id: v.id, rule_id: ruleId, version, formula: v.formula, params_json: JSON.stringify(v.params), effective_from: v.effectiveFrom,
    confirmed_by_owner: v.confirmedByOwner ? 1 : 0, created_by: ctx.userId, created_at: ctx.now,
  });
  ctx.audit('pricing.version.create', 'pricing_rule', ruleId, v);
  return { ruleId, versionId: v.id, version };
}

/** Records the day's market price and the computed selling rate. Earlier entries for the day are superseded, never changed. */
export async function dailyPriceSet(ctx: CommandContext, p: CommandInput<'price.daily.set'>) {
  const ver = p.ruleVersionId
    ? await ctx.mustGet<{ id: string; formula: Formula; params_json: string }>(
        'Pricing rule version',
        `SELECT v.id, v.formula, v.params_json FROM pricing_rule_versions v JOIN pricing_rules r ON r.id = v.rule_id WHERE v.id = ? AND r.org_id = ?`,
        p.ruleVersionId,
        ctx.orgId,
      )
    : await activeRuleVersion(ctx.db, ctx.orgId, p.productType, p.date);
  const formula: Formula = ver?.formula ?? 'direct';
  const rate = computeRate(formula, p.marketPriceCents, p.yieldBp, ver ? JSON.parse(ver.params_json) : {});
  const prev = await ctx.first<{ id: string }>(
    'SELECT id FROM daily_prices WHERE org_id = ? AND price_date = ? AND product_type = ? AND superseded_by_id IS NULL',
    ctx.orgId,
    p.date,
    p.productType,
  );
  ctx.insert('daily_prices', {
    id: p.id, org_id: ctx.orgId, price_date: p.date, product_type: p.productType, market_price_cents: p.marketPriceCents,
    price_unit: p.priceUnit, price_basis: p.priceBasis, yield_bp: p.yieldBp ?? null, rule_version_id: ver?.id ?? null,
    calculated_rate_cents: rate, rate_unit: p.priceUnit, notes: p.notes ?? null, created_by: ctx.userId, created_at: ctx.now,
  });
  if (prev) ctx.add('UPDATE daily_prices SET superseded_by_id = ? WHERE id = ?', p.id, prev.id);
  ctx.audit('price.daily.set', 'daily_price', p.id, { formula, rate });
  return { dailyPriceId: p.id, formula, calculatedRateCents: rate, supersededId: prev?.id ?? null };
}
