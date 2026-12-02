# API

Base: `https://<worker>.workers.dev`. JSON. All `/v1/*` except auth/bootstrap need `Authorization: Bearer <accessToken>`.
Responses: `{ ok: true, result }` or `{ ok: false, error: { code, message, details? } }`.

## Auth
| Method | Path | Body |
|---|---|---|
| POST | `/v1/bootstrap` | header `X-Bootstrap-Token`; `{ organizationName, owner:{email,fullName,password}, cages? }` — one-time org setup |
| POST | `/v1/auth/login` | `{ email, password, orgId?, deviceLabel? }` → `{ accessToken (15 min), refreshToken, user, organizations }` |
| POST | `/v1/auth/refresh` | `{ refreshToken }` → new pair (rotating; reuse of an old token revokes all sessions) |
| POST | `/v1/auth/logout` | `{ refreshToken }` |
| GET | `/v1/me` | user, permissions, organisations |

## Writes — commands
`POST /v1/commands/:name` `{ idempotencyKey, payload }` (or `Idempotency-Key` header).
* `201` applied · `200` + `replayed: true` same key & same payload · `409 IDEMPOTENCY_KEY_REUSED` same key, different payload.
* `422 VALIDATION_FAILED` (Zod issues in `details`) · `403 FORBIDDEN` · `409 <RULE_CODE>` business rule.

`POST /v1/sync` `{ deviceId, commands: [{ name, payload, idempotencyKey, clientCreatedAt }] }` (≤100, applied in order) →
`{ results: [{ idempotencyKey, status, ok, result | error }] }`.

Payload schemas: `packages/shared/src/commands.ts` (single source of truth). Commands:

`party.create` `party.update` · `cage.create` `cage.update` `cage.maintenance` · `purchase.create` · `sale.create` ·
`settlement.create` `cheque.status` · `batch.allocate` `birds.transfer` `batch.update` `batch.complete` ·
`mortality.record` `feed.record` `processing.record` · `pricing.version.create` `price.daily.set` ·
`inventory.item.create` `inventory.item.update` `stock.consume` `stock.transfer` `stock.adjust` ·
`expense.create` `expense.category.create` `recurring.create` · `worker.create` `worker.update` `salary.accrue` ·
`money.account.create` `money.transfer` `owner.capital` `bank.reconcile` · `transaction.reverse` ·
`settings.update` `user.create` `role.permissions.set`

Rule codes: `NEGATIVE_BIRD_STOCK`, `NEGATIVE_INVENTORY`, `CAGE_CAPACITY_EXCEEDED`, `CAGE_INACTIVE`, `CAGE_UNDER_MAINTENANCE`,
`CAGE_MIXING_NOT_ALLOWED`, `BATCH_HAS_STOCK`, `BATCH_NOT_ACTIVE`, `ALLOCATION_EXCEEDS_DOCUMENT`, `ALLOCATION_EXCEEDS_SETTLEMENT`,
`POSSIBLE_DUPLICATE_PAYMENT`, `OVERPAYMENT`, `PAYMENT_REQUIRED`, `DOCUMENT_HAS_SETTLEMENTS`, `ALREADY_REVERSED`,
`CHEQUE_CLEARED`, `INVALID_CHEQUE_TRANSITION`, `INSUFFICIENT_CASH`, `POSTED_RECORD_IMMUTABLE`, `JOURNAL_UNBALANCED`, `DUPLICATE`.

### Example
```json
POST /v1/commands/settlement.create
{ "idempotencyKey": "settlement.create:01937...", "payload": {
  "id": "0193...", "direction": "out", "partyId": "0193...", "date": "2026-12-01", "method": "barter",
  "amountCents": 2000000, "barter": { "itemId": "0193...", "quantityMilli": 400000, "valuation": "agreed" },
  "allocations": [{ "documentType": "purchase", "documentId": "0193...", "amountCents": 2000000 }] } }
```

## Reads
| Path | Permission |
|---|---|
| `/v1/dashboard?from&to` | any (finance block needs `reports.financial` or `money.read`) |
| `/v1/parties?q&role`, `/v1/parties/:id`, `/v1/parties/:id/ledger?from&to`, `/v1/parties/:id/statement.html` | parties.read |
| `/v1/open-documents?type=sale|purchase|salary|expense&partyId` | settlements.create / reports.financial |
| `/v1/sales/:id`, `/v1/sales/:id/invoice.html` | sales.create / reports.financial |
| `/v1/cages`, `/v1/cages/:id/mortality-suggestion?quantity&method`, `/v1/batches?status`, `/v1/batches/:id` | poultry.read / mortality.record |
| `/v1/inventory/items` | inventory.read |
| `/v1/money-accounts`, `/v1/cheques?status` | money.read / cheques.manage |
| `/v1/expense-categories`, `/v1/business-units`, `/v1/settings`, `/v1/notifications` | any member |
| `/v1/workers` | workers.manage |
| `/v1/prices?from&to`, `/v1/prices/preview?productType&marketPriceCents&yieldBp&date`, `/v1/pricing-rules` | pricing.manage / sales.create |
| `/v1/audit?entityType&entityId` | audit.read |
| `/v1/reports/:name?from&to[&format=csv]` | see below |
| `POST /v1/attachments` (multipart file, entityType, entityId) · `GET /v1/attachments/:id` | member |

Reports: `trial-balance`, `general-ledger?accountId`, `profit-loss`, `balance-sheet`, `cash-flow?businessUnit=farm|household`,
`receivables`, `payables`, `inventory-valuation`, `stock-movements?itemId`, `batch-performance`, `cage-occupancy`, `mortality`,
`feed`, `processing`, `sales`, `purchases`, `settlements?direction`, `barter`, `household`, `salaries`, `combined`.

## Future shop integration
`external_integrations` (API key hash per shop), `external_transaction_references` (UNIQUE external id ⇒ idempotent import),
`integration_sync_logs`. Shop sales will arrive as `sale.create` commands under the shop business unit; farm → shop stock
uses `stock.transfer` (at cost, no revenue).
