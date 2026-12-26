import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { CommissionPicker, type CommissionInputPayload } from '../../components/CommissionPicker';
import { InlinePaymentsEditor, type InlinePaymentLine } from '../../components/InlinePaymentsEditor';
import { Button, ErrorText, Muted, Screen, Segmented } from '../../components/ui';
import { FMoney, FNumber, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useMoneyAccounts, useParties } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, optMoney, zDate, zId, zInt, zMoney } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({
  partyId: zId, date: zDate, dueDate: z.string().optional(), quantity: zInt, unitPrice: zMoney, charges: optMoney, breed: z.string().optional(),
  ageDays: z.string().optional(), growthDays: z.string().optional(), paid: optMoney, moneyAccountId: z.string().optional(),
});

export default function ChickPurchase() {
  const vendors = useParties('vendor');
  const accounts = useMoneyAccounts();
  const [pay, setPay] = useState<'credit' | 'cash' | 'split'>('credit');
  const [splitLines, setSplitLines] = useState<InlinePaymentLine[]>([]);
  const [commission, setCommission] = useState<CommissionInputPayload | undefined>(undefined);
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const v = useWatch({ control });
  const total = (() => { try { return Number(v.quantity || 0) * cents(v.unitPrice) + cents(v.charges); } catch { return 0; } })();
  const cmd = useCommand('purchase.create', { successMessage: (r) => `${r.refNo} · batch created · owed ${lkr(r.outstandingCents)}` });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Chick purchase' }} />
      <FSelect control={control} name="partyId" label="Vendor" options={(vendors.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
      <FText control={control} name="date" label="Date" />
      <FNumber control={control} name="quantity" label="Number of chicks" />
      <FMoney control={control} name="unitPrice" label="Price per chick (LKR)" />
      <FMoney control={control} name="charges" label="Transport / other charges (optional)" />
      <FText control={control} name="breed" label="Breed (optional)" />
      <FNumber control={control} name="ageDays" label="Age at purchase, days (optional)" />
      <FNumber control={control} name="growthDays" label="Expected growth period, days (default from settings)" />
      <Muted>{`Total ${lkr(total)} — a new batch is created. House the birds afterwards from Farm › House / move birds.`}</Muted>
      <Segmented value={pay} onChange={setPay} options={[{ value: 'credit', label: 'On credit' }, { value: 'cash', label: 'Paid now (part/full)' }, { value: 'split', label: 'Split / cheque / goods' }]} />
      <FText control={control} name="dueDate" label="Due date (optional, YYYY-MM-DD)" placeholder="YYYY-MM-DD" />
      {pay === 'cash' ? (
        <>
          <FMoney control={control} name="paid" label="Amount paid now" />
          <FSelect control={control} name="moneyAccountId" label="Paid from" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: a.kind }))} />
        </>
      ) : null}
      {pay === 'split' ? <InlinePaymentsEditor direction="out" lines={splitLines} onChange={setSplitLines} /> : null}
      <CommissionPicker grossCents={total} qtyMilli={Number(v.quantity || 0) * 1000} isSale={false} onChange={setCommission} />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save purchase"
        busy={cmd.busy}
        onPress={handleSubmit((x) => {
          const paid = pay === 'cash' ? cents(x.paid) : 0;
          const acc = accounts.data?.find((a) => a.id === x.moneyAccountId);
          const payments =
            pay === 'split'
              ? splitLines.map(({ label: _l, ...rest }) => rest)
              : paid > 0 && acc
                ? [{ id: uuidv7(), method: acc.kind, amountCents: paid, moneyAccountId: acc.id }]
                : [];
          return cmd.submit({
            id: uuidv7(), partyId: x.partyId, date: x.date, dueDate: x.dueDate?.trim() || undefined, chargesCents: cents(x.charges),
            lines: [{ type: 'chicks', quantity: Number(x.quantity), unitPriceCents: cents(x.unitPrice), batch: { id: uuidv7(), breed: x.breed || null, ageDays: x.ageDays ? Number(x.ageDays) : undefined, expectedGrowthDays: x.growthDays ? Number(x.growthDays) : undefined } }],
            payments,
            commission,
          });
        })}
      />
    </Screen>
  );
}
