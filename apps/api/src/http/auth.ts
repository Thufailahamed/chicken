import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import type { Db } from '../db';
import { all, first } from '../db';
import type { Actor } from '../engine/context';
import { randomToken, sha256Hex, signJwt, verifyJwt, verifyPassword } from '../lib/crypto';
import { AppError } from '../lib/errors';

export const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(200),
  orgId: z.uuid().optional(),
  deviceLabel: z.string().max(80).optional(),
});

interface AuthConfig {
  secret: string;
  accessTtl: number;
  refreshDays: number;
}

async function memberships(db: Db, userId: string) {
  return all<{ org_id: string; org_name: string; role_key: string; role_name: string }>(
    db,
    `SELECT m.org_id, o.name AS org_name, r.key AS role_key, r.name AS role_name
       FROM memberships m JOIN organizations o ON o.id = m.org_id JOIN roles r ON r.id = m.role_id
      WHERE m.user_id = ? AND m.status = 'active' ORDER BY o.created_at`,
    userId,
  );
}

async function issueTokens(db: Db, cfg: AuthConfig, userId: string, orgId: string, deviceLabel?: string) {
  const accessToken = await signJwt({ sub: userId, org: orgId }, cfg.secret, cfg.accessTtl);
  const refresh = `${orgId}.${randomToken(32)}`;
  const expires = new Date(Date.now() + cfg.refreshDays * 86_400_000).toISOString();
  await db
    .prepare('INSERT INTO refresh_tokens (id, user_id, token_hash, device_label, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(uuidv7(), userId, await sha256Hex(refresh), deviceLabel ?? null, expires)
    .run();
  return { accessToken, refreshToken: refresh, expiresIn: cfg.accessTtl };
}

export async function login(db: Db, cfg: AuthConfig, body: unknown) {
  const p = loginSchema.safeParse(body);
  if (!p.success) throw new AppError('VALIDATION_FAILED', 'Email and password are required', 422);
  const u = await first<{ id: string; full_name: string; email: string; password_hash: string; password_salt: string; password_iterations: number; status: string }>(
    db,
    'SELECT * FROM users WHERE email = ?',
    p.data.email.toLowerCase(),
  );
  // same error for unknown user and wrong password
  const okPw = u ? await verifyPassword(p.data.password, u.password_hash, u.password_salt, u.password_iterations) : false;
  if (!u || !okPw || u.status !== 'active') throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
  const ms = await memberships(db, u.id);
  const m = p.data.orgId ? ms.find((x) => x.org_id === p.data.orgId) : ms[0];
  if (!m) throw new AppError('NO_ORGANIZATION', 'User has no active organisation', 403);
  const tokens = await issueTokens(db, cfg, u.id, m.org_id, p.data.deviceLabel);
  await db
    .prepare(`INSERT INTO audit_logs (id, org_id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, 'auth.login', 'user', ?)`)
    .bind(uuidv7(), m.org_id, u.id, u.id)
    .run();
  return { ...tokens, user: { id: u.id, email: u.email, fullName: u.full_name }, organizations: ms };
}

/** Rotating refresh tokens: each use revokes the old token. Reuse of a revoked token revokes all of the user's tokens. */
export async function refresh(db: Db, cfg: AuthConfig, token: string) {
  const hash = await sha256Hex(token);
  const row = await first<{ id: string; user_id: string; expires_at: string; revoked_at: string | null }>(db, 'SELECT * FROM refresh_tokens WHERE token_hash = ?', hash);
  if (!row) throw new AppError('INVALID_TOKEN', 'Session expired, please sign in again', 401);
  if (row.revoked_at) {
    await db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(new Date().toISOString(), row.user_id).run();
    throw new AppError('TOKEN_REUSED', 'Session was revoked, please sign in again', 401);
  }
  if (row.expires_at < new Date().toISOString()) throw new AppError('INVALID_TOKEN', 'Session expired, please sign in again', 401);
  const orgId = token.split('.')[0]!;
  const ms = await memberships(db, row.user_id);
  if (!ms.some((m) => m.org_id === orgId)) throw new AppError('NO_ORGANIZATION', 'Membership revoked', 403);
  await db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?').bind(new Date().toISOString(), row.id).run();
  return issueTokens(db, cfg, row.user_id, orgId);
}

export async function logout(db: Db, token: string) {
  await db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').bind(new Date().toISOString(), await sha256Hex(token)).run();
}

/** Resolves the bearer token to an Actor with permissions read fresh from the database (role changes apply immediately). */
export async function authenticate(db: Db, secret: string, authorization: string | undefined): Promise<Actor> {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
  const claims = token ? await verifyJwt(token, secret) : null;
  if (!claims) throw new AppError('UNAUTHENTICATED', 'Sign in required', 401);
  const perms = await all<{ permission_key: string }>(
    db,
    `SELECT rp.permission_key FROM memberships m JOIN users u ON u.id = m.user_id JOIN role_permissions rp ON rp.role_id = m.role_id
      WHERE m.user_id = ? AND m.org_id = ? AND m.status = 'active' AND u.status = 'active'`,
    claims.sub,
    claims.org,
  );
  if (!perms.length) throw new AppError('FORBIDDEN', 'No access to this organisation', 403);
  return { orgId: claims.org, userId: claims.sub, permissions: new Set(perms.map((p) => p.permission_key)) };
}

export async function me(db: Db, actor: Actor) {
  const u = await first<{ id: string; email: string; full_name: string }>(db, 'SELECT id, email, full_name FROM users WHERE id = ?', actor.userId);
  return { user: u, orgId: actor.orgId, permissions: [...actor.permissions].sort(), organizations: await memberships(db, actor.userId!) };
}
