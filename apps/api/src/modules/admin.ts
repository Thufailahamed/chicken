import { PERMISSIONS, SETTINGS, type CommandInput } from '@farm/shared';
import type { CommandContext } from '../engine/context';
import { hashPassword, randomToken, sha256Hex } from '../lib/crypto';
import { invalid, rule } from '../lib/errors';

// ============================================================================ parties
export async function partyCreate(ctx: CommandContext, p: CommandInput<'party.create'>) {
  ctx.insert('parties', {
    id: p.id, org_id: ctx.orgId, name: p.name, phone: p.phone ?? null, address: p.address ?? null, id_number: p.idNumber ?? null,
    business_reg_no: p.businessRegNo ?? null, notes: p.notes ?? null, created_by: ctx.userId, created_at: ctx.now, updated_at: ctx.now,
  });
  for (const role of new Set(p.roles)) ctx.insert('party_roles', { party_id: p.id, role });
  ctx.audit('party.create', 'party', p.id, p);
  return { partyId: p.id };
}

export async function partyUpdate(ctx: CommandContext, p: CommandInput<'party.update'>) {
  const before = await ctx.mustGet('Party', 'SELECT * FROM parties WHERE id = ? AND org_id = ?', p.id, ctx.orgId);
  const map: [keyof typeof p, string][] = [
    ['name', 'name'], ['phone', 'phone'], ['address', 'address'], ['idNumber', 'id_number'],
    ['businessRegNo', 'business_reg_no'], ['notes', 'notes'], ['status', 'status'],
  ];
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of map) if (p[k] !== undefined) (sets.push(`${col} = ?`), vals.push(p[k]));
  if (sets.length) ctx.add(`UPDATE parties SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...vals, ctx.now, p.id);
  if (p.roles) {
    // roles are additive-safe: removing a role is allowed, history stays in the ledger
    ctx.add('DELETE FROM party_roles WHERE party_id = ?', p.id);
    for (const role of new Set(p.roles)) ctx.insert('party_roles', { party_id: p.id, role });
  }
  ctx.audit('party.update', 'party', p.id, { before, after: p });
  return { partyId: p.id };
}

// ============================================================================ settings
export async function settingsUpdate(ctx: CommandContext, s: CommandInput<'settings.update'>) {
  const def = (SETTINGS as Record<string, { default: unknown; options?: readonly unknown[] }>)[s.key];
  if (!def) throw invalid(`Unknown setting ${s.key}`);
  if (typeof s.value !== typeof def.default) throw invalid(`Setting ${s.key} expects a ${typeof def.default}`);
  if (def.options && !def.options.includes(s.value)) throw invalid(`Allowed values: ${def.options.join(', ')}`);
  const before = await ctx.first('SELECT value_json FROM settings WHERE org_id = ? AND key = ?', ctx.orgId, s.key);
  ctx.add(
    `INSERT INTO settings (org_id, key, value_json, needs_confirmation, confirmed_by, confirmed_at, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (org_id, key) DO UPDATE SET value_json = excluded.value_json,
       needs_confirmation = CASE WHEN excluded.confirmed_at IS NOT NULL THEN 0 ELSE settings.needs_confirmation END,
       confirmed_by = COALESCE(excluded.confirmed_by, settings.confirmed_by),
       confirmed_at = COALESCE(excluded.confirmed_at, settings.confirmed_at),
       updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ctx.orgId,
    s.key,
    JSON.stringify(s.value),
    s.confirm ? 0 : 1,
    s.confirm ? ctx.userId : null,
    s.confirm ? ctx.now : null,
    ctx.userId,
    ctx.now,
  );
  ctx.audit('settings.update', 'setting', s.key, { before, value: s.value, confirmed: s.confirm });
  return { key: s.key, value: s.value };
}

// ============================================================================ users & roles
export async function userCreate(ctx: CommandContext, u: CommandInput<'user.create'>) {
  const role = await ctx.mustGet<{ id: string }>('Role', 'SELECT id FROM roles WHERE org_id = ? AND key = ?', ctx.orgId, u.roleKey);
  const existing = await ctx.first<{ id: string }>('SELECT id FROM users WHERE email = ?', u.email.toLowerCase());
  let userId = existing?.id;
  if (existing) {
    if (await ctx.first('SELECT id FROM memberships WHERE org_id = ? AND user_id = ?', ctx.orgId, existing.id))
      throw rule('DUPLICATE', 'User is already a member');
  } else {
    userId = u.id;
    const pw = await hashPassword(u.password);
    ctx.insert('users', {
      id: u.id, email: u.email.toLowerCase(), full_name: u.fullName, phone: u.phone ?? null, password_hash: pw.hash,
      password_salt: pw.salt, password_iterations: pw.iterations, created_at: ctx.now, updated_at: ctx.now,
    });
  }
  ctx.insert('memberships', { id: ctx.newId(), org_id: ctx.orgId, user_id: userId, role_id: role.id, created_at: ctx.now });
  ctx.audit('user.create', 'user', userId!, { email: u.email, role: u.roleKey });
  return { userId };
}

export async function rolePermissionsSet(ctx: CommandContext, r: CommandInput<'role.permissions.set'>) {
  if (r.roleKey === 'owner') throw rule('PROTECTED_ROLE', 'The owner role always has full access');
  const role = await ctx.mustGet<{ id: string }>('Role', 'SELECT id FROM roles WHERE org_id = ? AND key = ?', ctx.orgId, r.roleKey);
  const bad = r.permissions.filter((p) => !(PERMISSIONS as readonly string[]).includes(p));
  if (bad.length) throw invalid(`Unknown permissions: ${bad.join(', ')}`);
  ctx.add('DELETE FROM role_permissions WHERE role_id = ?', role.id);
  for (const p of new Set(r.permissions)) ctx.insert('role_permissions', { role_id: role.id, permission_key: p });
  ctx.audit('role.permissions.set', 'role', role.id, r);
  return { roleKey: r.roleKey, permissions: r.permissions };
}

/** Change a member's role or disable them. The last active owner can never be removed, and nobody can lock themself out. */
export async function userUpdate(ctx: CommandContext, u: CommandInput<'user.update'>) {
  const m = await ctx.mustGet<{ id: string; role_key: string; status: string }>(
    'Member',
    'SELECT m.id, r.key AS role_key, m.status FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.org_id = ? AND m.user_id = ?',
    ctx.orgId,
    u.userId,
  );
  if (u.userId === ctx.userId && (u.status === 'disabled' || (u.roleKey && u.roleKey !== m.role_key)))
    throw rule('SELF_LOCKOUT', 'You cannot change your own role or disable yourself');
  const losingOwner = m.role_key === 'owner' && m.status === 'active' && ((u.roleKey && u.roleKey !== 'owner') || u.status === 'disabled');
  if (losingOwner) {
    const owners = await ctx.first<{ n: number }>(
      `SELECT COUNT(*) AS n FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.org_id = ? AND r.key = 'owner' AND m.status = 'active'`,
      ctx.orgId,
    );
    if ((owners?.n ?? 0) <= 1) throw rule('LAST_OWNER', 'The organisation must keep at least one active owner');
  }
  if (u.roleKey) {
    const role = await ctx.mustGet<{ id: string }>('Role', 'SELECT id FROM roles WHERE org_id = ? AND key = ?', ctx.orgId, u.roleKey);
    ctx.add('UPDATE memberships SET role_id = ? WHERE id = ?', role.id, m.id);
  }
  if (u.status) {
    ctx.add('UPDATE memberships SET status = ? WHERE id = ?', u.status, m.id);
    if (u.status === 'disabled') ctx.add('UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', ctx.now, u.userId);
  }
  ctx.audit('user.update', 'user', u.userId, { before: m, after: u });
  return { userId: u.userId };
}

// ============================================================================ external integrations
export async function integrationCreate(ctx: CommandContext, i: CommandInput<'integration.create'>) {
  await ctx.bu(i.businessUnitId);
  const apiKey = `fmk_${randomToken(24)}`;
  const hash = await sha256Hex(apiKey);
  ctx.insert('external_integrations', {
    id: i.id,
    org_id: ctx.orgId,
    kind: i.kind,
    name: i.name,
    business_unit_id: i.businessUnitId,
    api_key_hash: hash,
    status: 'active',
    created_at: ctx.now,
  });
  ctx.audit('integration.create', 'external_integration', i.id, { kind: i.kind, name: i.name, businessUnitId: i.businessUnitId });
  return { integrationId: i.id, apiKey };
}

export async function integrationUpdate(ctx: CommandContext, i: CommandInput<'integration.update'>) {
  await ctx.mustGet('Integration', 'SELECT id FROM external_integrations WHERE id = ? AND org_id = ?', i.id, ctx.orgId);
  const sets: string[] = [];
  const vals: unknown[] = [];
  let apiKey: string | undefined;
  if (i.status !== undefined) {
    sets.push('status = ?');
    vals.push(i.status);
  }
  if (i.rotateKey) {
    apiKey = `fmk_${randomToken(24)}`;
    sets.push('api_key_hash = ?');
    vals.push(await sha256Hex(apiKey));
  }
  if (sets.length) ctx.add(`UPDATE external_integrations SET ${sets.join(', ')} WHERE id = ?`, ...vals, i.id);
  ctx.audit('integration.update', 'external_integration', i.id, { status: i.status, rotatedKey: !!i.rotateKey });
  return { integrationId: i.id, ...(apiKey ? { apiKey } : {}) };
}
