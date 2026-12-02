import { useMemo, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, Card, ErrorText, Muted, Row, Screen, Segmented } from '../../components/ui';
import { FMoney, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useApi, useCategories, useItems, useMoneyAccounts, useParties, type OpenDoc } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, milli, zDate, zId, zMoney } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({
  partyId: zId, date: zDate, amount: zMoney, moneyAccountId: z.string().optional(), chequeNo: z.string().optional(),
  bankName: z.string().optional(), chequeDate: z.string().optional(), itemId: z.string().optional(), quantity: z.string().optional(),
  categoryId: z.string().optional(), notes: z.string().optional(),
});

type Method = 'cash' | 'bank' | 'cheque' | 'barter';

/**
 * Collection from a buyer (in) or payment to a vendor (out). The amount is allocated oldest-invoice
 * first; anything left over is kept as an advance. Barter = goods instead of money (never counted as cash).
 */
export default function SettlementForm() {
  const params = useLocalSearchParams<{ direction?: 'in' | 'out'; partyId?: string }>();
  const direction = params.direction === 'out' ? 'out' : 'in';
  const parties = useParties(direction === 'in' ? 'buyer' : 'vendor');
  const accounts = useMoneyAccounts();
  const items = useItems();
  const cats = useCategories();
  const [method, setMethod] = useState<Method>('cash');
  const [dest, setDest] = useState<'household_expense' | 'household_inventory' | 'farm_inventory'>('household_expense');
  const [confirmDup, setConfirmDup] = useState(false);
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today(), partyId: params.partyId, chequeDate: today() } });
  const v = useWatch({ control });
  const docs = useApi<OpenDoc[]>(v.partyId ? `/v1/open-documents?type=${direction === 'in' ? 'sale' : 'purchase'}&partyId=${v.partyId}` : null);
  const alloc = useMemo(() => {
    let left = 0;
    try { left = v.amount ? cents(v.amount) : 0; } catch { /* typing */ }
    return (docs.data ?? []).map((d) => {
      const a = Math.min(left, d.outstanding_cents);
      left -= a;
      return { doc: d, amount: a };
    }).filter((x) => x.amount > 0);
  }, [docs.data, v.amount]);
  const cmd = useCommand('settlement.create', { successMessage: (r) => `${r.refNo}${r.unallocatedCents ? ` · advance ${lkr(r.unallocatedCents)}` : ''}` });
  const dup = cmd.error?.startsWith('POSSIBLE_DUPLICATE_PAYMENT');

  return (
    <Screen>
      <Stack.Screen options={{ title: direction === 'in' ? 'Collection from buyer' : 'Payment to vendor' }} />
      <FSelect control={control} name="partyId" label={direction === 'in' ? 'Buyer' : 'Vendor'} options={(parties.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: direction === 'in' ? `owes ${lkr(p.receivable_cents)}` : `we owe ${lkr(p.payable_cents)}` }))} />
      <FText control={control} name="date" label="Date" />
      <Segmented value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }, { value: 'cheque', label: 'Cheque' }, { value: 'barter', label: 'Goods' }]} />
      <FMoney control={control} name="amount" label={method === 'barter' ? 'Agreed value of goods (LKR)' : 'Amount (LKR)'} />
      {method === 'cash' || method === 'bank' ? (
        <FSelect control={control} name="moneyAccountId" label="Account" options={(accounts.data ?? []).filter((a) => a.kind === method).map((a) => ({ value: a.id, label: a.name }))} />
      ) : null}
      {method === 'cheque' ? (
        <>
          <FText control={control} name="chequeNo" label="Cheque number" />
          <FText control={control} name="bankName" label="Bank" />
          <FText control={control} name="chequeDate" label="Cheque date" />
          {direction === 'out' ? <FSelect control={control} name="moneyAccountId" label="Drawn on" options={(accounts.data ?? []).filter((a) => a.kind === 'bank').map((a) => ({ value: a.id, label: a.name }))} /> : null}
          <Muted>Not counted as cash until you mark the cheque cleared.</Muted>
        </>
      ) : null}
      {method === 'barter' ? (
        <>
          <FSelect control={control} name="itemId" label={direction === 'in' ? 'Goods received' : 'Goods given (from farm stock)'} options={(items.data ?? []).map((i) => ({ value: i.id, label: i.name, sub: i.unit }))} />
          <FText control={control} name="quantity" label="Quantity" keyboardType="decimal-pad" />
          {direction === 'in' ? (
            <>
              <Segmented value={dest} onChange={setDest} options={[{ value: 'household_expense', label: 'Home use' }, { value: 'household_inventory', label: 'Home stock' }, { value: 'farm_inventory', label: 'Farm stock' }]} />
              {dest === 'household_expense' ? <FSelect control={control} name="categoryId" label="Household category" options={(cats.data ?? []).filter((c) => c.scope === 'household').map((c) => ({ value: c.id, label: c.name }))} /> : null}
            </>
          ) : null}
        </>
      ) : null}
      <Card title="Allocation (oldest first)">
        {alloc.length === 0 ? <Muted>No open invoices — amount is kept as an advance.</Muted> : alloc.map((a) => <Row key={a.doc.id} left={a.doc.ref_no} sub={`${a.doc.doc_date} · outstanding ${lkr(a.doc.outstanding_cents)}`} right={lkr(a.amount)} />)}
      </Card>
      <FText control={control} name="notes" label="Notes" />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      {dup ? <Button kind="danger" title="It is not a duplicate — save anyway" onPress={() => setConfirmDup(true)} /> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          cmd.submit({
            id: uuidv7(), direction, partyId: x.partyId, date: x.date, method, amountCents: cents(x.amount),
            moneyAccountId: method === 'cash' || method === 'bank' ? x.moneyAccountId : null,
            cheque: method === 'cheque' ? { chequeNo: x.chequeNo ?? '', bankName: x.bankName ?? '', chequeDate: x.chequeDate ?? x.date, moneyAccountId: x.moneyAccountId || null } : undefined,
            barter: method === 'barter' ? { itemId: x.itemId ?? '', quantityMilli: milli(x.quantity || '0'), valuation: 'agreed', destination: direction === 'in' ? dest : undefined, expenseCategoryId: x.categoryId || undefined } : undefined,
            allocations: alloc.map((a) => ({ documentType: direction === 'in' ? 'sale' : 'purchase', documentId: a.doc.id, amountCents: a.amount })),
            confirmDuplicate: confirmDup,
            notes: x.notes,
          }),
        )}
      />
    </Screen>
  );
}
