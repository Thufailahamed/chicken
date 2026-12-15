# Folokora — Original Business Requirements and QA Execution Specification

**Purpose:** Handoff from the original Chicken Farm App Plan conversation to a local Codex project.  
**Version:** 1.0 — consolidated 25 December 2026  
**Status:** QA requirements baseline, not a test report. No application tests were executed in the prior cloud conversation.

## 1. Assignment and constraints

Act as a senior mobile QA automation engineer, software architect, financial systems tester, database and backend reliability engineer, security reviewer, and business analyst. Folokora is an existing poultry farm and financial ledger application developed by another developer. The project is expected to be in the Mac's Documents/chicken repository. An Android APK named Folokora is already installed on a physical Android phone attached by USB.

Your objective is to determine whether the actual implementation satisfies the original business requirements, execute comprehensive tests, and produce an evidence-based release-readiness assessment for the developer and owner. **This is QA only. Do not build, redesign, fix, refactor, rebuild, deploy, or alter application source code, migrations, configuration, or the installed APK.** Existing test commands and separate QA automation/evidence files are permitted; use a dedicated QA workspace outside the application repository (or a separately approved QA-only directory). Leave existing changes, Git branches, and tracked files intact. Record Git status before and after. Do not run unknown scripts before reviewing their side effects.

First verify actual local execution, repository location, device authorization, and the target APK identity. Do not assume that the APK and source commit match. Record the available build version, Git commit, package identifier, device and Android version, architecture, and test environment. Ask the developer for APK-to-commit provenance if unavailable.

Credentials: use the owner test account provided privately by the requester, or ask for test credentials if not available in the new chat. No password is included in this document. Never store credentials, session tokens, service keys, or personal data in QA scripts, reports, screenshots, logs, or version control. Redact sensitive evidence.

### Testing safety and authorization

- Start with non-mutating source/architecture inspection and safe device discovery. Verify the backend used by the installed APK and obtain confirmation that it is an isolated authorized QA environment before any data-changing tests.
- Never create mock financial transactions in an actual production database. Do not run destructive tests or high-volume load against shared/live services. Use an agreed QA tenant, test fixture, separate local database or staging clone; preserve data and establish a reset/cleanup mechanism.
- Only use accounts, devices, APIs and database access authorized for this application. Security testing must remain confined to these targets. Do not bypass authentication, access other personal applications, or target third parties.
- Do not send actual SMS, emails, notifications to real recipients, or initiate real cash/bank payments; use test destinations, mocked providers, or non-sending preview/export checks.
- Do not uninstall the APK, clear its storage, delete records, disable system services, apply migrations, or reset a backend without explicit authorization.
- For destructive/recovery/concurrency/load cases, agree on scope and limits before execution. If blocked, continue independent non-mutating tests and report precisely what could not be verified.

## 2. Original business context

Folokora is a customized, owner-operated financial ledger, inventory and poultry farm management system for a Sri Lankan business. Vendors and buyers are records managed by the owner, not necessarily app users. A single farm is the initial scope; future farms and a separate shop should be supported by the architecture where practical. Initial currency is LKR and local reporting uses Asia/Colombo.

The owner buys chicks at variable prices from different vendors, raises them for roughly 40–55 days, houses them in three large cages (approximately 50–100 chickens each), records feed and deaths, weighs chickens live and after processing (slaughter and skin removal), calculates yield and the daily sale rate, and sells chicken to shops. The owner also buys/sells eggs and chicken feed, consumes some stock on the farm, uses some goods at home, and tracks household expenses and workers' salaries. Parties may pay in cash, bank transfers, cheque, credit, partial payments, barter or combinations. Vendor payables, buyer receivables, inventory and actual profit must reconcile.

The anticipated design was React Native + Expo + TypeScript for Android/iOS; PostgreSQL/Supabase for backend/auth/storage; centralized server-side business logic; SQLite/outbox for offline operation; PDF/SMS facilities. React Query, Zustand, Expo Router, React Hook Form and Zod were recommended, not mandatory unless the developer adopted them. Assess the actual architecture on its merits and explain any differences; a different library alone is not a defect. Future predictive analytics and external shop integration are extensions, not required working MVP features unless the developer/client explicitly scoped them in.

## 3. Functional requirements baseline

Each requirement ID below should appear in the requirements traceability matrix (RTM). Split into atomic child requirements and test cases as needed. Preserve original business intent. When a business rule is unresolved, mark affected cases BLOCKED rather than guessing. Distinguish requested features, recommended architecture, future features, and client-approved changes. Check actual repository documentation and reconcile discrepancies.

### R01 — Authentication, organization and access

- Secure login/logout, session persistence, expiration, validation, error handling.
- Owner is primary full-access user. Manager/staff/accountant roles were proposed; test actual configured role permissions, organization/farm isolation and backend enforcement, not just UI visibility. Vendors/buyers need not log in.
- Protect credentials and tokens, privileged keys, files, attachments and endpoints. Verify tenant scope and server-side validation.

### R02 — Dashboard and navigation

- Dashboard shows sales vs collections, purchases vs payments, cash/bank, vendor payables, buyer receivables, farm expenses, home expenses, profit/loss, chicken counts, cage occupancy/capacity, active batches, mortality, feed/egg stocks and processing/dressed stock where implemented.
- Rapid access to purchases, sales, payments, mortality, feed usage, cage transfers, processing and household expenses. Search, filters, empty/loading/error states, app back navigation.
- Today, yesterday, week, month, last month, 3/6/12 months and custom date ranges; distinguish period flows vs balances as of a date and show reporting basis.

### R03 — Parties (vendor/buyer)

- Add/edit/search/deactivate vendor or buyer; name, business/contact details, phone/address, notes, status and opening balance.
- One party can be both vendor and buyer. Maintain separate receivable and payable directions; do not net without an explicit valid offset. Display opening balance, purchases, sales, payments, collections, returns, credits, barter, adjustments and running balance.
- History links to underlying documents and settlement allocations. Prevent accidental duplicates or warn clearly; protect referenced history on deactivation/deletion.

### R04 — Purchases

- Purchase chicks, feed, eggs, grown chicken, groceries, medicine and other supplies from vendors with dates, quantity/unit, unit cost, totals, discounts/taxes where applicable, notes/attachments and payment terms.
- Full, partial, credit, mixed, cash, bank, cheque and barter settlements. Multiple payments over time; one payment across multiple documents; advances and returns where supported.
- Purchasing creates payable for unpaid amounts and appropriate inventory or expense postings; cash decreases only for actual cash disbursement. Chick purchases create identifiable batch(es) with original price/quantity. Preserve purchase history and price snapshots.

### R05 — Sales, buyer invoices and SMS

- Sell live chicken, dressed chicken, eggs, feed and other saleable products. Record buyer, date, quantity, unit/weight, price, discounts/taxes/charges if applicable, payment terms and total. Historical invoices retain original rate and amounts.
- Sales reduce proper stock and increase revenue and buyer receivable as applicable. Support full/partial/credit cash, bank, cheque, barter and mixed settlement.
- Generate unique buyer invoices, PDF/print/share, receipts or statements; invoice includes business and buyer, reference/date, item lines, quantities/weights/rates, total, amount paid, balance and relevant terms.
- Send buyer balance reminders or invoice summary via SMS through configured mechanism; retain logs and avoid sending real test messages. Validate telephone formatting and error handling.
- Returns/credit adjustments must reverse financial and stock effects appropriately and remain traceable.

### R06 — Shared settlement engine, cash and bank

- Payments/collections must be linked to correct party, financial account and document(s), with amount, date, method, references and history.
- Support full/partial/multiple allocations, advances, mixed settlements, credits and explicit offsets. Prevent unintentional over-allocation and duplication. No silent deletion of posted transactions.
- Cheques: issued/received, pending, deposited, cleared, bounced/cancelled. Distinguish uncleared cheques from cleared cash, apply policy consistently and handle bounce/reversal. Do not count the same cheque twice.
- Cash in hand, bank accounts, opening balances, deposits, withdrawals, transfers, reconciliation. Transfer between own accounts is not revenue/expense.
- Barter outgoing to vendor: deduct goods inventory, record agreed monetary value and correct payable settlement, recognize any required revenue/cost consequences consistently; no fictional cash.
- Barter incoming from buyer: record goods received (e.g. groceries/feed/eggs), value, destination (inventory/farm/home), and receivable reduction. A deduction is valid only when goods/value actually flow in the correct direction or a separately documented offset exists.
- Preserve distinct goods cost and settlement valuation. Do not double-count barter as cash, as duplicated purchase, or as duplicated expense.

### R07 — Accounting and financial integrity

- Central transaction/journal engine was recommended: balanced double-entry entries, ledger-derived balances, traceable source references, immutable posted records and reversal/adjustment workflow.
- Verify both vendor/customer subledgers and general ledger reconciliation, account/cost-centre classifications, audit timestamps and actor, atomicity of multi-table operations and independent precision-safe decimal arithmetic.
- Cash flow is not profit; credit sales create revenue and receivables but not cash; credit purchases create payables but not cash outflow; inventory purchases are assets until consumed/sold/lost.
- Farm operating profit = revenue minus appropriate COGS and farm operating expenses, with production costing as applicable. Household spending separate from business profit. Internal owner/farm/home/shop transfers must not create fictitious external revenue/expenses or double-count cash.
- Proper opening balances, transaction dates and creation times; correct treatment of rounding, backdated entries, reporting period boundaries, currency, taxes and discounts. Confirm chart of accounts and accounting/costing policies with developer/client; this is management-ledger QA, not a claim of statutory accounting compliance.

### R08 — Chicken batches and lifecycle

- Each chick purchase creates one or more identifiable batches, preserving vendor/purchase date, quantity, purchase unit cost, total, configurable age/maturity (approx. 40–55 days), status and history.
- Track purchased, growing, ready, partially processed and completed status, current living quantity and losses/sales/processing. Support multiple purchase dates and prices.
- Do not assume all birds processed at once. Prevent completing a batch with unaccounted stock. Reconcile initial + additions - deaths - live sales - processing +/- valid adjustments = remaining live birds.

### R09 — Configurable cages and occupancy

- Initially three cages, each approximately 50–100 birds; verify actual configured capacity with owner. Owner can create/edit/deactivate cages; name/ID, capacity, occupancy, location, notes, Active/Maintenance/Inactive status.
- A batch can be split across cages. A cage can contain multiple batches if business permits. Track per-batch quantity within each cage and history; support partial allocations if intended, with unallocated stock visible.
- Transfer birds between source and destination cages with quantity/date/batch/reason. Both cage counts change atomically; overall live count remains unchanged.
- Block overcapacity, invalid source quantity, inactive/maintenance destinations (unless explicit approved override) and negative occupancy. Test concurrent allocation near capacity.
- Cage-level mortality, feed, processing and maintenance/cleaning/availability. When processing or selling live birds, reduce correct cage and batch stock.
- Cage dashboard: occupancy/capacity/free space, batch composition, mortality, consumption, status and history. Totals must reconcile with batch stock and unallocated stock.

### R10 — Mortality and loss

- Record daily deaths, cage, batch if known, approximate purchase date if unknown, quantity, optional cause/notes/actor.
- Reduce live/cage/batch count exactly once. Calculate chick purchase-cost loss using matching batch price. If actual batch unknown, present feasible cage/batch candidates and price range or owner-confirmed allocation, with estimate explicitly labelled. An owner-approved FIFO/weighted-average/manual method may be offered; don't silently choose incorrect batch.
- Distinguish estimated chick-only loss requested by owner from full carrying-cost accounting loss (feed and other capitalized production costs may be relevant according to policy). No double counting between inventory write-off, mortality reporting and COGS. Prevent deaths above available stock. Support corrections with traceability.

### R11 — Feed and farm operations

- Buy feed in configurable units (kg, bag/other with conversion), track stock and cost, seller, date, quantity.
- Record consumption by cage/batch/day or farm level. Allocate costs to appropriate batches by approved method (manual or proportional); mixed-batch consumption must not deduct twice.
- Record medicine, vaccinations, cleaning, repairs, fuel/transport, electricity, water, labour and other farm expenses. Track production cost appropriately; do not recognize the same inventory cost when purchased and again when consumed.

### R12 — Processing, weights and yield

- Record processing date/session, number of birds, source cages and batches, total live weight and total dressed weight after slaughter and skin removal, notes, relevant costs.
- Support processing from multiple cages/batches and partial sessions. Live quantity/cage occupancy drops; dressed stock increases with provenance and appropriate transferred cost. No more birds processed than available.
- Yield % = dressed kg / live kg × 100. Weight reduction = live kg - dressed kg. Average weights = total divided by count where relevant. Reject zero live weight, negative/nonfinite values, inconsistent units and unreasonable dressed > live weight unless an explicitly approved product scenario justifies it.
- Aggregate yield should use total dressed weight / total live weight for a weight-weighted percentage, not a simple average of unequal-sized sessions unless specified.

### R13 — Daily rate

- Enter daily base market price, product/weight basis, measured yield, calculated selling rate, override/manual confirmation and rate history.
- The described possible formula is base live-weight rate divided by yield ratio, e.g. 840 / 0.70 = LKR 1,200/kg dressed. Confirm the exact existing business formula and price basis with owner before judging implementation; this example is provisional, not approved.
- Guard against divide by zero, percent vs decimal confusion, wrong unit basis, rounding and date selection. Preserve historical rates/invoice amounts when current rate changes.

### R14 — Inventory for eggs, feed and all goods

- Track chicks/live birds, dressed chicken, eggs, feed, medicines, groceries and other configured products; quantity, unit, value, conversion, available stock, category, status and reorder thresholds where implemented.
- Stock movements: purchase, sale, processing inputs/outputs, farm consumption, home consumption, mortality/loss, barter in/out, returns, corrections, transfers. Track location/destination and costing.
- Eggs/feed may be bought and split between resale, farm use and home use. Support trays/pieces and bags/kg conversions according to owner-confirmed conversion values.
- Reconcile opening + inbound - outbound = closing; avoid negative stock and double deductions. Correct historical inventory valuation using confirmed FIFO/weighted-average/lot method, including production conversion and cost. Never silently edit current quantity to resolve discrepancies.

### R15 — Home, farm and shared accounts

- Separate household financial ledger/cost centre; groceries, electricity, water, fuel, rent, education/fees, tax/VAT where applicable, salaries, household maintenance and other custom categories.
- Household goods taken from farm stock or received via buyer barter reduce inventory or record appropriate household consumption with no duplicate cash/expense. Support goods used on farm vs sold vs household.
- One-time/recurring or partial expense where implemented; shared expenses split by approved allocation. Show farm vs home vs combined owner view without misclassifying home expenses as farm operating costs.

### R16 — Workers

- Add/edit/deactivate workers; role/contact, salary/wage, frequency, start date, farm/home/both assignment.
- Record salaries, advances, partial payments, outstanding salaries, cost allocation and history. Validate handling of advances, salary settlement and duplicate payment.

### R17 — Reports, exports, reminders

- Day/week/month/3/6/12 months/custom date filters. Provide party statements, payable/receivable breakdown, sales/revenue, actual collections/payments, expenses, margins/profit/loss, mortality, cage/batch/feed/processing, stock/valuation and home category reports. Include cash/bank and worker reports and accounting reports if implemented.
- Cross-check report details with dashboard, documents, ledgers and period cutoffs. Do not confuse balance as-of figures with period activity.
- PDF/CSV exports should have complete accurate values, filters, dates, currency and permissions. Verify file generation and share preview without sending real data externally.
- Notifications/reminders for balance, maturity, stock, cheques, recurring expenses/salary where implemented; classify requested vs suggested scope.
- Setup categories/units/rates, search/filter, attachment security and document numbering.

### R18 — Offline, synchronization and recovery

- Essential entries (purchase, sale, payment, mortality, feed/expense) should work or show clear behavior offline, with cached data and local pending state, unique client operation IDs, outbox and retry.
- Reconnection, restart while pending, connection loss after server commit but before acknowledgement, repeated tap/request, stale cached records, multi-device conflicts and duplicate prevention.
- Server is authoritative for validation, including stock/capacity/financial constraints; do not silently overwrite posted records. Show failure/retry/confirmation states. Reconcile exactly-once business effects even when delivery is at-least-once.
- Accuracy and availability after app background/restart, session expiration, intermittent connectivity; backup/restore and recoverability verified on approved isolated environment if possible.

### R19 — Future extension readiness (not necessarily implemented)

- Future shop integration: secure versioned API, external transaction IDs, deduplication/sync logs, inventory transfers, retail sales, expenses and consolidated finance. Same-owner farm-to-shop transfers are internal, not consolidated external revenue until external sale.
- Future predictions: retain dated chick/egg/feed/chicken prices, feed, mortality, growth, yield, production cost, sales and stable household expense patterns (bills/salaries), so later forecasting, profit ranges and price sensitivity can be developed. Do not confuse forecasts with actuals; inadequate historical data should be disclosed.
- Multi-farm extensibility and localization (English/Sinhala readiness suggested) should be evaluated against agreed release scope, not treated as automatically mandatory final MVP features.

## 4. Business rules to confirm before asserting results

1. Exact sale-rate formula, whether base price is live or dressed, date/override/rounding.
2. Whether mixed batches are allowed in the same cage, actual capacity per cage, unallocated/sold/processed status conventions.
3. Unknown mortality date matching, allocation/cost policy and reporting of estimates vs carrying-cost write-off.
4. Feed and other growing costs: per-batch/cage/farm allocation and costing/valuation approach for saleable stock.
5. Unit conversion per feed bag/tray, agreed barter valuation, inbound/outbound goods and how owner offsets are documented.
6. Shared or separate farm/home cash, worker salary classification, expense vs inventory vs owner's drawing.
7. Cheque recognition, advances, returns, reversals, taxes, discounts, expense accrual and report basis.
8. Confirmed implemented-vs-deferred release scope and future shop ownership/business units.
9. Roles and authorization rules, offline final posting requirements, test backend and APK-to-source version identity.

Ask only when material to expected outcomes. Document assumptions and use BLOCKED for confirmed ambiguity; continue other cases. Do not invent defaults silently or mark a mismatch a defect when a newer client-approved rule supersedes this baseline.

## 5. QA execution steps

### 5.1 Local setup and discovery

- Verify pwd, uname -s (Darwin expected), Git status/commit, repository structure, AGENTS.md and QA documentation. Inspect app manifests, package dependencies, test scripts, data model/migrations, RLS, API interfaces, auth, posting functions, offline code and reporting paths. No modifications to application.
- Run adb version and adb devices -l; confirm authorized device and Folokora package/version. Determine device resolution, Android version, ABI, and available tools. Install only missing approved testing tools if needed.
- Use ADB for UI hierarchy, screenshots, logcat and app/activity discovery; Maestro for reproducible UI flows if compatible; Appium/UIAutomator2 if required. Prefer stable text/accessibility/test IDs, with coordinates only as fallback. Use scrcpy optionally for mirroring. Record tooling and exact commands without secrets.
- Perform smoke tests on designated build; identify navigation, auth, tabs, modals, settings, icons, controls, filtering, scrolling, forms, links, keyboard, dialogs and error states.
- Inventory every screen and actionable element, its entry route, role, state, expected effect and actual coverage. Include contextual actions in lists and menus, disabled/conditional actions and hardware/system back where applicable.
- Inspect existing tests before running; run safe lint/typecheck/unit tests against source, plus existing integration tests only when approved isolated configuration is verified. Avoid commands that generate or modify tracked artifacts. Document source-vs-APK evidence separately.

### 5.2 Test planning and execution

- Convert each R01–R19 into detailed acceptance criteria, user stories/use cases and atomic test IDs. Map UI inventory to tests; every discovered actionable element must be linked to a test or an explicit reason not tested.
- Use positive, negative, boundary, state transition, equivalence class, cross-module, regression, accessibility, recovery and non-functional scenarios.
- Create reproducible QA fixtures with unique QA_<runID> identifiers. Record baseline state before operations and validate both immediate and persisted state. Test after navigation/reload/restart, and after read-only backend reconciliation where authorized.
- Do not merely generate tests; execute all feasible tests and persist actual outcomes/evidence as you go. Do not call an action itself a pass without checking the business result and unintended side effects.
- Keep a checkpoint/progress file and resume from remaining tests if context or time limits intervene. Never stop silently with an incomplete audit.
- Use statuses PASS, FAIL, BLOCKED, NOT RUN, NOT IMPLEMENTED, NOT APPLICABLE. Separate missing in-scope features from deferred/out-of-scope items and assumptions. Report line-level code evidence as static findings and distinguish confirmed runtime defects, likely risks and unverified cases.

### 5.3 Essential end-to-end reference scenarios

Isolate each scenario or record opening balances; examples are synthetic QA data. Taxes/discounts assumed zero unless configured and approved; use independent Decimal arithmetic.

**E2E-01: Purchase → cages → mortality → processing → sale → settlement**

1. Buy 100 chicks at LKR 250 = 25,000; pay 10,000 cash. Verify payable 15,000; cash out 10,000; batch 100.
2. Allocate 60 to cage A and 40 to B (capacity permitting). Transfer 10 A→B: A=50, B=50, total=100.
3. Record 5 deaths in A of this known batch: A=45, B=50, total=95. Chick-only mortality loss=1,250 (full accounting loss follows confirmed policy).
4. Process 40 birds from B, with 80 kg live and 56 kg dressed: yield=70%, reduction=24 kg, average live=2 kg, dressed=1.4 kg. A=45, B=10, live total=55; dressed stock +56 kg.
5. Sell all 56 kg for an explicitly entered test rate of 1,000/kg: sales revenue 56,000, dressed stock zero. Collect 30,000 cash and receive groceries with agreed value 6,000 credited to buyer: buyer receivable 20,000. Vendor payable still 15,000. Sales cash inflow 30,000; barter not cash; documented grocery destination and value. Net cash movement from the specified purchase/collection = +20,000, ignoring other expenses.
6. Verify report totals, ledger postings and persistence. Do not assert production profit if feed/processing/cost policy is not confirmed.

**E2E-02: Inventory flows**
- Buy 100 kg feed at test unit cost 100 (10,000 total). Consume 60 kg for farm, sell 20 kg, transfer 10 kg to home (only if allowed as test scenario), remaining 10 kg. Verify stock reduction once per movement, farm production cost allocation 6,000, sold inventory cost 2,000, home consumption 1,000, ending inventory 1,000 under single-lot cost. Repeat with eggs/trays where appropriate.
- Add another lot at a different price; test confirmed valuation and unit conversion, return and adjustment.

**E2E-03: Credit vendor settlement**
- Purchase 100,000 on credit; cash payment 40,000, outgoing barter of agreed 20,000 backed by inventory. Payable 40,000; cash out 40,000; goods out once; no duplicated revenue/expense. Verify final payment and zero outstanding. Test payment across multiple bills, advance and return.

**E2E-04: Credit buyer settlement/cheque**
- Sale 80,000; cash received 30,000; groceries received valued at 10,000; receivable 40,000. Test pending cheque, clearance and bounce according to confirmed policy. Reconcile cash, receivable, inventory/home postings and audit.

**E2E-05: Mixed batch mortality**
- Two batches with different unit costs 145 and 152. When owner confirms 10 and 5 deaths respectively, estimated chick-only loss 2,210. Validate candidate purchase dates, cage-specific available counts, estimate label, confirmation/reversal and no arbitrary allocation.

**E2E-06: Household and payroll**
- Record household utilities/groceries and worker salary advance/settlement. Ensure household expenses do not reduce farm operating profit incorrectly; shared allocation sums to total; salary advance not counted twice; stock used at home reduced once.

**E2E-07: Offline duplicate recovery**
- Save an authorized test transaction while offline; restart; reconnect; retry after simulated lost acknowledgement. Compare against expected single operation; verify pending/failed/synced states, persisted identity and conflict handling.

**E2E-08: Correction and reconciliation**
- Reverse a posted purchase/sale/payment with its dependent stock/journal/party effects according to approved rules; verify source record remains auditable and no duplicate reversal or new unbalanced entry appears.

## 6. Non-functional and technical audit

### Security and privacy (authorized staging only for active tests)

- Review authentication/session refresh/logout/expiry, credential handling, safe storage, transport configuration, error leakage, debug flags, dependency risks, APK permissions, deep links and file/attachment access.
- Inspect server-side authorization, RLS, function ownership/search paths if relevant, tenant/farm isolation, role enforcement, service/secret keys and logs. Test unauthorized/expired session, role restrictions and cross-tenant object access using approved test identities only. A hidden button is not authorization.
- Review input validation, safe query binding, mass-assignment risks, trusted vs client-controlled financial inputs, privileged API routes, rate limits and data exposure. No real credential guessing or production probing.
- Report evidence without exposing secrets. Static review alone does not establish runtime security. Device owner credentials are not enough to test all roles; request scoped test accounts.

### Concurrency, races, deadlocks, idempotency

- Review transaction boundaries, lock ordering, isolation levels, row/version checks, constraints, uniqueness keys, retry handling and optimistic updates. Check whether business validation remains true at commit under concurrency.
- In an isolated QA database, run small controlled concurrent cases for selling last stock, two allocations into near-full cage, two transfers from the same batch, death vs processing, simultaneous settlements on same balance, duplicate invoice number creation and conflicting offline sync.
- For each case define invariant: stock never negative; cage never above permitted capacity; sum across cells/batches conserved; no double payment or duplicate journal; unique invoice/operation IDs; no lost update; either safe rejection or correctly serialized outcomes.
- Test same operation ID repeated sequentially and simultaneously; network retry after committed response loss; double tap Save; distinct operation IDs with legitimate similar transactions; duplicate webhook/import (if present). Verify one business effect for one logical operation.
- Examine deadlock behavior via approved bounded contention scenarios; record transaction outcomes, latency, retries, database logs/lock evidence (if accessible). Do not equate absence of observed deadlock with proof none can occur. Do not deliberately destabilize a live service.

### Data reliability and accountability

- Verify atomic posting across stock, cage, batch, party ledger, journal and reports. Failure injection in isolated environment: rollback or explicit consistent correction, no orphan rows/partial effects.
- Reconcile journal debits=credits, subsidiary totals=control accounts where appropriate, stock quantity/value, cash movement, payable/receivable and dashboard/reports. Verify decimal precision and rounding, null/zero handling, unique references, foreign keys, historical snapshots, dates/timezone and authoritative data sources.
- Review audit records for actor, timestamps, original+reversal references, unauthorized edits and immutable history. Accountants/owners should be able to trace each total to original transactions.
- Verify persistence across app reload, logout, network loss and restart. Review backup/restore policy; demonstrate restoration only in an approved isolated environment. Distinguish verified recovery vs documented configuration.

### Performance, speed and availability

- Capture device/build, network conditions, fixture volume, cold/warm launches and repeated measurements; use device monotonic timing, ADB startup metrics, frame/jank/logs, API timing and query plans where authorized.
- Benchmark login, first dashboard, list/search/filter, purchase/sale/payment save, cage/mortality/processing, reports for long date ranges and PDF export. Measure repeated samples, median and p95 where sample size supports it; include number of samples and failures.
- Check UI responsiveness, scrolling, keyboard, large lists, slow network, loading feedback, retries, stale data, app background/resume, crash/ANR logs and offline recovery.
- Check query efficiency, missing index candidates, N+1, pagination, expensive aggregates, local data handling and memory use. Avoid speculative claims without evidence. No load testing against production; agreed small load in staging only.
- No SLA or performance thresholds were supplied: report measured metrics and propose thresholds separately for client approval, rather than inventing pass/fail targets.

### UX, accessibility and usability

- Inspect every reachable screen and actionable control with appropriate accounts/states: buttons, tabs, icons, dialogs, menu items, form fields, pickers, filters, sorting, search, scrolling, list actions, empty/loading/error states, back navigation, keyboard obstruction and confirmations.
- Check readability, touch targets, labels, focus/accessibility names, contrast, local currency/date formats, truncation, layout, feedback and accidental duplicate submission. Test common screen sizes/scale where available without modifying installed APK.
- Distinguish visual automation findings from human usability and client acceptance. Android physical-device testing does not establish iOS compatibility; report iOS as not tested unless separately executed. Verify only one device/version unless tested on more.

## 7. Evidence and outputs

Create a separate QA folder, e.g. ~/Folokora-QA/<run-id>/, containing:
- requirements-baseline.md or copy/link of this file; scope/assumptions/decisions and environment/build manifest
- screen-inventory.csv, ui-element-inventory.csv, navigation-map.md
- requirements-traceability.csv, test-cases.csv, test-execution.csv
- source-audit.md, security-assessment.md, reliability-concurrency.md, performance-results.csv, reconciliation.md
- reusable Maestro/Appium flows or other scripts; independent numerical oracle scripts; README and instructions to rerun
- evidence/screenshots, evidence/logs, evidence/recordings if appropriate, redacted and referenced by ID
- bug-register.csv and final-qa-report.md
- optional progress.md checkpoint with pending cases and blockers

Each test record: test ID, requirement ID, module, user story/use case, preconditions, role, exact inputs/fixtures, steps, expected result, actual result, status, evidence references, execution timestamp, build/device, verification basis (UI/source/API/database), and linked bug. Maintain distinct planned vs executed counts.

Each defect: bug ID, title/module, requirement/test ID, severity/priority, exact reproduction steps, expected/actual, relevant source file:line where known, evidence, build/device, frequency/reproducibility, affected data/impact, workaround and suggested remediation (report only, do not implement). Deduplicate related defects; label suspected issues as hypotheses until confirmed.

Severity: P0 critical (financial/data corruption, major security breach, core system unusable); P1 high (core workflow fails or incorrect balances/stock); P2 medium (partial failure/workaround); P3 low (minor UI/usability). Judge actual impact and evidence.

Coverage report: requirements covered / in-scope requirements; screen/control coverage (including roles/states); planned, executed, pass/fail/blocked/not-run/not-implemented counts; pass rate denominator explicitly stated; unverified API/database/non-functional claims; missing approvals/requirements. Include meaningful quantitative performance results, financial and stock reconciliation and defect counts. Source review and automated UI tests are different evidence types; do not conflate them.

Release recommendation: NO-GO if unresolved critical financial/data/security issues; conditional only with explicit criteria; never certify total coverage, security or correctness beyond performed tests. Provide residual risk, outstanding manual acceptance (client pricing/workflow, accessibility, iOS, etc.), regression suite and recommended priority of fixes. Do not fabricate results.

## 8. Start instruction

Start with local access verification, read-only repository inspection and explicit test environment confirmation. Then discover screens, trace requirements, execute actual tests and report evidence. If blocked on backend/test accounts/device, continue independent work and state precisely which tests remain. Preserve the app source and APK, and keep QA work separate. The end goal is a defensible assessment of the existing Folokora app, not building another app.
