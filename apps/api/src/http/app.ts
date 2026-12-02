import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { uuidv7, type Permission } from '@farm/shared';
import { asDb, type Env } from '../env';
import type { Actor } from '../engine/context';
import { bootstrapOrganization } from '../engine/bootstrap';
import { AppError } from '../lib/errors';
import { colomboToday } from '../lib/time';
import * as L from '../queries/lists';
import * as R from '../queries/reports';
import { cageBatches, suggestMortalityAllocation } from '../modules/poultry';
import { activeRuleVersion, computeRate } from '../modules/pricing';
import type { SerializedActor } from '../do/OrgWriter';
import type { CommandRequest, CommandResponse } from '../engine/runner';
import { authenticate, login, logout, me, refresh } from './auth';
import { invoiceHtml, statementHtml } from './documents';

type Vars = { actor: Actor; requestId: string };
type C = Context<{ Bindings: Env; Variables: Vars }>;

export const app = new Hono<{ Bindings: Env; Variables: Vars }>();

const cfg = (env: Env) => ({
  secret: env.JWT_SECRET,
  accessTtl: Number(env.ACCESS_TOKEN_TTL_SECONDS ?? 900),
  refreshDays: Number(env.REFRESH_TOKEN_TTL_DAYS ?? 30),
});

app.use('*', async (c, next) => {
  c.set('requestId', c.req.header('cf-ray') ?? uuidv7());
  await next();
});
app.use('/v1/*', cors({ origin: '*', allowHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Device-Id'] }));

app.onError((e, c) => {
  if (e instanceof AppError) return c.json({ ok: false, error: { code: e.code, message: e.message, details: e.details } }, e.status as 400);
  console.error(e);
  return c.json({ ok: false, error: { code: 'INTERNAL', message: 'Unexpected error', requestId: c.get('requestId') } }, 500);
});

app.get('/health', (c) => c.json({ ok: true, time: new Date().toISOString() }));

// ------------------------------------------------------------------ public auth
app.post('/v1/bootstrap', async (c) => {
  const token = c.req.header('X-Bootstrap-Token');
  if (!c.env.BOOTSTRAP_TOKEN || token !== c.env.BOOTSTRAP_TOKEN) throw new AppError('FORBIDDEN', 'Bootstrap disabled', 403);
  const body = z
    .object({
      organizationName: z.string().min(1).max(120),
      owner: z.object({ email: z.email(), fullName: z.string().min(1).max(120), password: z.string().min(10).max(200) }),
      cages: z.array(z.object({ code: z.string().min(1), name: z.string().min(1), capacity: z.number().int().positive() })).optional(),
    })
    .parse(await c.req.json());
  return c.json({ ok: true, result: await bootstrapOrganization(asDb(c.env.DB), body) }, 201);
});
app.post('/v1/auth/login', async (c) => c.json({ ok: true, result: await login(asDb(c.env.DB), cfg(c.env), await c.req.json()) }));
app.post('/v1/auth/refresh', async (c) => {
  const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(await c.req.json());
  return c.json({ ok: true, result: await refresh(asDb(c.env.DB), cfg(c.env), refreshToken) });
});
app.post('/v1/auth/logout', async (c) => {
  const { refreshToken } = z.object({ refreshToken: z.string() }).parse(await c.req.json());
  await logout(asDb(c.env.DB), refreshToken);
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ authenticated
app.use('/v1/*', async (c, next) => {
  c.set('actor', await authenticate(asDb(c.env.DB), c.env.JWT_SECRET, c.req.header('Authorization')));
  await next();
});

const need = (c: C, ...perms: Permission[]) => {
  const a = c.get('actor');
  if (!perms.some((p) => a.permissions.has(p))) throw new AppError('FORBIDDEN', `Missing permission: ${perms.join(' or ')}`, 403);
  return a.orgId;
};
const db = (c: C) => asDb(c.env.DB);
const range = (c: C) => {
  const today = colomboToday();
  return { from: c.req.query('from') ?? `${today.slice(0, 7)}-01`, to: c.req.query('to') ?? today };
};
/** Typed view of the OrgWriter RPC stub (RPC typing collapses `unknown` results). */
interface WriterStub {
  execute(actor: SerializedActor, req: CommandRequest): Promise<CommandResponse>;
  executeMany(actor: SerializedActor, reqs: CommandRequest[]): Promise<(CommandResponse & { idempotencyKey: string })[]>;
}
const writer = (c: C) => c.env.ORG_WRITER.get(c.env.ORG_WRITER.idFromName(c.get('actor').orgId)) as unknown as WriterStub;
const serial = (a: Actor) => ({ orgId: a.orgId, userId: a.userId, permissions: [...a.permissions] });

app.get('/v1/me', async (c) => c.json({ ok: true, result: await me(db(c), c.get('actor')) }));

// ---- writes: every state change is a command executed in the org's Durable Object
app.post('/v1/commands/:name', async (c) => {
  const body = (await c.req.json()) as { payload?: unknown; idempotencyKey?: string };
  const r = await writer(c).execute(serial(c.get('actor')), {
    name: c.req.param('name'),
    payload: body.payload,
    idempotencyKey: body.idempotencyKey ?? c.req.header('Idempotency-Key') ?? '',
    deviceId: c.req.header('X-Device-Id') ?? null,
    requestId: c.get('requestId'),
  });
  return c.json(r.body, r.status as 200);
});

const syncSchema = z.object({
  deviceId: z.string().max(100).optional(),
  commands: z
    .array(z.object({ name: z.string(), payload: z.unknown(), idempotencyKey: z.string().min(8).max(100), clientCreatedAt: z.string().optional() }))
    .max(100),
});
app.post('/v1/sync', async (c) => {
  const body = syncSchema.parse(await c.req.json());
  const results = await writer(c).executeMany(
    serial(c.get('actor')),
    body.commands.map((x) => ({ ...x, deviceId: body.deviceId ?? null, requestId: c.get('requestId') })),
  );
  return c.json({ ok: true, results: results.map((r) => ({ idempotencyKey: r.idempotencyKey, status: r.status, ...r.body })) });
});

// ---- reads
const ok = (c: C, result: unknown) => c.json({ ok: true, result });

app.get('/v1/business-units', async (c) => ok(c, await L.businessUnits(db(c), c.get('actor').orgId)));
app.get('/v1/parties', async (c) => ok(c, await L.parties(db(c), need(c, 'parties.read'), c.req.query('q'), c.req.query('role'))));
app.get('/v1/parties/:id', async (c) => ok(c, await L.party(db(c), need(c, 'parties.read'), c.req.param('id'))));
app.get('/v1/parties/:id/ledger', async (c) =>
  ok(c, await L.partyLedger(db(c), need(c, 'parties.read'), c.req.param('id'), c.req.query('from') ?? '0000-01-01', c.req.query('to') ?? colomboToday())),
);
app.get('/v1/parties/:id/statement.html', async (c) => {
  const org = need(c, 'parties.read');
  const from = c.req.query('from') ?? '0000-01-01';
  const to = c.req.query('to') ?? colomboToday();
  const p = await L.party(db(c), org, c.req.param('id'));
  if (!p) throw new AppError('NOT_FOUND', 'Party not found', 404);
  const o = await db(c).prepare('SELECT name FROM organizations WHERE id = ?').bind(org).first<{ name: string }>();
  return c.html(statementHtml(o!.name, p, await L.partyLedger(db(c), org, p.id as string, from, to), from, to));
});
app.get('/v1/open-documents', async (c) =>
  ok(c, await L.openDocuments(db(c), need(c, 'settlements.create', 'reports.financial'), c.req.query('partyId') ?? null, (c.req.query('type') ?? 'sale') as 'sale')),
);
app.get('/v1/sales/:id', async (c) => ok(c, await L.saleDocument(db(c), need(c, 'sales.create', 'reports.financial'), c.req.param('id'))));
app.get('/v1/sales/:id/invoice.html', async (c) => {
  const d = await L.saleDocument(db(c), need(c, 'sales.create', 'reports.financial'), c.req.param('id'));
  if (!d) throw new AppError('NOT_FOUND', 'Invoice not found', 404);
  return c.html(invoiceHtml(d));
});

app.get('/v1/cages', async (c) => ok(c, await L.cages(db(c), need(c, 'poultry.read'))));
app.get('/v1/cages/:id/mortality-suggestion', async (c) => {
  need(c, 'mortality.record');
  const qty = Number(c.req.query('quantity') ?? 1);
  const method = (c.req.query('method') ?? 'fifo') as 'fifo';
  return ok(c, suggestMortalityAllocation(await cageBatches(db(c), c.req.param('id')), qty, method));
});
app.get('/v1/batches', async (c) => ok(c, await L.batches(db(c), need(c, 'poultry.read'), c.req.query('status'))));
app.get('/v1/batches/:id', async (c) => ok(c, await L.batchDetail(db(c), need(c, 'poultry.read'), c.req.param('id'))));
app.get('/v1/inventory/items', async (c) => ok(c, await L.inventoryItems(db(c), need(c, 'inventory.read'))));
app.get('/v1/money-accounts', async (c) => ok(c, await L.moneyAccounts(db(c), need(c, 'money.read', 'settlements.create', 'expenses.farm', 'expenses.household'))));
app.get('/v1/cheques', async (c) => ok(c, await L.cheques(db(c), need(c, 'cheques.manage', 'reports.financial'), c.req.query('status'))));
app.get('/v1/expense-categories', async (c) => ok(c, await L.expenseCategories(db(c), c.get('actor').orgId)));
app.get('/v1/workers', async (c) => ok(c, await L.workers(db(c), need(c, 'workers.manage'))));
app.get('/v1/prices', async (c) => {
  const { from, to } = range(c);
  return ok(c, await L.dailyPrices(db(c), need(c, 'pricing.manage', 'sales.create'), from, to));
});
app.get('/v1/pricing-rules', async (c) => ok(c, await L.pricingRules(db(c), need(c, 'pricing.manage'))));
/** Preview the rate before saving; the owner reviews it before using it in a sale. */
app.get('/v1/prices/preview', async (c) => {
  const org = need(c, 'pricing.manage', 'sales.create');
  const product = c.req.query('productType') ?? 'live_chicken';
  const v = await activeRuleVersion(db(c), org, product, c.req.query('date') ?? colomboToday());
  const market = Number(c.req.query('marketPriceCents'));
  const y = c.req.query('yieldBp') ? Number(c.req.query('yieldBp')) : null;
  return ok(c, { formula: v?.formula ?? 'direct', ruleConfirmed: !!v?.confirmed_by_owner, rateCents: computeRate(v?.formula ?? 'direct', market, y, v ? JSON.parse(v.params_json) : {}) });
});
app.get('/v1/users', async (c) => ok(c, await L.members(db(c), need(c, 'users.manage'))));
app.get('/v1/roles', async (c) => ok(c, await L.roles(db(c), need(c, 'users.manage'))));
app.get('/v1/recurring', async (c) => ok(c, await L.recurring(db(c), need(c, 'expenses.household', 'expenses.farm'))));
app.get('/v1/reconciliations', async (c) => ok(c, await L.reconciliations(db(c), need(c, 'money.manage', 'reports.financial'))));
app.get('/v1/transactions', async (c) => {
  const to = c.req.query('to') ?? colomboToday();
  return ok(c, await L.reversibleTransactions(db(c), need(c, 'transactions.reverse'), c.req.query('from') ?? '0000-01-01', to, c.req.query('q')));
});
app.get('/v1/settings', async (c) => ok(c, await L.settings(db(c), c.get('actor').orgId)));
app.get('/v1/notifications', async (c) => ok(c, await L.notifications(db(c), c.get('actor').orgId)));
app.get('/v1/audit', async (c) => ok(c, await L.auditLog(db(c), need(c, 'audit.read'), c.req.query('entityType'), c.req.query('entityId'))));
app.get('/v1/dashboard', async (c) => {
  const { from, to } = range(c);
  const a = c.get('actor');
  const d = await R.dashboard(db(c), a.orgId, from, to);
  // financial figures only for users allowed to see them
  if (!a.permissions.has('reports.financial') && !a.permissions.has('money.read')) return ok(c, { ...d, finance: null });
  return ok(c, d);
});

// ---- reports (JSON or ?format=csv)
const REPORTS: Record<string, { perm: Permission[]; run: (c: C, org: string) => Promise<any> }> = {
  'trial-balance': { perm: ['reports.financial'], run: (c, o) => R.trialBalance(db(c), o, range(c).to) },
  'general-ledger': { perm: ['reports.financial'], run: (c, o) => R.generalLedger(db(c), o, c.req.query('accountId') ?? '', range(c).from, range(c).to) },
  'profit-loss': { perm: ['reports.financial', 'reports.farm'], run: (c, o) => R.profitLoss(db(c), o, range(c).from, range(c).to) },
  'balance-sheet': { perm: ['reports.financial'], run: (c, o) => R.balanceSheet(db(c), o, range(c).to) },
  'cash-flow': { perm: ['reports.financial', 'reports.household'], run: (c, o) => R.cashFlow(db(c), o, range(c).from, range(c).to, c.req.query('businessUnit')) },
  receivables: { perm: ['reports.financial'], run: (c, o) => R.receivables(db(c), o, range(c).to) },
  payables: { perm: ['reports.financial'], run: (c, o) => R.payables(db(c), o, range(c).to) },
  'inventory-valuation': { perm: ['reports.financial', 'inventory.read'], run: (c, o) => R.inventoryValuation(db(c), o, range(c).to) },
  'stock-movements': { perm: ['inventory.read'], run: (c, o) => R.stockMovements(db(c), o, range(c).from, range(c).to, c.req.query('itemId')) },
  'batch-performance': { perm: ['reports.farm'], run: (c, o) => R.batchPerformance(db(c), o) },
  'cage-occupancy': { perm: ['poultry.read'], run: (c, o) => R.cageOccupancy(db(c), o) },
  mortality: { perm: ['reports.farm'], run: (c, o) => R.mortalityReport(db(c), o, range(c).from, range(c).to) },
  feed: { perm: ['reports.farm'], run: (c, o) => R.feedReport(db(c), o, range(c).from, range(c).to) },
  processing: { perm: ['reports.farm'], run: (c, o) => R.processingReport(db(c), o, range(c).from, range(c).to) },
  sales: { perm: ['reports.financial', 'reports.farm'], run: (c, o) => R.salesReport(db(c), o, range(c).from, range(c).to) },
  purchases: { perm: ['reports.financial', 'reports.farm'], run: (c, o) => R.purchasesReport(db(c), o, range(c).from, range(c).to) },
  settlements: { perm: ['reports.financial'], run: (c, o) => R.settlementsReport(db(c), o, range(c).from, range(c).to, c.req.query('direction') as 'in') },
  barter: { perm: ['reports.financial'], run: (c, o) => R.barterReport(db(c), o, range(c).from, range(c).to) },
  household: { perm: ['reports.household'], run: (c, o) => R.householdReport(db(c), o, range(c).from, range(c).to) },
  salaries: { perm: ['reports.financial', 'reports.household'], run: (c, o) => R.salaryReport(db(c), o, range(c).from, range(c).to) },
  combined: { perm: ['reports.financial'], run: (c, o) => R.combinedPosition(db(c), o, range(c).from, range(c).to) },
};
app.get('/v1/reports/:name', async (c) => {
  const def = REPORTS[c.req.param('name')];
  if (!def) throw new AppError('NOT_FOUND', 'Unknown report', 404);
  const data = await def.run(c, need(c, ...def.perm));
  if (c.req.query('format') === 'csv') {
    const rows = Array.isArray(data) ? data : (data.rows ?? data.parties ?? data.items ?? data.categories ?? []);
    c.header('Content-Disposition', `attachment; filename="${c.req.param('name')}.csv"`);
    return c.body(R.toCsv(rows), 200, { 'Content-Type': 'text/csv; charset=utf-8' });
  }
  return ok(c, data);
});

// ---- attachments (R2)
app.post('/v1/attachments', async (c) => {
  const a = c.get('actor');
  const form = await c.req.formData();
  const file = form.get('file') as unknown;
  const entityType = String(form.get('entityType') ?? '');
  const entityId = String(form.get('entityId') ?? '');
  if (!(file instanceof File) || !entityType || !entityId) throw new AppError('VALIDATION_FAILED', 'file, entityType and entityId are required', 422);
  if (file.size > 10 * 1024 * 1024) throw new AppError('VALIDATION_FAILED', 'Max 10 MB', 422);
  if (!/^(image\/(jpeg|png|webp|heic)|application\/pdf)$/.test(file.type)) throw new AppError('VALIDATION_FAILED', 'Only images or PDF', 422);
  const id = uuidv7();
  const key = `${a.orgId}/${entityType}/${id}`;
  await c.env.ATTACHMENTS.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  await c.env.DB.prepare(
    'INSERT INTO attachments (id, org_id, entity_type, entity_id, r2_key, content_type, size_bytes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, a.orgId, entityType, entityId, key, file.type, file.size, a.userId)
    .run();
  return c.json({ ok: true, result: { attachmentId: id } }, 201);
});
app.get('/v1/attachments/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT r2_key, content_type FROM attachments WHERE id = ? AND org_id = ?')
    .bind(c.req.param('id'), c.get('actor').orgId)
    .first<{ r2_key: string; content_type: string }>();
  const obj = row ? await c.env.ATTACHMENTS.get(row.r2_key) : null;
  if (!row || !obj) throw new AppError('NOT_FOUND', 'Attachment not found', 404);
  return new Response(obj.body, { headers: { 'Content-Type': row.content_type, 'Cache-Control': 'private, max-age=300' } });
});
