import type { Db } from '../db';
import { all, first } from '../db';
import { addDays } from '../lib/time';

/** Read models for the app's lists and pickers. Balances are always computed, never stored. */

const NOT_REVERSED = (type: string, col = 'id') =>
  `NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = '${type}' AND r.source_id = ${col})`;

export const businessUnits = (db: Db, org: string) =>
  all(db, 'SELECT id, kind, code, name, is_active FROM business_units WHERE org_id = ? ORDER BY kind, name', org);

export function parties(db: Db, org: string, q?: string, role?: string) {
  return all(
    db,
    `SELECT p.id, p.name, p.phone, p.address, p.status,
            (SELECT group_concat(role) FROM party_roles WHERE party_id = p.id) AS roles,
            COALESCE((SELECT SUM(l.debit_cents - l.credit_cents) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
               WHERE l.party_id = p.id AND a.system_key = 'accounts_receivable'), 0) AS receivable_cents,
            COALESCE((SELECT SUM(l.credit_cents - l.debit_cents) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
               WHERE l.party_id = p.id AND a.system_key = 'accounts_payable'), 0) AS payable_cents
       FROM parties p
      WHERE p.org_id = ? AND (? IS NULL OR p.name LIKE '%' || ? || '%' OR p.phone LIKE '%' || ? || '%')
        AND (? IS NULL OR EXISTS (SELECT 1 FROM party_roles r WHERE r.party_id = p.id AND r.role = ?))
      ORDER BY p.name LIMIT 500`,
    org, q ?? null, q ?? null, q ?? null, role ?? null, role ?? null,
  );
}

export async function party(db: Db, org: string, id: string) {
  const p = await first<Record<string, unknown> & { id: string; name: string }>(db, 'SELECT * FROM parties WHERE id = ? AND org_id = ?', id, org);
  if (!p) return null;
  const roles = await all<{ role: string }>(db, 'SELECT role FROM party_roles WHERE party_id = ?', id);
  return { ...p, roles: roles.map((r) => r.role) };
}

/** Party ledger (AR + AP sub-ledger) with running balance and separate AR/AP totals. */
export async function partyLedger(db: Db, org: string, partyId: string, from = '0000-01-01', to = '9999-12-31') {
  const opening = await first<{ b: number | null; ar: number | null; ap: number | null }>(
    db,
    `SELECT SUM(l.debit_cents - l.credit_cents) AS b,
            SUM(CASE WHEN a.system_key = 'accounts_receivable' THEN l.debit_cents - l.credit_cents ELSE 0 END) AS ar,
            SUM(CASE WHEN a.system_key = 'accounts_payable' THEN l.credit_cents - l.debit_cents ELSE 0 END) AS ap
       FROM journal_lines l
       JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE l.party_id = ? AND l.org_id = ? AND a.system_key IN ('accounts_receivable','accounts_payable') AND e.entry_date < ?`,
    partyId, org, from,
  );
  const rows = await all<{ debit_cents: number; credit_cents: number; ledger: string }>(
    db,
    `SELECT e.entry_date, e.ref_no AS journal_ref, e.memo, e.source_type, e.source_id, a.system_key AS ledger,
            l.debit_cents, l.credit_cents
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id JOIN accounts a ON a.id = l.account_id
      WHERE l.party_id = ? AND l.org_id = ? AND a.system_key IN ('accounts_receivable','accounts_payable')
        AND e.entry_date BETWEEN ? AND ?
      ORDER BY e.entry_date, e.created_at, l.line_no`,
    partyId, org, from, to,
  );
  let run = opening?.b ?? 0;
  let ar = opening?.ar ?? 0;
  let ap = opening?.ap ?? 0;
  const mapped = rows.map((r) => {
    if (r.ledger === 'accounts_receivable') ar += r.debit_cents - r.credit_cents;
    else if (r.ledger === 'accounts_payable') ap += r.credit_cents - r.debit_cents;
    return { ...r, balance_cents: (run += r.debit_cents - r.credit_cents) };
  });
  return {
    openingCents: opening?.b ?? 0,
    openingReceivableCents: opening?.ar ?? 0,
    openingPayableCents: opening?.ap ?? 0,
    rows: mapped,
    closingCents: run,
    receivableCents: ar,
    payableCents: ap,
  };
}

/** Documents with an outstanding balance (for allocating payments). */
export function openDocuments(db: Db, org: string, partyId: string | null, type: 'sale' | 'purchase' | 'salary' | 'expense') {
  const src = {
    sale: `SELECT 'sale' AS document_type, id, ref_no, party_id AS counterparty_id, sale_date AS doc_date, due_date, total_cents FROM sales WHERE org_id = ?`,
    purchase: `SELECT 'purchase' AS document_type, id, ref_no, party_id AS counterparty_id, purchase_date AS doc_date, due_date, total_cents FROM purchases WHERE org_id = ?`,
    salary: `SELECT 'salary' AS document_type, id, ref_no, worker_id AS counterparty_id, period_end AS doc_date, NULL AS due_date, gross_cents AS total_cents FROM salary_records WHERE org_id = ?`,
    expense: `SELECT 'expense' AS document_type, id, ref_no, party_id AS counterparty_id, expense_date AS doc_date, NULL AS due_date, total_cents FROM expenses WHERE org_id = ? AND money_account_id IS NULL`,
  }[type];
  return all(
    db,
    `SELECT d.*, d.total_cents - COALESCE((SELECT SUM(a.amount_cents) FROM settlement_allocations a
              WHERE a.document_type = d.document_type AND a.document_id = d.id
                AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'settlement' AND r.source_id = a.settlement_id)), 0) AS outstanding_cents
       FROM (${src}) d
      WHERE (? IS NULL OR d.counterparty_id = ?) AND ${NOT_REVERSED(type, 'd.id')}
        AND outstanding_cents > 0
      ORDER BY d.doc_date, d.ref_no`,
    org, partyId, partyId,
  );
}

export function cages(db: Db, org: string) {
  return all(
    db,
    `SELECT c.*, COALESCE((SELECT SUM(quantity) FROM chicken_movements WHERE cage_id = c.id), 0) AS occupancy,
            (SELECT MAX(record_date) FROM cage_maintenance_records WHERE cage_id = c.id AND kind = 'cleaning') AS last_cleaned,
            (SELECT json_group_array(json_object('batchId', x.batch_id, 'batchNo', x.batch_no, 'quantity', x.q)) FROM
               (SELECT m.batch_id, b.batch_no, SUM(m.quantity) AS q FROM chicken_movements m JOIN chicken_batches b ON b.id = m.batch_id
                 WHERE m.cage_id = c.id GROUP BY m.batch_id HAVING SUM(m.quantity) > 0) x) AS batches_json
       FROM cages c WHERE c.org_id = ? ORDER BY c.code`,
    org,
  ).then((rows) => rows.map((r: any) => ({ ...r, batches: JSON.parse(r.batches_json ?? '[]'), batches_json: undefined })));
}

export function batches(db: Db, org: string, status?: string) {
  return all(
    db,
    `SELECT b.*, p.name AS vendor_name,
            COALESCE((SELECT SUM(quantity) FROM chicken_movements WHERE batch_id = b.id), 0) AS remaining,
            COALESCE((SELECT SUM(quantity) FROM chicken_movements WHERE batch_id = b.id AND cage_id IS NULL), 0) AS unhoused,
            date(b.purchase_date, '+' || (b.expected_growth_days - b.age_days_at_purchase) || ' days') AS expected_maturity_date
       FROM chicken_batches b LEFT JOIN parties p ON p.id = b.party_id
      WHERE b.org_id = ? AND (? IS NULL OR b.status = ?)
      ORDER BY b.purchase_date DESC, b.batch_no DESC`,
    org, status ?? null, status ?? null,
  );
}

export async function batchDetail(db: Db, org: string, id: string) {
  const b = await first(db, 'SELECT * FROM chicken_batches WHERE id = ? AND org_id = ?', id, org);
  if (!b) return null;
  const history = await all(
    db,
    `SELECT m.movement_date, m.movement_type, m.quantity, m.cost_cents, m.reason, c.name AS cage_name, m.source_type, m.source_id, m.created_at
       FROM chicken_movements m LEFT JOIN cages c ON c.id = m.cage_id WHERE m.batch_id = ? ORDER BY m.created_at`,
    id,
  );
  const byCage = await all(
    db,
    `SELECT m.cage_id, c.name AS cage_name, SUM(m.quantity) AS quantity FROM chicken_movements m LEFT JOIN cages c ON c.id = m.cage_id
      WHERE m.batch_id = ? GROUP BY m.cage_id HAVING SUM(m.quantity) <> 0`,
    id,
  );
  return { batch: b, byCage, history };
}

export function inventoryItems(db: Db, org: string) {
  return all(
    db,
    `SELECT i.*, c.name AS category_name,
            COALESCE((SELECT SUM(quantity_milli) FROM inventory_movements WHERE item_id = i.id), 0) AS quantity_milli,
            COALESCE((SELECT SUM(total_cost_cents) FROM inventory_movements WHERE item_id = i.id), 0) AS value_cents,
            (SELECT json_group_object(business_unit_id, q) FROM (SELECT business_unit_id, SUM(quantity_milli) AS q
               FROM inventory_movements WHERE item_id = i.id GROUP BY business_unit_id)) AS by_bu_json
       FROM inventory_items i LEFT JOIN inventory_categories c ON c.id = i.category_id
      WHERE i.org_id = ? ORDER BY i.item_class, i.name`,
    org,
  ).then((rows) => rows.map((r: any) => ({ ...r, by_business_unit: JSON.parse(r.by_bu_json ?? '{}'), by_bu_json: undefined, low_stock: r.reorder_level_milli != null && r.quantity_milli <= r.reorder_level_milli })));
}

export function moneyAccounts(db: Db, org: string) {
  return all(
    db,
    `SELECT m.id, m.kind, m.name, m.bank_name, m.account_last4, m.business_unit_id, m.is_active,
            COALESCE((SELECT SUM(debit_cents - credit_cents) FROM journal_lines WHERE account_id = m.ledger_account_id), 0) AS balance_cents
       FROM money_accounts m WHERE m.org_id = ? ORDER BY m.kind, m.name`,
    org,
  );
}

export const cheques = (db: Db, org: string, status?: string) =>
  all(
    db,
    `SELECT c.*, p.name AS party_name FROM cheques c LEFT JOIN parties p ON p.id = c.party_id
      WHERE c.org_id = ? AND (? IS NULL OR c.status = ?) ORDER BY c.cheque_date`,
    org, status ?? null, status ?? null,
  );

export const expenseCategories = (db: Db, org: string) =>
  all(db, 'SELECT id, name, scope, is_active FROM expense_categories WHERE org_id = ? ORDER BY scope, name', org);

export const workers = (db: Db, org: string) =>
  all(
    db,
    `SELECT w.*, COALESCE((SELECT SUM(l.credit_cents - l.debit_cents) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
              WHERE l.worker_id = w.id AND a.system_key = 'salaries_payable'), 0) AS salary_payable_cents,
            COALESCE((SELECT SUM(wa.share_bp) FROM worker_assignments wa JOIN business_units b ON b.id = wa.business_unit_id
              WHERE wa.worker_id = w.id AND b.kind = 'farm'
                AND wa.effective_from = (SELECT MAX(effective_from) FROM worker_assignments WHERE worker_id = w.id)), 0) AS farm_share_bp
       FROM workers w WHERE w.org_id = ? ORDER BY w.name`,
    org,
  );

export const dailyPrices = (db: Db, org: string, from: string, to: string) =>
  all(
    db,
    `SELECT d.*, v.formula, v.version, v.confirmed_by_owner FROM daily_prices d LEFT JOIN pricing_rule_versions v ON v.id = d.rule_version_id
      WHERE d.org_id = ? AND d.price_date BETWEEN ? AND ? AND d.superseded_by_id IS NULL ORDER BY d.price_date DESC, d.product_type`,
    org, from, to,
  );

export const pricingRules = (db: Db, org: string) =>
  all(
    db,
    `SELECT r.product_type, r.name, v.id AS version_id, v.version, v.formula, v.params_json, v.effective_from, v.confirmed_by_owner
       FROM pricing_rules r JOIN pricing_rule_versions v ON v.rule_id = r.id WHERE r.org_id = ? ORDER BY r.product_type, v.version DESC`,
    org,
  );

export const settings = (db: Db, org: string) =>
  all(db, 'SELECT key, value_json, needs_confirmation, confirmed_at FROM settings WHERE org_id = ? ORDER BY key', org).then((rows) =>
    rows.map((r: any) => ({ ...r, value: JSON.parse(r.value_json), value_json: undefined })),
  );

export const notifications = (db: Db, org: string) =>
  all(db, 'SELECT * FROM notifications WHERE org_id = ? ORDER BY created_at DESC LIMIT 100', org);

export const auditLog = (db: Db, org: string, entityType?: string, entityId?: string) =>
  all(
    db,
    `SELECT a.*, u.full_name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      WHERE a.org_id = ? AND (? IS NULL OR a.entity_type = ?) AND (? IS NULL OR a.entity_id = ?)
      ORDER BY a.created_at DESC LIMIT 200`,
    org, entityType ?? null, entityType ?? null, entityId ?? null, entityId ?? null,
  );

export async function saleDocument(db: Db, org: string, id: string) {
  const sale = await first<any>(
    db,
    `SELECT s.*, p.name AS party_name, p.phone AS party_phone, p.address AS party_address, o.name AS org_name,
            ${NOT_REVERSED('sale', 's.id')} AS is_active
       FROM sales s JOIN parties p ON p.id = s.party_id JOIN organizations o ON o.id = s.org_id WHERE s.id = ? AND s.org_id = ?`,
    id, org,
  );
  if (!sale) return null;
  const items = await all(
    db,
    `SELECT si.*, COALESCE(i.name, 'Live chicken (batch ' || b.batch_no || ')') AS description, i.unit
       FROM sale_items si LEFT JOIN inventory_items i ON i.id = si.inventory_item_id LEFT JOIN chicken_batches b ON b.id = si.batch_id
      WHERE si.sale_id = ? ORDER BY si.line_no`,
    id,
  );
  const payments = await all(
    db,
    `SELECT s.ref_no, s.settlement_date, s.method, a.amount_cents, ${NOT_REVERSED('settlement', 's.id')} AS is_active
       FROM settlement_allocations a JOIN settlements s ON s.id = a.settlement_id
      WHERE a.document_type = 'sale' AND a.document_id = ? ORDER BY s.settlement_date`,
    id,
  );
  return { sale, items, payments };
}

export const upcomingMaturity = (db: Db, org: string, today: string, days = 7) =>
  all(
    db,
    `SELECT * FROM (SELECT b.id, b.batch_no, date(b.purchase_date, '+' || (b.expected_growth_days - b.age_days_at_purchase) || ' days') AS due,
                           (SELECT SUM(quantity) FROM chicken_movements WHERE batch_id = b.id) AS remaining
                      FROM chicken_batches b WHERE b.org_id = ? AND b.status = 'active')
      WHERE due <= ? ORDER BY due`,
    org, addDays(today, days),
  );

export const members = (db: Db, org: string) =>
  all(
    db,
    `SELECT u.id AS user_id, u.full_name, u.email, u.phone, r.key AS role_key, r.name AS role_name, m.status
       FROM memberships m JOIN users u ON u.id = m.user_id JOIN roles r ON r.id = m.role_id
      WHERE m.org_id = ? ORDER BY m.status, u.full_name`,
    org,
  );

export const roles = (db: Db, org: string) =>
  all<{ key: string; name: string; permissions: string | null }>(
    db,
    `SELECT r.key, r.name, (SELECT group_concat(permission_key) FROM role_permissions WHERE role_id = r.id) AS permissions
       FROM roles r WHERE r.org_id = ? ORDER BY r.is_system DESC, r.name`,
    org,
  ).then((rows) => rows.map((r) => ({ ...r, permissions: r.permissions ? r.permissions.split(',').sort() : [] })));

export const recurring = (db: Db, org: string) =>
  all(
    db,
    `SELECT r.id, r.description, r.amount_cents, r.frequency, r.next_due_date, r.is_active, r.split_json, c.name AS category_name, c.scope,
            (SELECT MAX(expense_date) FROM expenses WHERE recurring_id = r.id) AS last_posted
       FROM recurring_expenses r JOIN expense_categories c ON c.id = r.category_id WHERE r.org_id = ? ORDER BY r.is_active DESC, r.next_due_date`,
    org,
  ).then((rows) => rows.map((r: any) => ({ ...r, split: JSON.parse(r.split_json), split_json: undefined })));

export const reconciliations = (db: Db, org: string) =>
  all(
    db,
    `SELECT b.id, b.statement_date, b.statement_balance_cents, b.ledger_balance_cents,
            b.statement_balance_cents - b.ledger_balance_cents AS difference_cents, b.notes, m.name AS account_name
       FROM bank_reconciliations b JOIN money_accounts m ON m.id = b.money_account_id
      WHERE b.org_id = ? ORDER BY b.statement_date DESC, b.created_at DESC LIMIT 50`,
    org,
  );

/** Recent reversible records (anything that posted a journal entry, plus bird housing/transfers). */
export const reversibleTransactions = (db: Db, org: string, from: string, to: string, q?: string) =>
  all(
    db,
    `SELECT * FROM (
       SELECT e.source_type, e.source_id, e.entry_date AS date, e.ref_no AS journal_ref, e.memo AS description, e.created_at,
              CASE e.source_type
                WHEN 'sale' THEN (SELECT total_cents FROM sales WHERE id = e.source_id)
                WHEN 'purchase' THEN (SELECT total_cents FROM purchases WHERE id = e.source_id)
                WHEN 'settlement' THEN (SELECT amount_cents FROM settlements WHERE id = e.source_id)
                WHEN 'expense' THEN (SELECT total_cents FROM expenses WHERE id = e.source_id)
                WHEN 'salary' THEN (SELECT gross_cents FROM salary_records WHERE id = e.source_id)
                WHEN 'money_transfer' THEN (SELECT amount_cents FROM money_transfers WHERE id = e.source_id)
                ELSE (SELECT SUM(debit_cents) FROM journal_lines WHERE entry_id = e.id) END AS amount_cents
         FROM journal_entries e
        WHERE e.org_id = ?1 AND e.reversal_of_id IS NULL
          AND e.source_type IN ('purchase','sale','settlement','expense','salary','money_transfer','capital','mortality','feed','processing','stock_operation','commission','commission_payment')
       UNION ALL
       SELECT 'bird_operation', b.id, b.operation_date, b.ref_no,
              CASE b.operation_type WHEN 'allocation' THEN 'Housed ' WHEN 'transfer' THEN 'Moved ' ELSE 'Adjusted ' END
                || b.quantity || ' birds of ' || cb.batch_no, b.created_at, 0
         FROM bird_operations b JOIN chicken_batches cb ON cb.id = b.batch_id WHERE b.org_id = ?1
     ) t
     WHERE t.date BETWEEN ?2 AND ?3
       AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = t.source_type AND r.source_id = t.source_id)
       AND (?4 IS NULL OR t.description LIKE '%' || ?4 || '%' OR t.journal_ref LIKE '%' || ?4 || '%')
     ORDER BY t.date DESC, t.created_at DESC LIMIT 200`,
    org, from, to, q ?? null,
  );

export const integrations = (db: Db, org: string) =>
  all(
    db,
    `SELECT e.id, e.kind, e.name, e.business_unit_id, b.name AS business_unit_name, e.status, e.created_at,
            (SELECT COUNT(*) FROM external_transaction_references r WHERE r.integration_id = e.id) AS synced_count,
            (SELECT MAX(l.created_at) FROM integration_sync_logs l WHERE l.integration_id = e.id) AS last_sync_at
       FROM external_integrations e LEFT JOIN business_units b ON b.id = e.business_unit_id
      WHERE e.org_id = ? ORDER BY e.created_at DESC`,
    org,
  );

export const integrationLogs = (db: Db, org: string, integrationId: string) =>
  all(
    db,
    `SELECT l.* FROM integration_sync_logs l JOIN external_integrations e ON e.id = l.integration_id
      WHERE e.org_id = ? AND l.integration_id = ? ORDER BY l.created_at DESC LIMIT 50`,
    org,
    integrationId,
  );

export const smsLogs = (db: Db, org: string, partyId?: string) =>
  all(
    db,
    `SELECT s.*, p.name AS party_name FROM sms_logs s LEFT JOIN parties p ON p.id = s.party_id
      WHERE s.org_id = ? AND (? IS NULL OR s.party_id = ?) ORDER BY s.created_at DESC LIMIT 100`,
    org,
    partyId ?? null,
    partyId ?? null,
  );

export const commissionAgents = (db: Db, org: string, q?: string) =>
  all(
    db,
    `SELECT a.*,
            COALESCE((SELECT SUM(tc.commission_cents) FROM transaction_commissions tc
              WHERE tc.agent_id = a.id AND ${NOT_REVERSED('commission', 'tc.id')}), 0) AS earned_cents,
            COALESCE((SELECT SUM(cp.amount_cents) FROM commission_payments cp
              WHERE cp.agent_id = a.id AND ${NOT_REVERSED('commission_payment', 'cp.id')}), 0) AS paid_cents,
            COALESCE((SELECT SUM(tc.commission_cents) FROM transaction_commissions tc
              WHERE tc.agent_id = a.id AND ${NOT_REVERSED('commission', 'tc.id')}), 0)
            - COALESCE((SELECT SUM(cp.amount_cents) FROM commission_payments cp
              WHERE cp.agent_id = a.id AND ${NOT_REVERSED('commission_payment', 'cp.id')}), 0) AS outstanding_cents,
            (SELECT COUNT(*) FROM transaction_commissions tc
              WHERE tc.agent_id = a.id AND ${NOT_REVERSED('commission', 'tc.id')}) AS tx_count
       FROM commission_agents a
      WHERE a.org_id = ? AND (? IS NULL OR a.name LIKE '%' || ? || '%' OR a.phone LIKE '%' || ? || '%')
      ORDER BY a.status, a.name`,
    org,
    q ?? null,
    q ?? null,
    q ?? null,
  );

export async function commissionAgentDetail(db: Db, org: string, id: string) {
  const agent = await first<any>(db, 'SELECT * FROM commission_agents WHERE id = ? AND org_id = ?', id, org);
  if (!agent) return null;
  const transactions = await all<any>(
    db,
    `SELECT tc.*, p.name AS party_name,
            COALESCE((SELECT SUM(al.amount_cents) FROM commission_payment_allocations al
               JOIN commission_payments cp ON cp.id = al.payment_id
              WHERE al.commission_id = tc.id AND ${NOT_REVERSED('commission_payment', 'cp.id')}), 0) AS paid_cents,
            ${NOT_REVERSED('commission', 'tc.id')} AS is_active
       FROM transaction_commissions tc LEFT JOIN parties p ON p.id = tc.party_id
      WHERE tc.org_id = ? AND tc.agent_id = ?
      ORDER BY tc.transaction_date DESC, tc.created_at DESC`,
    org,
    id,
  );
  const payments = await all<any>(
    db,
    `SELECT cp.*, m.name AS account_name, ${NOT_REVERSED('commission_payment', 'cp.id')} AS is_active
       FROM commission_payments cp JOIN money_accounts m ON m.id = cp.money_account_id
      WHERE cp.org_id = ? AND cp.agent_id = ?
      ORDER BY cp.payment_date DESC, cp.created_at DESC`,
    org,
    id,
  );
  const earnedCents = transactions.filter((t) => t.is_active).reduce((s, t) => s + t.commission_cents, 0);
  const paidCents = payments.filter((p) => p.is_active).reduce((s, p) => s + p.amount_cents, 0);

  const ledgerRaw = [
    ...transactions
      .filter((t) => t.is_active)
      .map((t) => ({
        id: t.id,
        date: t.transaction_date,
        createdAt: t.created_at,
        kind: t.source_type,
        refNo: t.ref_no,
        description: `${t.source_type} · ${t.party_name ?? 'Adjustment'} (${t.payer})`,
        creditCents: t.commission_cents > 0 ? t.commission_cents : 0,
        debitCents: t.commission_cents < 0 ? -t.commission_cents : 0,
      })),
    ...payments
      .filter((p) => p.is_active)
      .map((p) => ({
        id: p.id,
        date: p.payment_date,
        createdAt: p.created_at,
        kind: 'payment',
        refNo: p.ref_no,
        description: `Payout (${p.method}) · ${p.account_name}`,
        creditCents: 0,
        debitCents: p.amount_cents,
      })),
  ].sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));

  let bal = 0;
  const ledger = ledgerRaw.map((r) => {
    bal += r.creditCents - r.debitCents;
    return { ...r, balanceCents: bal };
  });

  return {
    agent,
    earnedCents,
    paidCents,
    outstandingCents: earnedCents - paidCents,
    transactions,
    payments,
    ledger,
  };
}

export const commissionRules = (db: Db, org: string, agentId?: string) =>
  all(
    db,
    `SELECT r.*, a.name AS agent_name
       FROM commission_rules r LEFT JOIN commission_agents a ON a.id = r.agent_id
      WHERE r.org_id = ? AND (? IS NULL OR r.agent_id = ? OR r.agent_id IS NULL)
      ORDER BY r.is_active DESC, r.name`,
    org,
    agentId ?? null,
    agentId ?? null,
  );

export const openCommissions = (db: Db, org: string, agentId: string) =>
  all(
    db,
    `SELECT * FROM (
       SELECT tc.id, tc.ref_no, tc.transaction_date, tc.source_type, tc.product_category, tc.commission_cents,
              tc.commission_cents - COALESCE((SELECT SUM(al.amount_cents) FROM commission_payment_allocations al
                JOIN commission_payments cp ON cp.id = al.payment_id
               WHERE al.commission_id = tc.id AND ${NOT_REVERSED('commission_payment', 'cp.id')}), 0) AS outstanding_cents
         FROM transaction_commissions tc
        WHERE tc.org_id = ? AND tc.agent_id = ? AND tc.commission_cents > 0 AND ${NOT_REVERSED('commission', 'tc.id')}
     ) WHERE outstanding_cents > 0 ORDER BY transaction_date`,
    org,
    agentId,
  );
