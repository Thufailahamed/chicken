import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { CommissionPicker, type CommissionInputPayload } from '../../components/CommissionPicker';
import { InlinePaymentsEditor, type InlinePaymentLine } from '../../components/InlinePaymentsEditor';
import { Button, ErrorText, Screen, Segmented } from '../../components/ui';
import { FMoney, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useItems, useMoneyAccounts, useParties } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, milli, optMoney, zDate, zId, zMoney, zQty } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({ partyId: zId, itemId: zId, date: zDate, dueDate: z.string().optional(), quantity: zQty, unitPrice: zMoney, paid: optMoney, moneyAccountId: z.string().optional() });

/** Feed, eggs, groceries, supplies bought from a vendor into farm stock. */
export default function StockPurchase() {
  const vendors = useParties('vendor');
  const items = useItems();
  const accounts = useMoneyAccounts();
  const [pay, setPay] = useState<'credit' | 'cash' | 'split'>('credit');
  const [splitLines, setSplitLines] = useState<InlinePaymentLine[]>([]);
  const [commission, setCommission] = useState<CommissionInputPayload | undefined>(undefined);
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const v = useWatch({ control });
  const qtyMilli = (() => { try { return v.quantity ? milli(v.quantity) : 0; } catch { return 0; } })();
  const grossCents = (() => { try { return qtyMilli && v.unitPrice ? Math.round((qtyMilli * cents(v.unitPrice)) / 1000) : 0; } catch { return 0; } })();
  const cmd = useCommand('purchase.create', { successMessage: (r) => `${r.refNo} · total ${lkr(r.totalCents)}` });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Inventory purchase' }} />
      <FSelect control={control} name="partyId" label="Vendor" options={(vendors.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
      <FSelect control={control} name="itemId" label="Item" options={(items.data ?? []).map((i) => ({ value: i.id, label: i.name, sub: `${i.item_class} · ${i.unit}` }))} />
      <FText control={control} name="date" label="Date" />
      <FText control={control} name="quantity" label="Quantity (item unit, e.g. kg)" keyboardType="decimal-pad" />
      <FMoney control={control} name="unitPrice" label="Price per unit (LKR)" />
      <Segmented value={pay} onChange={setPay} options={[{ value: 'credit', label: 'On credit' }, { value: 'cash', label: 'Paid now' }, { value: 'split', label: 'Split / cheque / goods' }]} />
      <FText control={control} name="dueDate" label="Due date (optional, YYYY-MM-DD)" placeholder="YYYY-MM-DD" />
      {pay === 'cash' ? (
        <>
          <FMoney control={control} name="paid" label="Amount paid now" />
          <FSelect control={control} name="moneyAccountId" label="Paid from" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
        </>
      ) : null}
      {pay === 'split' ? <InlinePaymentsEditor direction="out" lines={splitLines} onChange={setSplitLines} /> : null}
      <CommissionPicker grossCents={grossCents} qtyMilli={qtyMilli} isSale={false} onChange={setCommission} />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save purchase"
        busy={cmd.busy}
        onPress={handleSubmit((x) => {
          const acc = accounts.data?.find((a) => a.id === x.moneyAccountId);
          const paid = pay === 'cash' ? cents(x.paid) : 0;
          const payments =
            pay === 'split'
              ? splitLines.map(({ label: _l, ...rest }) => rest)
              : paid > 0 && acc
                ? [{ id: uuidv7(), method: acc.kind, amountCents: paid, moneyAccountId: acc.id }]
                : [];
          return cmd.submit({
            id: uuidv7(), partyId: x.partyId, date: x.date, dueDate: x.dueDate?.trim() || undefined,
            lines: [{ type: 'inventory', itemId: x.itemId, quantityMilli: milli(x.quantity), unitPriceCents: cents(x.unitPrice) }],
            payments,
            commission,
          });
        })}
      />
    </Screen>
  );
}
