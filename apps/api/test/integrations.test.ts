import { describe, expect, it } from 'vitest';
import { uuidv7 } from '@farm/shared';
import { executeCommand } from '../src/engine/runner';
import { changePassword, login, requestPasswordReset, resetPassword, updateProfile } from '../src/http/auth';
import { reportHtml } from '../src/http/documents';
import { enforceRateLimit } from '../src/lib/rateLimit';
import { predictiveAnalytics } from '../src/queries/predictions';
import { autoPostRecurringExpenses, generateNotifications, sendSmsForNotes } from '../src/scheduler';
import { TestDb, setup } from './helpers';

describe('integrations, rate limiting & scheduler', () => {
  it('creates and rotates external integration keys', async () => {
    const { db, ids, ok } = await setup();
    const id = uuidv7();
    const res = (await ok('integration.create', {
      id,
      kind: 'shop',
      name: 'Colombo Outlet',
      businessUnitId: ids.farm,
    })) as { integrationId: string; apiKey: string };
    expect(res.integrationId).toBe(id);
    expect(res.apiKey.startsWith('fmk_')).toBe(true);

    const rot = (await ok('integration.update', {
      id,
      rotateKey: true,
      status: 'disabled',
    })) as { apiKey?: string };
    expect(rot.apiKey?.startsWith('fmk_')).toBe(true);
    expect(rot.apiKey).not.toBe(res.apiKey);
    const row = db.q<{ status: string }>('SELECT status FROM external_integrations WHERE id = ?', id)[0]!;
    expect(row.status).toBe('disabled');
  });

  it('enforces D1 rate limiting per window', async () => {
    const db = new TestDb();
    await enforceRateLimit(db, 'login:ip:1.2.3.4', 2, 60, 100_000);
    await enforceRateLimit(db, 'login:ip:1.2.3.4', 2, 60, 101_000);
    await expect(enforceRateLimit(db, 'login:ip:1.2.3.4', 2, 60, 102_000)).rejects.toThrow(/Too many attempts/);
    // Next window succeeds
    await enforceRateLimit(db, 'login:ip:1.2.3.4', 2, 60, 180_000);
  });

  it('auto-posts due recurring expenses when recurring.auto_post is enabled', async () => {
    const { db, ids, ok } = await setup();
    const cat = db.q<{ id: string }>(`SELECT id FROM expense_categories LIMIT 1`)[0]!;
    await ok('owner.capital', {
      id: uuidv7(),
      date: '2026-12-01',
      kind: 'contribution',
      moneyAccountId: ids.farmCash,
      amountCents: 500_000,
    });
    const recId = uuidv7();
    await ok('recurring.create', {
      id: recId,
      categoryId: cat.id,
      description: 'Farm Internet',
      amountCents: 250_000,
      frequency: 'monthly',
      nextDueDate: '2026-12-03',
      split: [{ businessUnitId: ids.farm, shareBp: 10000 }],
    });

    // Disabled by default
    const skipped = await autoPostRecurringExpenses(db, '2026-12-03', (_o, a, req) =>
      executeCommand(db, { ...a, permissions: new Set(a.permissions) }, req),
    );
    expect(skipped).toBe(0);

    // Enable recurring.auto_post
    await ok('settings.update', { key: 'recurring.auto_post', value: true, confirm: true });
    const posted = await autoPostRecurringExpenses(db, '2026-12-03', (_o, a, req) =>
      executeCommand(db, { ...a, permissions: new Set(a.permissions) }, req),
    );
    expect(posted).toBe(1);
    const rec = db.q<{ next_due_date: string }>('SELECT next_due_date FROM recurring_expenses WHERE id = ?', recId)[0]!;
    expect(rec.next_due_date).toBe('2027-01-03');
  });

  it('dispatches SMS only for rules with sms channel', async () => {
    const { db, actor } = await setup();
    await db.prepare('UPDATE users SET phone = ? WHERE id = ?').bind('+94771234567', actor.userId).run();
    await db.prepare(`UPDATE reminder_rules SET channels = 'push,sms' WHERE org_id = ? AND kind = 'daily_mortality'`).bind(actor.orgId).run();
    const notes = await generateNotifications(db, '2026-12-03');
    const sent: { to: string; text: string }[] = [];
    await sendSmsForNotes(db, notes, {
      async send(to, text) {
        sent.push({ to, text });
      },
    });
    expect(sent.some((m) => m.to === '+94771234567' && m.text.includes('mortality'))).toBe(true);
  });

  it('supports password recovery, reset, profile update, and password change', async () => {
    const { db, actor } = await setup();
    await updateProfile(db, actor, { fullName: 'Owner Updated', phone: '+94770001122' });
    const req = await requestPasswordReset(db, 'owner@test.lk');
    expect(req.token).toBeTruthy();
    expect(req.phone).toBe('+94770001122');

    await resetPassword(db, { token: req.token!, newPassword: 'new-long-password-123' });
    const logged = await login(db, { secret: 'test-secret', accessTtl: 900, refreshDays: 30 }, { email: 'owner@test.lk', password: 'new-long-password-123' });
    expect(logged.user.fullName).toBe('Owner Updated');

    await changePassword(db, actor, { currentPassword: 'new-long-password-123', newPassword: 'another-long-password' });
    const logged2 = await login(db, { secret: 'test-secret', accessTtl: 900, refreshDays: 30 }, { email: 'owner@test.lk', password: 'another-long-password' });
    expect(logged2.accessToken).toBeTruthy();
  });

  it('supports FIFO inventory costing when configured', async () => {
    const { ok, ids, vendor, feedItem } = await setup();
    await ok('settings.update', { key: 'inventory.costing_method', value: 'fifo', confirm: true });
    const v = await vendor('Feed Co');
    const item = await feedItem('Starter');
    // 10 kg @ 100 LKR (10,000 cents/kg) = 100,000 cents
    await ok('purchase.create', {
      id: uuidv7(),
      partyId: v,
      date: '2026-11-01',
      lines: [{ type: 'inventory', itemId: item, quantityMilli: 10_000, unitPriceCents: 10_000 }],
    });
    // 10 kg @ 200 LKR (20,000 cents/kg) = 200,000 cents
    await ok('purchase.create', {
      id: uuidv7(),
      partyId: v,
      date: '2026-11-02',
      lines: [{ type: 'inventory', itemId: item, quantityMilli: 10_000, unitPriceCents: 20_000 }],
    });
    // Consume 12 kg: FIFO takes 10 kg @ 100 + 2 kg @ 200 = 140,000 cents
    const res = await ok('stock.consume', {
      id: uuidv7(),
      itemId: item,
      fromBusinessUnitId: ids.farm,
      quantityMilli: 12_000,
      kind: 'farm_consumption',
      date: '2026-11-03',
    });
    expect(res.costCents).toBe(140_000);
  });

  it('gates predictive analytics on minimum historical samples and renders report HTML', async () => {
    const { db, actor } = await setup();
    const pred = await predictiveAnalytics(db, actor.orgId, '2026-12-03');
    expect(pred.isProjection).toBe(true);
    expect(pred.batchProjections).toEqual([]);
    expect(pred.feedForecast.sufficientData).toBe(false);

    const html = reportHtml('Test Farm', 'profit-loss', '2026-12-01', '2026-12-03', { revenue_cents: 150_000, rows: [{ account: 'Sales', amount_cents: 150_000 }] });
    expect(html).toContain('Test Farm');
    expect(html).toContain('PROFIT-LOSS');
    expect(html).toContain('1,500.00');
  });
});
