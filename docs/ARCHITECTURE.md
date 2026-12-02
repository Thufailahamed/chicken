# Technical Architecture

Poultry farm management, inventory, sales and finance system for a Sri Lankan farm (LKR).

## 1. Stack (Cloudflare-native backend)

The original brief listed Supabase/PostgreSQL. The owner asked for an **all-Cloudflare backend**.
Mapping of every Supabase capability to its Cloudflare replacement:

| Need (brief) | Supabase | Cloudflare replacement used here |
|---|---|---|
| API / business logic | Edge Functions + PG functions | **Workers** (Hono, TypeScript) |
| Database | PostgreSQL | **D1** (SQLite, managed, replicated) |
| Atomic multi-row operations | PG transactions | **`D1.batch()`** — runs all statements in one implicit transaction (all-or-nothing) |
| Serialised writes / no race conditions | row locks | **Durable Object `OrgWriter`** — one instance per organisation; every write command runs inside it, so read-validate-write is never interleaved |
| Row Level Security | RLS policies | Worker middleware: JWT auth → membership lookup → permission check; every query is scoped by `org_id`. Clients never talk to D1 directly. |
| Integrity rules | constraints / triggers | SQLite `CHECK`, `FOREIGN KEY`, `UNIQUE` and **`RAISE(ABORT)` triggers** (negative stock, cage capacity, unbalanced journals, immutability of posted records) |
| Auth | Supabase Auth | Worker-issued JWT (HS256, 15 min) + rotating refresh tokens (SHA-256 hashed in D1); passwords PBKDF2-SHA256 via WebCrypto |
| File storage | Supabase Storage | **R2** (`ATTACHMENTS` bucket) for receipts, invoices, PDFs |
| Scheduled reminders | pg_cron | **Cron Triggers** (scheduled handler) |
| Async jobs (SMS/push) | — | **Queues** (provisioned in Phase 6) |
| Secrets | service-role key | `wrangler secret` (`JWT_SECRET`); never shipped to the app |

### Precise money without NUMERIC

D1/SQLite has no NUMERIC type. All values are stored as **integers in the smallest unit**:

| Quantity | Column suffix | Unit |
|---|---|---|
| Money | `_cents` | LKR cents (1 LKR = 100) |
| Weight | `_g` | grams |
| Divisible stock (feed kg, litres) | `_milli` | 1/1000 of the item unit |
| Percentages (yield) | `_bp` | basis points (100.00 % = 10000) |
| Bird counts | `quantity` | whole birds |

All arithmetic that needs division (per-kg pricing, proportional allocation, weighted-average cost)
uses `packages/shared/src/money.ts` (`mulDivRound` uses BigInt; `allocateProportional` uses
largest-remainder so splits always sum exactly). No floating point touches money.

## 2. Repository layout

```
apps/api            Cloudflare Worker (Hono) + D1 migrations + tests
  migrations/       D1 SQL migrations (schema, triggers, seed of permissions)
  src/engine/       command runner, journal engine, inventory + bird stock engine, audit, idempotency
  src/modules/      one file per business area: commands (writes) + queries (reads)
  src/do/           OrgWriter Durable Object
  test/             vitest suite running real SQL (node:sqlite) against the same migrations
apps/mobile         Expo (React Native) app: expo-router, TanStack Query, Zustand, RHF+Zod, expo-sqlite outbox
packages/shared     Zod command schemas, permissions, money/quantity helpers (used by API and app)
docs/               this file, DATABASE.md, API.md, BUSINESS_RULES.md, USER_GUIDE.md, DEPLOYMENT.md
```

Modular monolith: one Worker, one D1 database, one DO class. No microservices.

## 3. Write path (commands)

All state changes go through **commands**: `POST /v1/commands/:name` with
`{ idempotencyKey, payload }`.

```
mobile outbox ──► Worker: auth → permission → zod validate
                    └──► OrgWriter DO (per org, single-threaded)
                           ├─ idempotency lookup (same key ⇒ stored response)
                           ├─ command handler: reads current state, validates rules,
                           │   emits SQL statements (documents, journal, stock movements, audit)
                           └─ D1.batch([...statements, idempotency record])  ← atomic
                              DB triggers re-check invariants inside the same transaction
```

Benefits: offline outbox and online calls use the same path; replaying a command is safe;
a business operation is either fully recorded or not at all.

## 4. Accounting engine (double entry)

* `accounts` = chart of accounts (system accounts seeded per org, keyed by `system_key`).
* `journal_entries` + `journal_lines`. Every line carries `business_unit_id` (farm / household / shop)
  and optional `party_id` / `worker_id` for sub-ledgers.
* An entry is inserted as `draft`, lines are added, then it is flipped to `posted`. A trigger refuses
  the flip unless Σdebit = Σcredit and there are ≥ 2 lines.
* Posted entries/lines cannot be updated or deleted (triggers). The only allowed change is
  `posted → reversed`, performed by `transaction.reverse`, which also posts a mirror entry.
* Balances (cash, bank, receivables, payables, stock) are **always computed** from journal lines
  or movement rows. There are no editable balance columns.

Receivable for buyer X = Σ(debit − credit) on the AR control account where `party_id = X`.
Unallocated advances are simply a negative receivable / payable.

## 5. Stock engines

* **Birds:** `chicken_movements(batch_id, cage_id NULL|cage, quantity ±)`. `cage_id NULL` = purchased
  but not yet housed. Occupancy, batch remaining, unallocated stock are sums. Triggers enforce
  `Σ(batch,cage) ≥ 0`, `Σ(cage) ≤ capacity`, cage status, and no-mixing when a cage forbids it.
* **Inventory:** `inventory_movements(item_id, quantity_milli ±, total_cost_cents ±)`; trigger enforces
  `Σ ≥ 0`. Cost = weighted average (configurable setting, see BUSINESS_RULES.md).

## 6. Offline-first

Mobile keeps an `outbox` table in expo-sqlite. Every operation gets a client UUIDv7 id and an
idempotency key at creation time. The sync loop posts commands in order; `2xx` or `409 duplicate`
⇒ done, `4xx` validation error ⇒ marked `failed` and shown to the user (never silently dropped or
overwritten), network/5xx ⇒ exponential retry. Server is the authority for all financial postings.

## 7. Time

Stored timestamps are UTC ISO-8601. Business dates (`*_date`) are `YYYY-MM-DD` in Asia/Colombo.
