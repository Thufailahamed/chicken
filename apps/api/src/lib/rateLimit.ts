import type { Db } from '../db';
import { AppError } from './errors';

/**
 * Fixed-window rate limiter backed by D1.
 * Rejects with 429 RATE_LIMITED when `count > max` within `windowSeconds`.
 */
export async function enforceRateLimit(db: Db, key: string, max: number, windowSeconds: number, nowMs = Date.now()) {
  const nowSec = Math.floor(nowMs / 1000);
  const windowStart = Math.floor(nowSec / windowSeconds) * windowSeconds;
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN rate_limits.window_start = excluded.window_start THEN rate_limits.count + 1 ELSE 1 END,
         window_start = excluded.window_start
       RETURNING count`,
    )
    .bind(key, windowStart)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > max) {
    throw new AppError('RATE_LIMITED', 'Too many attempts. Please wait a moment and try again.', 429);
  }
}
