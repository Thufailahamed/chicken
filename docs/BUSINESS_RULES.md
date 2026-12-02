# Business rules, assumptions and owner questions

Every unconfirmed rule is a **setting** (`settings` table, `needs_confirmation = 1`) shown on the
app's *Business rules* screen. The owner confirms or changes it; changes apply to new transactions only —
posted records keep their original values.

| # | Question (brief §29) | Current default | Where |
|---|---|---|---|
| 1 | Daily price on live or dressed weight? Yield multiplied or divided? | Formula `direct` (rate = market price), **unconfirmed**. Supported: `direct`, `divide_by_yield`, `multiply_by_yield`, `markup`. Each daily price stores the rule version used. | `pricing_rule_versions`, `price.daily.set` |
| 2 | Can the batch be identified at mortality/processing? | Both supported: known batch, or unknown → suggestion the owner confirms/edits | `mortality.record`, `/cages/:id/mortality-suggestion` |
| 3 | Mortality costing | `fifo` default; `weighted_average` (proportional) and `manual`. Method stored on each record | `mortality.default_costing` |
| 4 | Feed allocation | Expensed when consumed (period cost); allocated to batches proportionally by birds for batch reports | `feed.default_allocation`, `feed.capitalise_to_batch=false` |
| 5 | Mixed batches in one cage | Allowed by default; each cage has `allow_mixed_batches` | `cages.allow_mixed_batches_default` |
| 6 | Items for resale / farm / household | Not fixed per item; every movement records its destination (sale, farm use, home use, transfer) | `inventory_movements.movement_type` |
| 7 | Barter valuation | `agreed` value; `cost` valuation must equal stock cost | `barter.default_valuation` |
| 8 | Buyer goods to farm or household | `household_expense` default, chosen per transaction | `barter.buyer_goods_destination` |
| 9 | Separate farm / household cash | Two cash accounts seeded (Farm cash, Household cash) | `cash.separate_household_cash` |
| 10 | Workers on both farm and home | Yes — `worker_assignments.share_bp`; salary accrual is split | `salary.accrue` |
| 11 | Inventory and live birds in profit | Accrual P&L: stock and live birds are assets at cost; cost hits P&L when sold / used / dead | `profit.include_closing_stock` |
| 12 | Cheques only after clearance | Receivable reduced on receipt, value held in *Cheques in hand* (not cash) until cleared; bounce reverses the settlement | `cheques.recognise_on_clearance` |
| 13 | Shop: separate unit or same entity | Modelled as a `business_unit` of kind `shop`; transfers at cost, revenue only on external sale | `stock.transfer` |

## Accounting postings

| Event | Debit | Credit |
|---|---|---|
| Chick purchase (credit) | Live birds (landed cost) | AP (vendor) |
| Feed / stock purchase | Inventory (by class) | AP |
| Service / expense line on purchase | Expense category | AP |
| Live chicken sale | AR (buyer); COGS | Sales – live; Live birds (avg batch cost) |
| Item sale | AR; COGS | Sales – class; Inventory (weighted avg) |
| Discount / charges on sale | Sales discounts | Charges income |
| Collection cash/bank | Cash/Bank | AR |
| Cheque received | Cheques in hand | AR |
| Cheque cleared | Bank | Cheques in hand |
| Cheque bounced | (reversal) AR | Cheques in hand |
| Barter received (household expense) | Household category (home BU) | AR |
| Barter received (stock) | Inventory (farm or home BU) | AR |
| Barter given to vendor | AP; COGS | Sales – class; Inventory |
| Payment to vendor | AP | Cash/Bank (or Issued cheques) |
| Mortality | Mortality loss | Live birds |
| Feed consumed | Feed expense | Feed inventory |
| Processing | Dressed inventory (birds + processing cost) | Live birds; Cash |
| Home use of farm goods | Household consumption (home BU) | Inventory |
| Internal transfer farm → shop | Inventory (shop BU) | Inventory (farm BU) |
| Salary accrual | Salaries expense split by BU | Salaries payable (worker) |
| Owner contribution / drawing | Cash / Drawings | Capital / Cash |
| Cash ↔ bank | Destination | Source |
| Stock count gain / loss | Inventory / Inventory loss | Stock gains / Inventory |

## Validation (all enforced server-side; most also in DB triggers)
Cannot sell/process/kill more birds than are in the (batch, cage) · cannot exceed cage capacity ·
cannot house in inactive cages (maintenance needs `maintenanceOverride` + `cages.manage`) · cannot use
more stock than available · journals must balance · allocations cannot exceed payment or document
outstanding · duplicate payments (same party, method, amount, date) need explicit confirmation ·
posted records immutable, corrections via `transaction.reverse` · batches complete only at zero stock ·
immediate-payment sales must be fully paid · cash accounts cannot go negative on transfers/drawings.

## Costing
* Birds: average remaining cost of the batch (exact on the last bird) — batch cost leaves *Live birds* exactly.
* Inventory: weighted average per item and business unit.
* Rounding: integer cents; splits use largest-remainder so parts always sum to the whole.
