import { commandPermissions, commandSchemas, uuidv7, type CommandName } from '@farm/shared';
import type { Db } from '../db';
import { AppError, forbidden, invalid, mapDbError } from '../lib/errors';
import { sha256Hex } from '../lib/crypto';
import { handlers } from '../modules/registry';
import { CommandContext, type Actor } from './context';

export interface CommandRequest {
  name: string;
  payload: unknown;
  idempotencyKey: string;
  deviceId?: string | null;
  clientCreatedAt?: string | null;
  requestId?: string | null;
}

export interface CommandResponse {
  status: number;
  body:
    | { ok: true; replayed: boolean; result: unknown }
    | { ok: false; error: { code: string; message: string; details?: unknown } };
}

const isCommand = (n: string): n is CommandName => n in commandSchemas;

/**
 * Runs one command atomically and idempotently.
 * MUST be called from inside the organisation's OrgWriter Durable Object (or a test) so that
 * read-validate-write sequences for one organisation never interleave.
 */
export async function executeCommand(db: Db, actor: Actor, req: CommandRequest): Promise<CommandResponse> {
  const fail = async (e: AppError): Promise<CommandResponse> => {
    await logSync(db, actor, req, e.code === 'IDEMPOTENCY_KEY_REUSED' ? 'conflict' : 'rejected', e.code);
    return { status: e.status, body: { ok: false, error: { code: e.code, message: e.message, details: e.details } } };
  };

  if (!isCommand(req.name)) return fail(new AppError('UNKNOWN_COMMAND', `Unknown command ${req.name}`, 404));
  if (!req.idempotencyKey || req.idempotencyKey.length < 8 || req.idempotencyKey.length > 100)
    return fail(invalid('idempotencyKey (8-100 chars) is required'));

  const parsed = commandSchemas[req.name].safeParse(req.payload);
  if (!parsed.success) return fail(invalid('Invalid payload', parsed.error.issues));
  const input = parsed.data;

  const perm = commandPermissions[req.name];
  if (perm && !actor.permissions.has(perm)) return fail(forbidden(perm));

  const requestHash = await sha256Hex(JSON.stringify([req.name, input]));
  const existing = await db
    .prepare('SELECT command, request_hash, response_json FROM idempotency_records WHERE org_id = ? AND key = ?')
    .bind(actor.orgId, req.idempotencyKey)
    .first<{ command: string; request_hash: string; response_json: string }>();
  if (existing) {
    if (existing.request_hash !== requestHash)
      return fail(new AppError('IDEMPOTENCY_KEY_REUSED', 'This idempotency key was already used for a different request', 409));
    await logSync(db, actor, req, 'replayed', null);
    return { status: 200, body: { ok: true, replayed: true, result: JSON.parse(existing.response_json) } };
  }

  const ctx = new CommandContext(db, actor, req.requestId ?? null);
  let result: unknown;
  try {
    result = await (handlers[req.name] as (c: CommandContext, i: unknown) => Promise<unknown>)(ctx, input);
  } catch (e) {
    if (e instanceof AppError) return fail(e);
    const mapped = mapDbError(e);
    if (mapped) return fail(mapped);
    throw e;
  }

  ctx.sequenceStatements();
  ctx.audit(`command:${req.name}`, 'command', null, { idempotencyKey: req.idempotencyKey });
  for (const a of ctx.audits) {
    ctx.insert('audit_logs', {
      id: uuidv7(),
      org_id: actor.orgId,
      user_id: actor.userId,
      action: a.action,
      entity_type: a.entityType,
      entity_id: a.entityId,
      data_json: a.data === undefined ? null : JSON.stringify(a.data),
      request_id: req.requestId ?? null,
      created_at: ctx.now,
    });
  }
  ctx.insert('idempotency_records', {
    org_id: actor.orgId,
    key: req.idempotencyKey,
    command: req.name,
    request_hash: requestHash,
    response_json: JSON.stringify(result ?? null),
    user_id: actor.userId,
    created_at: ctx.now,
  });
  ctx.insert('sync_events', {
    id: uuidv7(),
    org_id: actor.orgId,
    user_id: actor.userId,
    device_id: req.deviceId ?? null,
    command: req.name,
    idempotency_key: req.idempotencyKey,
    outcome: 'applied',
    client_created_at: req.clientCreatedAt ?? null,
    received_at: ctx.now,
  });

  try {
    await db.batch(ctx.stmts);
  } catch (e) {
    const mapped = mapDbError(e);
    if (mapped) return fail(mapped);
    throw e;
  }
  return { status: 201, body: { ok: true, replayed: false, result: result ?? null } };
}

async function logSync(db: Db, actor: Actor, req: CommandRequest, outcome: string, code: string | null) {
  try {
    await db
      .prepare(
        `INSERT INTO sync_events (id, org_id, user_id, device_id, command, idempotency_key, outcome, error_code, client_created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(uuidv7(), actor.orgId, actor.userId, req.deviceId ?? null, req.name, req.idempotencyKey ?? '', outcome, code, req.clientCreatedAt ?? null)
      .run();
  } catch {
    /* logging must never mask the real outcome */
  }
}
