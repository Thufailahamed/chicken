import type { Db } from './db';

export interface Env {
  DB: D1Database;
  ATTACHMENTS: R2Bucket;
  ORG_WRITER: DurableObjectNamespace<import('./do/OrgWriter').OrgWriter>;
  JWT_SECRET: string;
  BOOTSTRAP_TOKEN?: string;
  ACCESS_TOKEN_TTL_SECONDS?: string;
  REFRESH_TOKEN_TTL_DAYS?: string;
  SMS_WEBHOOK_URL?: string;
  SMS_API_KEY?: string;
}

export const asDb = (d1: D1Database): Db => d1 as unknown as Db;
