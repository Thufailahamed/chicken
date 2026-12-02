# Phase report — Phases 1–3 (+ core of 4–6)

## Completed
* **Foundation:** pnpm monorepo, Cloudflare Worker (Hono), D1 schema (3 migrations, ~60 tables), JWT auth with rotating
  refresh tokens, 4 seeded roles with 28 configurable permissions enforced per command/report, audit log, idempotency,
  per-organisation write serialisation (Durable Object), Expo app shell with 6 tabs.
* **Parties & finance:** vendors/buyers, purchases (chicks, stock, expense lines, landed cost), sales/invoices, settlements
  (cash, bank, cheque, barter; multi-invoice, partial, advances, duplicate guard), cheque life-cycle, double-entry journal,
  reversals, cash/bank accounts, transfers, owner capital/drawings, reconciliation record.
* **Poultry:** batches, configurable cages (3 seeded), housing, cage transfers, capacity/status/mixing rules, mortality
  (known/unknown batch with FIFO / proportional / manual), feed consumption with batch cost allocation, processing with
  multi-source yield, daily pricing with versioned configurable formula.
* **Inventory & household (core):** items, weighted-average stock per business unit, farm/home consumption, internal
  transfers, adjustments, household & shared expenses, workers with farm/home split, salary accrual & payment/advances.
* **Reports:** P&L (farm / household / combined, accrual), balance sheet, trial balance, GL, cash flow (cash basis),
  receivables/payables aging, inventory valuation, batch performance, cage occupancy, mortality, feed, processing,
  sales, purchases, settlements, barter, household, salaries — JSON + CSV; invoice and statement PDFs (on device).
* **Offline:** expo-sqlite outbox, ordered sync, idempotent replay, failure surfacing, NetInfo-triggered retry with backoff.
* **Notifications:** daily cron builds reminders (maturity, low stock, cheques, receivables, payables, capacity, mortality,
  recurring expenses) and sends Expo push.

## Tests (all passing)
* `apps/api`: 39 tests on the real migrations/triggers (node:sqlite) — accounting (full/partial/credit/barter/multi-allocation/
  reversal/cheque clear & bounce/transfers/household split/salary/permissions), poultry (batch, allocation, mixed cages,
  transfer, rules, mortality known/unknown, processing, feed, reconciliation, purchase reversal, pricing history),
  inventory (weighted average, farm/home use, internal transfer, adjustments, negative stock), offline (replay, key reuse,
  duplicate id, atomic rollback, validation), reports (P&L, TB, BS, cash flow, aging, valuation, batch perf, dashboard).
* `packages/shared`: 4 tests (money parsing/rounding/allocation, schema refinements).
* HTTP smoke test on `wrangler dev` (D1 + Durable Object): bootstrap, login, command, idempotent replay, sync, dashboard, CSV, 401.
* Mobile: `tsc` clean, Android Metro bundle builds. **Not yet run on a device/simulator.**

## Known limitations
* Recurring expenses are posted by the user ("Record payment now"); there is no unattended auto-posting.
* Push token registration endpoint/UI not yet wired (table and sender exist). SMS is an interface only.
* App caches reads in memory only; lists need a connection (writes work offline).
* No login rate limiting yet (add a Cloudflare rate-limit rule).
* Sinhala: strings are not yet extracted for i18n.

## Outstanding owner questions
See `BUSINESS_RULES.md` — all 13 are configurable settings flagged "needs confirmation". Most important: **pricing formula (Q1)**.

## Update — admin screens + premium UI
* New screens: Reverse a transaction (searchable list, cascade option), Workers (create/edit, farm/home split kept on edit),
  Users & roles (add user, change role, disable, per-role permission toggles), Cash & bank accounts (+ opening balance,
  owner money in/out, reconciliation with history), Recurring expenses (create, pause, record payment), Reminders.
* API: `user.update` (last-owner and self-lockout guards), `recurring.post`, `recurring.update`, reads for users, roles,
  recurring, reconciliations and reversible transactions; dashboard sales series for the chart. 44 API tests passing.
* Design system: Plus Jakarta Sans, warm off-white canvas, deep green brand, dark hero cards with mint accents, pill chips
  with counts, icon tiles, floating tab bar with a central **Sell** pill. POS-style Sell screen (category chips, product
  grid with counts, ticket lines with stepper/weight/price, sticky dark ticket bar with Charge).
* Verified in the iOS Simulator (Expo Go): sign-in, dashboard, worker create/edit, live-bird sale through the outbox,
  reversal of a bird housing record.

## Next phase
1. Push token registration, notification inbox screen.
3. Persisted read cache (TanStack Query persister on expo-sqlite) for full offline browsing.
4. i18n (English/Sinhala), device testing (EAS development build), UAT with the owner.
5. Shop integration API (API-key auth for `external_integrations`), predictive analytics groundwork.
