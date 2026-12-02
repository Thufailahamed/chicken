import { Stack, useLocalSearchParams } from 'expo-router';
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

const schema = z.object({ moneyAccountId: zId, date: zDate, amount: optMoney });

export default function RecurringPost() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const list = useApi<any[]>('/v1/recurring');
  const r = list.data?.find((x) => x.id === id);
  const accounts = useMoneyAccounts();
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const cmd = useCommand('recurring.post', { successMessage: (res) => `${res.refNo} · next due ${res.nextDueDate}` });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Record payment' }} />
      <Card title={r?.description}>
        <Muted>{r ? `${r.category_name} · usual ${lkr(r.amount_cents)} · due ${r.next_due_date}` : ''}</Muted>
      </Card>
      <FMoney control={control} name="amount" label="Amount paid (leave empty for usual amount)" />
      <FSelect control={control} name="moneyAccountId" label="Paid from" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
      <FText control={control} name="date" label="Date paid" />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) => cmd.submit({ recurringId: id, expenseId: uuidv7(), date: x.date, moneyAccountId: x.moneyAccountId, amountCents: x.amount ? cents(x.amount) : undefined }))}
      />
    </Screen>
  );
}
