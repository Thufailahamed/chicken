import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { API_URL } from './config';

interface Session {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string; fullName: string };
  orgName: string;
  permissions: string[];
}

interface AuthState {
  session: Session | null;
  ready: boolean;
  load(): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  can(p: string): boolean;
}

const KEY = 'farm.session';
let onSignOut: (() => void) | null = null;
export const setOnSignOut = (fn: () => void) => {
  onSignOut = fn;
};

async function persist(s: Session | null) {
  if (s) await SecureStore.setItemAsync(KEY, JSON.stringify({ refreshToken: s.refreshToken, user: s.user, orgName: s.orgName }));
  else await SecureStore.deleteItemAsync(KEY);
}

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const r = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error?.message ?? `HTTP ${r.status}`);
  return j.result as T;
}

async function fetchPermissions(token: string): Promise<string[]> {
  const r = await fetch(`${API_URL}/v1/me`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json();
  return j.ok ? j.result.permissions : [];
}

export const useAuth = create<AuthState>((set, get) => ({
  session: null,
  ready: false,
  /** Restores the session from the refresh token. Works offline: keeps the identity so data entry can continue into the outbox. */
  async load() {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return set({ ready: true });
    const saved = JSON.parse(raw) as Pick<Session, 'refreshToken' | 'user' | 'orgName'>;
    try {
      const t = await post<{ accessToken: string; refreshToken: string }>('/v1/auth/refresh', { refreshToken: saved.refreshToken });
      const session = { ...saved, ...t, permissions: await fetchPermissions(t.accessToken) };
      await persist(session);
      set({ session, ready: true });
    } catch (e) {
      const offline = e instanceof TypeError; // network failure
      set({ session: offline ? { ...saved, accessToken: '', permissions: [] } : null, ready: true });
      if (!offline) await persist(null);
    }
  },
  async signIn(email, password) {
    const r = await post<{ accessToken: string; refreshToken: string; user: Session['user']; organizations: { org_name: string }[] }>(
      '/v1/auth/login',
      { email, password, deviceLabel: 'mobile' },
    );
    const session = { accessToken: r.accessToken, refreshToken: r.refreshToken, user: r.user, orgName: r.organizations[0]?.org_name ?? '', permissions: await fetchPermissions(r.accessToken) };
    await persist(session);
    set({ session });
  },
  async signOut() {
    const s = get().session;
    onSignOut?.();
    if (s) post('/v1/auth/logout', { refreshToken: s.refreshToken }).catch(() => undefined);
    await persist(null);
    set({ session: null });
  },
  can(p) {
    const perms = get().session?.permissions ?? [];
    return perms.length === 0 || perms.includes(p); // offline: unknown, server enforces anyway
  },
}));

/** Rotates tokens once when the access token has expired. */
export async function refreshAccess(): Promise<string | null> {
  const s = useAuth.getState().session;
  if (!s) return null;
  try {
    const t = await post<{ accessToken: string; refreshToken: string }>('/v1/auth/refresh', { refreshToken: s.refreshToken });
    const next = { ...s, ...t };
    if (!next.permissions.length) next.permissions = await fetchPermissions(t.accessToken);
    await persist(next);
    useAuth.setState({ session: next });
    return t.accessToken;
  } catch (e) {
    if (!(e instanceof TypeError)) await useAuth.getState().signOut();
    return null;
  }
}
