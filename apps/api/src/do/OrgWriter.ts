import { DurableObject } from 'cloudflare:workers';
import { asDb, type Env } from '../env';
import { executeCommand, type CommandRequest, type CommandResponse } from '../engine/runner';

export interface SerializedActor {
  orgId: string;
  userId: string | null;
  permissions: string[];
}

/**
 * One instance per organisation (idFromName(orgId)). Serialises every write command for that
 * organisation so the read-validate-write sequence of one command can never interleave with another.
 *
 * Durable Objects only gate concurrency around their own storage calls; awaiting D1 lets other
 * requests in. The explicit promise-chain mutex below closes that gap.
 */
export class OrgWriter extends DurableObject<Env> {
  private tail: Promise<unknown> = Promise.resolve();

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  async execute(actor: SerializedActor, req: CommandRequest): Promise<CommandResponse> {
    return this.exclusive(() => executeCommand(asDb(this.env.DB), { ...actor, permissions: new Set(actor.permissions) }, req));
  }

  /** Offline outbox upload: commands are applied in the order they were created on the device. */
  async executeMany(actor: SerializedActor, reqs: CommandRequest[]): Promise<(CommandResponse & { idempotencyKey: string })[]> {
    return this.exclusive(async () => {
      const out: (CommandResponse & { idempotencyKey: string })[] = [];
      const a = { ...actor, permissions: new Set(actor.permissions) };
      for (const r of reqs) {
        try {
          out.push({ idempotencyKey: r.idempotencyKey, ...(await executeCommand(asDb(this.env.DB), a, r)) });
        } catch (e) {
          out.push({
            idempotencyKey: r.idempotencyKey,
            status: 500,
            body: { ok: false, error: { code: 'INTERNAL', message: e instanceof Error ? e.message : 'Internal error' } },
          });
        }
      }
      return out;
    });
  }
}
