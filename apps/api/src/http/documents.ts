import { formatKg, formatLkr, formatQty } from '@farm/shared';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const shell = (title: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#1d1d1f;margin:32px;font-size:13px}
h1{font-size:20px;margin:0 0 4px} .muted{color:#6e6e73} table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{padding:6px 8px;border-bottom:1px solid #e5e5ea;text-align:left} td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
.tot td{font-weight:600;border-bottom:none} .void{color:#c00;font-weight:700;font-size:16px}
</style></head><body>${body}</body></html>`;

/** Printable invoice; the app converts it to PDF on the device (expo-print). */
export function invoiceHtml(d: { sale: any; items: any[]; payments: any[] }) {
  const s = d.sale;
  const paid = d.payments.filter((p) => p.is_active).reduce((a, p) => a + p.amount_cents, 0);
  const rows = d.items
    .map(
      (i) => `<tr><td>${esc(i.description)}</td>
        <td class="n">${i.head_count ? `${i.head_count} birds` : `${formatQty(i.quantity_milli)} ${esc(i.unit ?? '')}`}</td>
        <td class="n">${i.weight_g ? formatKg(i.weight_g) + ' kg' : ''}</td>
        <td class="n">${formatLkr(i.unit_price_cents, false)} ${i.price_basis === 'per_kg' ? '/kg' : ''}</td>
        <td class="n">${formatLkr(i.line_total_cents, false)}</td></tr>`,
    )
    .join('');
  return shell(
    `Invoice ${s.ref_no}`,
    `<h1>${esc(s.org_name)}</h1><div class="muted">INVOICE</div>
     ${s.is_active ? '' : '<p class="void">REVERSED / VOID</p>'}
     <p><b>${esc(s.ref_no)}</b> · ${esc(s.sale_date)}${s.due_date ? ` · due ${esc(s.due_date)}` : ''}</p>
     <p>Bill to: <b>${esc(s.party_name)}</b><br>${esc(s.party_phone)}<br>${esc(s.party_address)}</p>
     <table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Weight</th><th class="n">Price</th><th class="n">Amount (LKR)</th></tr></thead>
     <tbody>${rows}
     <tr class="tot"><td colspan="4" class="n">Subtotal</td><td class="n">${formatLkr(s.subtotal_cents, false)}</td></tr>
     ${s.discount_cents ? `<tr class="tot"><td colspan="4" class="n">Discount</td><td class="n">-${formatLkr(s.discount_cents, false)}</td></tr>` : ''}
     ${s.charges_cents ? `<tr class="tot"><td colspan="4" class="n">Charges</td><td class="n">${formatLkr(s.charges_cents, false)}</td></tr>` : ''}
     <tr class="tot"><td colspan="4" class="n">Total</td><td class="n">${formatLkr(s.total_cents)}</td></tr>
     <tr class="tot"><td colspan="4" class="n">Paid</td><td class="n">${formatLkr(paid)}</td></tr>
     <tr class="tot"><td colspan="4" class="n">Balance due</td><td class="n">${formatLkr(s.total_cents - paid)}</td></tr>
     </tbody></table>`,
  );
}

export function statementHtml(orgName: string, party: any, ledger: { openingCents: number; rows: any[]; closingCents: number }, from: string, to: string) {
  const rows = ledger.rows
    .map(
      (r) => `<tr><td>${esc(r.entry_date)}</td><td>${esc(r.memo)}</td><td class="n">${r.debit_cents ? formatLkr(r.debit_cents, false) : ''}</td>
       <td class="n">${r.credit_cents ? formatLkr(r.credit_cents, false) : ''}</td><td class="n">${formatLkr(r.balance_cents, false)}</td></tr>`,
    )
    .join('');
  return shell(
    `Statement ${party.name}`,
    `<h1>${esc(orgName)}</h1><div class="muted">STATEMENT OF ACCOUNT · ${esc(from)} to ${esc(to)}</div>
     <p><b>${esc(party.name)}</b></p><p>Positive balance = amount owed to us; negative = amount we owe.</p>
     <table><thead><tr><th>Date</th><th>Details</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Balance</th></tr></thead>
     <tbody><tr><td></td><td>Opening balance</td><td></td><td></td><td class="n">${formatLkr(ledger.openingCents, false)}</td></tr>${rows}
     <tr class="tot"><td></td><td>Closing balance</td><td></td><td></td><td class="n">${formatLkr(ledger.closingCents)}</td></tr></tbody></table>`,
  );
}
