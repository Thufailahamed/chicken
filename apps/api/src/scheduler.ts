import { uuidv7, formatLkr, PERMISSIONS } from '@farm/shared';
import type { Db } from './db';
import { all, first } from './db';
import type { CommandRequest, CommandResponse } from './engine/runner';
import { addDays, colomboToday } from './lib/time';

/**
 * Daily cron: turns reminder rules into notifications (deduplicated per day/entity) and pushes them
 * through Expo push. SMS is a pluggable channel (see SmsSender) to be wired to a Sri Lankan gateway.
 */
export interface SmsSender {
  send(to: string, text: string): Promise<void>;
}

export class WebhookSmsSender implements SmsSender {
  constructor(private url: string, private apiKey?: string) {}
  async send(to: string, text: string): Promise<void> {
    await fetch(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({ to, text }),
    }).catch(() => undefined);
  }
}

interface Note {
  orgId: string;
  kind: string;
  title: string;
  body: string;
  entityType?: string;
  entityId?: string;
  dedupe: string;
}

export async function generateNotifications(db: Db, today = colomboToday()): Promise<Note[]> {
  const notes: Note[] = [];
  const rules = await all<{ org_id: string; kind: string; config_json: string }>(db, 'SELECT org_id, kind, config_json FROM reminder_rules WHERE is_active = 1');
  for (const r of rules) {
    const cfg = JSON.parse(r.config_json) as Record<string, number>;
    const org = r.org_id;
    if (r.kind === 'batch_maturity') {
      const rows = await all<{ id: string; batch_no: string; due: string }>(
        db,
        `SELECT * FROM (SELECT id, batch_no, date(purchase_date, '+' || (expected_growth_days - age_days_at_purchase) || ' days') AS due
           FROM chicken_batches WHERE org_id = ? AND status = 'active') WHERE due <= ?`,
        org, addDays(today, cfg.daysBefore ?? 3),
      );
      for (const b of rows)
        notes.push({ orgId: org, kind: r.kind, title: `Batch ${b.batch_no} maturing`, body: `Expected maturity ${b.due}`, entityType: 'chicken_batch', entityId: b.id, dedupe: `mat:${b.id}` });
    }
    if (r.kind === 'feed_low') {
      const rows = await all<{ id: string; name: string; q: number; unit: string }>(
        db,
        `SELECT i.id, i.name, i.unit, COALESCE(SUM(m.quantity_milli), 0) AS q FROM inventory_items i LEFT JOIN inventory_movements m ON m.item_id = i.id
          WHERE i.org_id = ? AND i.status = 'active' AND i.reorder_level_milli IS NOT NULL GROUP BY i.id HAVING q <= i.reorder_level_milli`,
        org,
      );
      for (const i of rows)
        notes.push({ orgId: org, kind: r.kind, title: `Low stock: ${i.name}`, body: `${i.q / 1000} ${i.unit} left`, entityType: 'inventory_item', entityId: i.id, dedupe: `low:${i.id}:${today}` });
    }
    if (r.kind === 'cheque_due') {
      const rows = await all<{ id: string; cheque_no: string; amount_cents: number; cheque_date: string; direction: string }>(
        db,
        `SELECT id, cheque_no, amount_cents, cheque_date, direction FROM cheques WHERE org_id = ? AND status IN ('pending','deposited') AND cheque_date <= ?`,
        org, addDays(today, cfg.daysBefore ?? 1),
      );
      for (const c of rows)
        notes.push({ orgId: org, kind: r.kind, title: `Cheque ${c.cheque_no} due ${c.cheque_date}`, body: `${c.direction} ${formatLkr(c.amount_cents)}`, entityType: 'cheque', entityId: c.id, dedupe: `chq:${c.id}` });
    }
    if (r.kind === 'buyer_outstanding' || r.kind === 'vendor_payment') {
      const isSale = r.kind === 'buyer_outstanding';
      const cutoff = isSale ? addDays(today, -(cfg.overdueDays ?? 7)) : addDays(today, cfg.daysBeforeDue ?? 2);
      const rows = await all<{ id: string; ref_no: string; name: string; outstanding: number }>(
        db,
        `SELECT d.id, d.ref_no, p.name, d.total_cents - COALESCE((SELECT SUM(a.amount_cents) FROM settlement_allocations a
                  WHERE a.document_id = d.id AND NOT EXISTS (SELECT 1 FROM reversals x WHERE x.source_type = 'settlement' AND x.source_id = a.settlement_id)), 0) AS outstanding
           FROM ${isSale ? 'sales' : 'purchases'} d JOIN parties p ON p.id = d.party_id
          WHERE d.org_id = ? AND COALESCE(d.due_date, d.${isSale ? 'sale_date' : 'purchase_date'}) <= ?
            AND NOT EXISTS (SELECT 1 FROM reversals x WHERE x.source_type = '${isSale ? 'sale' : 'purchase'}' AND x.source_id = d.id)
            AND outstanding > 0`,
        org, cutoff,
      );
      for (const d of rows)
        notes.push({
          orgId: org, kind: r.kind, title: isSale ? `${d.name} owes ${formatLkr(d.outstanding)}` : `Pay ${d.name} ${formatLkr(d.outstanding)}`,
          body: `${d.ref_no}`, entityType: isSale ? 'sale' : 'purchase', entityId: d.id, dedupe: `${r.kind}:${d.id}:${today}`,
        });
    }
    if (r.kind === 'cage_capacity') {
      const rows = await all<{ id: string; name: string; occ: number; capacity: number }>(
        db,
        `SELECT c.id, c.name, c.capacity, COALESCE(SUM(m.quantity), 0) AS occ FROM cages c LEFT JOIN chicken_movements m ON m.cage_id = c.id
          WHERE c.org_id = ? GROUP BY c.id HAVING occ * 10000 >= c.capacity * ?`,
        org, cfg.thresholdBp ?? 9000,
      );
      for (const c of rows)
        notes.push({ orgId: org, kind: r.kind, title: `${c.name} nearly full`, body: `${c.occ}/${c.capacity} birds`, entityType: 'cage', entityId: c.id, dedupe: `cap:${c.id}:${today}` });
    }
    if (r.kind === 'daily_mortality') {
      const done = await all(db, 'SELECT 1 FROM mortality_records WHERE org_id = ? AND record_date = ? LIMIT 1', org, today);
      if (!done.length) notes.push({ orgId: org, kind: r.kind, title: 'Record today’s mortality', body: 'No mortality entry yet for today (enter 0 if none died).', dedupe: `mort:${today}` });
    }
    if (r.kind === 'recurring_expense') {
      const rows = await all<{ id: string; description: string; amount_cents: number; next_due_date: string }>(
        db,
        'SELECT id, description, amount_cents, next_due_date FROM recurring_expenses WHERE org_id = ? AND is_active = 1 AND next_due_date <= ?',
        org, addDays(today, cfg.daysBefore ?? 2),
      );
      for (const x of rows)
        notes.push({ orgId: org, kind: r.kind, title: `${x.description} due ${x.next_due_date}`, body: formatLkr(x.amount_cents), entityType: 'recurring_expense', entityId: x.id, dedupe: `rec:${x.id}:${x.next_due_date}` });
    }
  }
  if (notes.length)
    await db.batch(
      notes.map((n) =>
        db
          .prepare(
            `INSERT INTO notifications (id, org_id, kind, title, body, entity_type, entity_id, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (org_id, dedupe_key) DO NOTHING`,
          )
          .bind(uuidv7(), n.orgId, n.kind, n.title, n.body, n.entityType ?? null, n.entityId ?? null, n.dedupe),
      ),
    );
  return notes;
}

export async function pushToOrg(db: Db, notes: Note[]) {
  const byOrg = new Map<string, Note[]>();
  for (const n of notes) byOrg.set(n.orgId, [...(byOrg.get(n.orgId) ?? []), n]);
  for (const [org, list] of byOrg) {
    const tokens = await all<{ token: string }>(
      db,
      `SELECT t.token FROM push_tokens t JOIN memberships m ON m.user_id = t.user_id WHERE m.org_id = ? AND m.status = 'active'`,
      org,
    );
    if (!tokens.length) continue;
    const messages = tokens.flatMap((t) => list.slice(0, 20).map((n) => ({ to: t.token, title: n.title, body: n.body, data: { entityType: n.entityType, entityId: n.entityId } })));
    for (let i = 0; i < messages.length; i += 100)
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(messages.slice(i, i + 100)),
      }).catch(() => undefined);
  }
}

export async function sendSmsForNotes(db: Db, notes: Note[], sms: SmsSender) {
  if (!notes.length) return;
  const rules = await all<{ org_id: string; kind: string; channels: string }>(
    db,
    `SELECT org_id, kind, channels FROM reminder_rules WHERE is_active = 1 AND channels LIKE '%sms%'`,
  );
  const enabled = new Set(rules.map((r) => `${r.org_id}:${r.kind}`));
  const byOrg = new Map<string, Note[]>();
  for (const n of notes) {
    if (enabled.has(`${n.orgId}:${n.kind}`)) byOrg.set(n.orgId, [...(byOrg.get(n.orgId) ?? []), n]);
  }
  for (const [org, list] of byOrg) {
    const phones = await all<{ phone: string }>(
      db,
      `SELECT DISTINCT u.phone FROM memberships m JOIN users u ON u.id = m.user_id JOIN roles r ON r.id = m.role_id
        WHERE m.org_id = ? AND m.status = 'active' AND u.status = 'active' AND u.phone IS NOT NULL AND u.phone <> '' AND r.key IN ('owner','manager')`,
      org,
    );
    for (const p of phones) {
      for (const n of list.slice(0, 5)) await sms.send(p.phone, `${n.title}: ${n.body}`);
    }
  }
}

export async function autoPostRecurringExpenses(
  db: Db,
  today: string,
  runCommand: (orgId: string, actor: { orgId: string; userId: string | null; permissions: string[] }, req: CommandRequest) => Promise<CommandResponse>,
): Promise<number> {
  const orgs = await all<{ org_id: string }>(
    db,
    `SELECT org_id FROM settings WHERE key = 'recurring.auto_post' AND value_json = 'true'`,
  );
  let posted = 0;
  for (const { org_id: orgId } of orgs) {
    const due = await all<{ id: string; next_due_date: string }>(
      db,
      `SELECT id, next_due_date FROM recurring_expenses WHERE org_id = ? AND is_active = 1 AND next_due_date <= ?`,
      orgId,
      today,
    );
    if (!due.length) continue;
    const acc = await first<{ id: string }>(
      db,
      `SELECT m.id FROM money_accounts m JOIN business_units b ON b.id = m.business_unit_id
        WHERE m.org_id = ? AND m.is_active = 1 AND m.kind = 'cash'
        ORDER BY CASE b.kind WHEN 'farm' THEN 0 ELSE 1 END, m.created_at LIMIT 1`,
      orgId,
    );
    if (!acc) continue;
    const owner = await first<{ user_id: string }>(
      db,
      `SELECT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id
        WHERE m.org_id = ? AND m.status = 'active' AND r.key = 'owner' LIMIT 1`,
      orgId,
    );
    const actor = { orgId, userId: owner?.user_id ?? null, permissions: [...PERMISSIONS] };
    for (const r of due) {
      const res = await runCommand(orgId, actor, {
        name: 'recurring.post',
        idempotencyKey: `auto-rec:${r.id}:${r.next_due_date}`,
        payload: { recurringId: r.id, expenseId: uuidv7(), date: today, moneyAccountId: acc.id },
      });
      if (res.body.ok) posted++;
    }
  }
  return posted;
}
