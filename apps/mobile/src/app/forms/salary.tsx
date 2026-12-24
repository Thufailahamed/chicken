import { Stack, router } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, Card, ErrorText, Muted, Screen } from '../../components/ui';
import { FMoney, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useApi, useMoneyAccounts } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, optMoney, zDate, zId } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({ workerId: zId, periodStart: zDate, periodEnd: zDate, gross: optMoney, pay: optMoney, moneyAccountId: z.string().optional() });

/** Accrue salary for a period (split farm/home by the worker's cost-centre shares), and/or pay owed salary / advance. */
export default function SalaryForm() {
  const workers = useApi<any[]>('/v1/workers');
  const accounts = useMoneyAccounts();
  const t = today();
  const { control, handleSubmit, setError, clearErrors } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { periodStart: `${t.slice(0, 7)}-01`, periodEnd: t } });
  const accrue = useCommand('salary.accrue', { stay: true });
  const pay = useCommand('settlement.create');
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Salary' }} />
      <FSelect control={control} name="workerId" label="Worker" options={(workers.data ?? []).map((w) => ({ value: w.id, label: w.name, sub: `owed ${lkr(w.salary_payable_cents)}` }))} />
      <FText control={control} name="periodStart" label="Period start" />
      <FText control={control} name="periodEnd" label="Period end" />
      <FMoney control={control} name="gross" label="Salary for the period (optional if paying owed)" />
      <Card title="Pay now (optional)">
        <FMoney control={control} name="pay" label="Amount paid" />
        <FSelect control={control} name="moneyAccountId" label="Paid from" options={(accounts.data ?? []).filter((a) => a.kind === 'cash' || a.kind === 'bank').map((a) => ({ value: a.id, label: a.name }))} />
        <Muted>Paying more than is owed is recorded as an advance.</Muted>
      </Card>
      {accrue.error || pay.error ? <ErrorText>{accrue.error ?? pay.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={accrue.busy || pay.busy}
        onPress={handleSubmit(async (x) => {
          const grossCents = cents(x.gross);
          const amt = cents(x.pay);
          if (grossCents <= 0 && amt <= 0) {
            setError('gross', { type: 'manual', message: 'Enter salary or payment amount' });
            return;
          }
          clearErrors('gross');
          const acc = accounts.data?.find((a) => a.id === x.moneyAccountId);
          if (amt > 0 && !acc) {
            setError('moneyAccountId', { type: 'manual', message: 'Select an account' });
            return;
          }
          clearErrors('moneyAccountId');
          const salaryId = uuidv7();
          let ok = true;
          if (grossCents > 0) {
            ok = await accrue.submit({ id: salaryId, workerId: x.workerId, periodStart: x.periodStart, periodEnd: x.periodEnd, grossCents });
          }
          if (ok && amt > 0 && acc) {
            await pay.submit({
              id: uuidv7(), direction: 'out', workerId: x.workerId, date: x.periodEnd, method: acc.kind, amountCents: amt, moneyAccountId: acc.id,
              allocations: grossCents > 0 ? [{ documentType: 'salary', documentId: salaryId, amountCents: Math.min(amt, grossCents) }] : [],
            });
          } else if (ok) router.back();
        })}
      />
    </Screen>
  );
}
