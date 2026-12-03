# Flockora
**Your poultry farm. Under control.**

Mobile app (Expo / React Native) + Cloudflare backend (Workers, D1, Durable Objects, R2, Cron)
for running a Sri Lankan poultry farm: batches, cages, mortality, feed, processing, sales,
purchases, settlements (cash / bank / cheque / barter), inventory, household accounts, workers
and reports — on a double-entry accounting core.

| Path | What |
|---|---|
| `apps/api` | Cloudflare Worker API, D1 migrations, tests |
| `apps/mobile` | Expo app (offline-first) |
| `packages/shared` | Command schemas, permissions, money maths shared by both |
| `docs/` | Architecture, database, API, business rules, deployment, user guide, phase report |

## Quick start (local)

```bash
pnpm install
cd apps/api && cp .dev.vars.example .dev.vars
pnpm db:migrate:local
pnpm dev --port 8799
```

Create the organisation once (owner account, 3 cages, chart of accounts, categories):

```bash
curl -X POST localhost:8799/v1/bootstrap -H 'X-Bootstrap-Token: dev-bootstrap' -H 'Content-Type: application/json' \
  -d '{"organizationName":"My Farm","owner":{"email":"owner@example.lk","fullName":"Owner","password":"choose-a-long-password"}}'
```

Run the app (set `EXPO_PUBLIC_API_URL` to your machine's LAN IP when using a phone):

```bash
cd apps/mobile && EXPO_PUBLIC_API_URL=http://localhost:8799 npx expo start
```

Tests: `pnpm test` (API suite runs the real migrations/triggers on SQLite).
