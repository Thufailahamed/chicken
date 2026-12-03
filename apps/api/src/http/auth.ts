import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import type { Db } from '../db';
import { all, first } from '../db';
import type { Actor } from '../engine/context';
import { hashPassword, randomToken, sha256Hex, signJwt, verifyJwt, verifyPassword } from '../lib/crypto';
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
  const u = await first<{ id: string; email: string; full_name: string; phone: string | null }>(db, 'SELECT id, email, full_name, phone FROM users WHERE id = ?', actor.userId);
  return { user: u, orgId: actor.orgId, permissions: [...actor.permissions].sort(), organizations: await memberships(db, actor.userId!) };
}

export async function updateProfile(db: Db, actor: Actor, body: unknown) {
  const p = z.object({ fullName: z.string().min(1).max(120).optional(), phone: z.string().max(30).nullable().optional() }).parse(body);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (p.fullName !== undefined) {
    sets.push('full_name = ?');
    vals.push(p.fullName);
  }
  if (p.phone !== undefined) {
    sets.push('phone = ?');
    vals.push(p.phone);
  }
  if (sets.length) {
    await db.prepare(`UPDATE users SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, new Date().toISOString(), actor.userId).run();
  }
  return me(db, actor);
}

export async function changePassword(db: Db, actor: Actor, body: unknown) {
  const p = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(10).max(200) }).parse(body);
  const u = await first<{ password_hash: string; password_salt: string; password_iterations: number }>(db, 'SELECT password_hash, password_salt, password_iterations FROM users WHERE id = ?', actor.userId);
  if (!u || !(await verifyPassword(p.currentPassword, u.password_hash, u.password_salt, u.password_iterations))) {
    throw new AppError('INVALID_CREDENTIALS', 'Current password is incorrect', 401);
  }
  const pw = await hashPassword(p.newPassword);
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ? WHERE id = ?').bind(pw.hash, pw.salt, pw.iterations, now, actor.userId),
    db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now, actor.userId),
  ]);
  return { changed: true };
}

export async function requestPasswordReset(db: Db, email: string) {
  const user = await first<{ id: string; phone: string | null; status: string }>(db, 'SELECT id, phone, status FROM users WHERE email = ?', email.toLowerCase());
  if (!user || user.status !== 'active') return { sent: true, phone: null as string | null, token: null as string | null };
  const token = randomToken(16);
  const expires = new Date(Date.now() + 15 * 60_000).toISOString();
  await db
    .prepare('INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)')
    .bind(uuidv7(), user.id, await sha256Hex(token), expires)
    .run();
  return { sent: true, phone: user.phone, token };
}

export async function resetPassword(db: Db, body: unknown) {
  const p = z.object({ token: z.string().min(8), newPassword: z.string().min(10).max(200) }).parse(body);
  const row = await first<{ id: string; user_id: string; expires_at: string; used_at: string | null }>(
    db,
    'SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?',
    await sha256Hex(p.token),
  );
  const now = new Date().toISOString();
  if (!row || row.used_at || row.expires_at < now) throw new AppError('INVALID_TOKEN', 'Reset token is invalid or expired', 400);
  const pw = await hashPassword(p.newPassword);
  await db.batch([
    db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').bind(now, row.id),
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ? WHERE id = ?').bind(pw.hash, pw.salt, pw.iterations, now, row.user_id),
    db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now, row.user_id),
  ]);
  return { reset: true };
}
