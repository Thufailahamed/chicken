import * as SQLite from 'expo-sqlite';
import NetInfo from '@react-native-community/netinfo';
import { create } from 'zustand';
import { uuidv7, type CommandName, type CommandPayload } from '@farm/shared';
import { apiFetch } from './api';

/**
 * Offline outbox. Every write is stored locally first with a client-generated idempotency key,
 * then uploaded in creation order via POST /v1/sync. The server applies each key at most once,
 * so retries after timeouts or crashes never double-post. Rejected commands stay visible as
 * 'failed' with the server's reason — nothing is silently dropped or overwritten.
 */
export interface OutboxRow {
  key: string;
  name: string;
  payload: string;
  status: 'pending' | 'done' | 'failed';
  error: string | null;
  result: string | null;
  attempts: number;
  created_at: string;
}

const db = SQLite.openDatabaseSync('farm-outbox.db');
db.execSync(`CREATE TABLE IF NOT EXISTS outbox (
  key TEXT PRIMARY KEY, name TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  error TEXT, result TEXT, attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, synced_at TEXT)`);

interface SyncState {
  pending: number;
  failed: number;
  online: boolean;
  syncing: boolean;
  lastSyncAt: string | null;
  refresh(): Promise<void>;
}

export const useSync = create<SyncState>((set) => ({
  pending: 0,
  failed: 0,
  online: true,
  syncing: false,
  lastSyncAt: null,
  async refresh() {
    const r = await db.getFirstAsync<{ p: number; f: number }>(
      `SELECT SUM(status = 'pending') AS p, SUM(status = 'failed') AS f FROM outbox`,
    );
    set({ pending: r?.p ?? 0, failed: r?.f ?? 0 });
  },
}));

let onApplied: (() => void) | null = null;
export const setOnApplied = (fn: () => void) => (onApplied = fn);

export async function enqueue<N extends CommandName>(name: N, payload: CommandPayload<N>): Promise<string> {
  const key = `${name}:${uuidv7()}`;
  await db.runAsync('INSERT INTO outbox (key, name, payload, created_at) VALUES (?, ?, ?, ?)', key, name, JSON.stringify(payload), new Date().toISOString());
  await useSync.getState().refresh();
  void flush();
  return key;
}

export const getEntry = (key: string) => db.getFirstAsync<OutboxRow>('SELECT * FROM outbox WHERE key = ?', key);
export const listOutbox = () => db.getAllAsync<OutboxRow>(`SELECT * FROM outbox WHERE status <> 'done' OR synced_at > datetime('now','-1 day') ORDER BY created_at DESC LIMIT 200`);
export const retryFailed = async (key: string) => {
  await db.runAsync(`UPDATE outbox SET status = 'pending', error = NULL WHERE key = ?`, key);
  void flush();
};
export const discardFailed = async (key: string) => {
  await db.runAsync(`DELETE FROM outbox WHERE key = ? AND status = 'failed'`, key);
  await useSync.getState().refresh();
};

let running: Promise<void> | null = null;
let backoffMs = 2000;

export function flush(): Promise<void> {
  running ??= (async () => {
    useSync.setState({ syncing: true });
    try {
      for (;;) {
        const rows = await db.getAllAsync<OutboxRow>(`SELECT * FROM outbox WHERE status = 'pending' ORDER BY created_at LIMIT 50`);
        if (!rows.length) break;
        const res = await apiFetch('/v1/sync', {
          method: 'POST',
          body: JSON.stringify({
            deviceId: 'mobile',
            commands: rows.map((r) => ({ name: r.name, payload: JSON.parse(r.payload), idempotencyKey: r.key, clientCreatedAt: r.created_at })),
          }),
        });
        if (!res.ok) throw new Error(`sync HTTP ${res.status}`);
        const body = (await res.json()) as { results: { idempotencyKey: string; status: number; ok: boolean; result?: unknown; error?: { message: string; code: string } }[] };
        let applied = 0;
        for (const r of body.results) {
          if (r.ok) {
            applied++;
            await db.runAsync(`UPDATE outbox SET status = 'done', result = ?, error = NULL, synced_at = datetime('now') WHERE key = ?`, JSON.stringify(r.result ?? null), r.idempotencyKey);
          } else if (r.status < 500) {
            await db.runAsync(`UPDATE outbox SET status = 'failed', error = ?, attempts = attempts + 1 WHERE key = ?`, `${r.error?.code}: ${r.error?.message}`, r.idempotencyKey);
          } else {
            await db.runAsync(`UPDATE outbox SET attempts = attempts + 1, error = ? WHERE key = ?`, r.error?.message ?? 'server error', r.idempotencyKey);
            throw new Error('server error, retry later');
          }
        }
        if (applied) onApplied?.();
      }
      backoffMs = 2000;
      useSync.setState({ lastSyncAt: new Date().toISOString() });
    } catch {
      setTimeout(() => void flush(), backoffMs);
      backoffMs = Math.min(backoffMs * 2, 5 * 60_000);
    } finally {
      useSync.setState({ syncing: false });
      await useSync.getState().refresh();
      running = null;
    }
  })();
  return running;
}

/** Waits briefly for the command to reach the server so the form can show the server's verdict. */
export async function awaitOutcome(key: string, ms = 6000): Promise<OutboxRow | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await flush();
    const row = await getEntry(key);
    if (row && row.status !== 'pending') return row;
    await new Promise((r) => setTimeout(r, 400));
  }
  return getEntry(key);
}

export function startSyncLoop() {
  const unsub = NetInfo.addEventListener((s) => {
    const online = !!s.isConnected && s.isInternetReachable !== false;
    useSync.setState({ online });
    if (online) void flush();
  });
  const t = setInterval(() => void flush(), 60_000);
  void useSync.getState().refresh();
  return () => {
    unsub();
    clearInterval(t);
  };
}
