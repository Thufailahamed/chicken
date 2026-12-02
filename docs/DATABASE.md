# Database (Cloudflare D1 / SQLite)

Migrations: `apps/api/migrations/0001_core.sql`, `0002_accounting.sql`, `0003_operations.sql`.

## Conventions
* `id TEXT` UUIDv7 (client-generated, so offline records keep their id).
* Money `*_cents` INTEGER (LKR cents) · weight `*_g` grams · divisible quantity `*_milli` (1/1000 unit) · percentages `*_bp`.
* `*_at` UTC ISO timestamps · `*_date` business date `YYYY-MM-DD` (Asia/Colombo).
* Every business table carries `org_id`; every query filters by it (replaces Supabase RLS).

## Brief entity checklist → tables

| Brief | Implemented as |
|---|---|
| organizations, farms | `organizations`, `business_units` (kind farm / household / shop / other = cost centres) |
| user_profiles, user_roles, role_permissions | `users`, `memberships`, `roles`, `role_permissions`, `permissions`, `refresh_tokens` |
| parties, party_roles, party_contacts | same names |
| purchases, purchase_items | same; `purchase_payments` = `settlements` + `settlement_allocations` |
| sales, sale_items, invoices | `sales` (ref_no = invoice no.), `sale_items`; invoice rendered from these |
| accounts, journal_entries, journal_lines | same |
| financial_transactions | the posted business documents + `journal_entries.source_type/source_id` |
| settlements, settlement_allocations | same |
| cash_accounts, bank_accounts | `money_accounts` (kind cash / bank), each owns one ledger account |
| cheque_records | `cheques` + `cheque_status_history` |
| audit_logs | same (append-only, trigger-protected) |
| chicken_batches | same |
| chicken_batch_movements, cage_movements, cage_batch_allocations | **`chicken_movements`** — one signed ledger of birds per (batch, cage); `cage_id NULL` = not housed. Allocation/occupancy = SUM. Headers in `bird_operations` |
| chicken_cages | `cages` |
| cage_mortality_records, mortality_records | `mortality_records` (always has cage) + `mortality_allocations` (per batch, cost) |
| cage_feed_records | `feed_consumption_records` + `feed_cost_allocations` |
| cage_maintenance_records | same (cost linked to an `expenses` row, recorded once) |
| processing_sessions, processing_items, processing_weights | `processing_sessions` (totals, yield) + `processing_items` (per batch/cage with weights) |
| inventory_items, inventory_categories, inventory_movements | same; stock held per business unit |
| inventory_adjustments, stock_transfers | `stock_operations` (opening / adjustment / transfer / farm & home consumption) |
| expense_categories, expenses | same + `expense_allocations` (cost-centre split), `recurring_expenses` |
| workers, worker_assignments, salary_records | same |
| household_categories, household_transactions | `expense_categories.scope='household'`; household = expenses / journal lines on the household business unit |
| daily_prices, pricing_rules, pricing_rule_versions | same (versions append-only) |
| external_integrations, integration_sync_logs, external_transaction_references | same |
| sync_events, idempotency_records | same |
| (extra) | `reversals`, `money_transfers`, `bank_reconciliations`, `ref_sequences`, `settings`, `reminder_rules`, `notifications`, `push_tokens`, `attachments` |

## Integrity enforced in the database (triggers)

| Rule | Where |
|---|---|
| Journal entry posts only if Σdebit = Σcredit and ≥ 2 lines | `trg_je_update_guard` |
| Posted journals, documents, allocations, stock movements immutable | `*_immutable`, `*_nodelete` |
| Audit log append-only | `trg_audit_no_update/delete` |
| No negative bird stock per (batch, cage) | `trg_cm_rules` |
| Cage capacity, inactive/maintenance cage, no-mixing cages | `trg_cm_rules` |
| Capacity cannot drop below occupancy; cannot deactivate a non-empty cage | `trg_cage_*_guard` |
| No negative inventory per (item, business unit) | `trg_im_non_negative` |
| Allocation ≤ settlement amount, ≤ document outstanding, same party, right direction, not reversed | `trg_alloc_rules` |
| Batch purchase cost immutable; daily price values immutable | `trg_batch_cost_immutable`, `trg_dp_immutable` |
| One reversal per source | `reversals UNIQUE(source_type, source_id)` |

## Balances (never stored)
* Party receivable = Σ(debit − credit) on `accounts_receivable` lines with `party_id`.
* Cash/bank = Σ on the money account's ledger account.
* Cage occupancy = Σ `chicken_movements.quantity` where `cage_id`.
* Batch remaining / remaining cost = Σ quantity / Σ cost_cents for the batch.
* Stock = Σ `inventory_movements.quantity_milli`; value = Σ `total_cost_cents`.

## Relationships (core)

```
parties ─< purchases ─< purchase_items ─ chicken_batches ─< chicken_movements >─ cages
   │            └──── journal_entries ─< journal_lines >── accounts
   ├─< sales ─< sale_items                           money_accounts ─ accounts
   └─< settlements ─< settlement_allocations >─ (sale | purchase | salary | expense)
              └─ cheques ─< cheque_status_history
inventory_items ─< inventory_movements >─ business_units
mortality_records ─< mortality_allocations    processing_sessions ─< processing_items
feed_consumption_records ─< feed_cost_allocations
```
