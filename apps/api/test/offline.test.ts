import { describe, expect, it } from 'vitest';
import { executeCommand } from '../src/engine/runner';
import { D, id, setup } from './helpers';

describe('offline sync & idempotency', () => {
  it('replaying the same command (retry after lost response) applies it once', async () => {
    const t = await setup();
    const v = await t.vendor();
    const req = {
      name: 'purchase.create',
      idempotencyKey: 'outbox-0001-abc',
      payload: { id: id(), partyId: v, date: D, lines: [{ type: 'chicks', quantity: 10, unitPriceCents: 100_00, batch: { id: id() } }] },
    };
    const r1 = await executeCommand(t.db, t.actor, req);
    const r2 = await executeCommand(t.db, t.actor, req);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ ok: true, replayed: true });
    expect(t.db.one('SELECT COUNT(*) AS n FROM purchases').n).toBe(1);
    expect(t.db.q(`SELECT outcome FROM sync_events WHERE idempotency_key = 'outbox-0001-abc' ORDER BY received_at`).map((x) => x.outcome)).toEqual(['applied', 'replayed']);
  });

  it('same key with different payload is a conflict, never an overwrite', async () => {
    const t = await setup();
    const p = (name: string) => ({ name: 'party.create', idempotencyKey: 'key-123456', payload: { id: id(), name, roles: ['buyer'] } });
    await executeCommand(t.db, t.actor, p('A'));
    const r = await executeCommand(t.db, t.actor, p('B'));
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ ok: false, error: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    expect(t.db.q('SELECT name FROM parties').map((x) => x.name)).toEqual(['A']);
  });

  it('same client record id under a new key is rejected as duplicate (no double posting)', async () => {
    const t = await setup();
    const pid = id();
    await t.ok('party.create', { id: pid, name: 'X', roles: ['buyer'] });
    expect(await t.err('party.create', { id: pid, name: 'X', roles: ['buyer'] })).toBe('DUPLICATE');
  });

  it('failed command leaves no partial writes (atomic batch) and is logged as rejected', async () => {
    const t = await setup();
    const v = await t.vendor();
    const b = await t.buyer();
    const { batchId } = await t.buyChicks(v, 5, 100_00);
    await t.allocate(batchId, t.ids.cages[0]!, 5);
    const before = t.db.one('SELECT (SELECT COUNT(*) FROM journal_entries) AS je, (SELECT COUNT(*) FROM chicken_movements) AS cm');
    const code = await t.err('sale.create', {
      id: id(), partyId: b, date: D,
      lines: [
        { type: 'live_chicken', batchId, cageId: t.ids.cages[0]!, headCount: 3, priceBasis: 'per_unit', unitPriceCents: 1 },
        { type: 'live_chicken', batchId, cageId: t.ids.cages[0]!, headCount: 3, priceBasis: 'per_unit', unitPriceCents: 1 },
      ],
    });
    expect(code).toBe('NEGATIVE_BIRD_STOCK'); // pending stock tracked within one command
    expect(t.db.one('SELECT (SELECT COUNT(*) FROM journal_entries) AS je, (SELECT COUNT(*) FROM chicken_movements) AS cm')).toEqual(before);
    expect(t.db.one(`SELECT outcome, error_code FROM sync_events WHERE command = 'sale.create'`)).toEqual({ outcome: 'rejected', error_code: 'NEGATIVE_BIRD_STOCK' });
  });

  it('invalid payload is rejected with field issues', async () => {
    const t = await setup();
    const r = await executeCommand(t.db, t.actor, { name: 'party.create', idempotencyKey: 'abcdefgh1', payload: { id: 'nope', roles: [] } });
    expect(r.status).toBe(422);
  });
});
