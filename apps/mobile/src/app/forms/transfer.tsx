import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Muted, Screen } from '../../components/ui';
import { FMoney, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useMoneyAccounts } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, zDate, zId, zMoney } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({ from: zId, to: zId, amount: zMoney, date: zDate, notes: z.string().optional() });

export default function MoneyTransfer() {
  const accounts = useMoneyAccounts();
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const cmd = useCommand('money.transfer', { successMessage: (r) => r.refNo });
  const opts = (accounts.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: lkr(a.balance_cents) }));
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Deposit / withdraw / transfer' }} />
      <FSelect control={control} name="from" label="From" options={opts} />
      <FSelect control={control} name="to" label="To" options={opts} />
      <FMoney control={control} name="amount" label="Amount" />
      <FText control={control} name="date" label="Date" />
      <FText control={control} name="notes" label="Notes" />
      <Muted>Moving money between your own accounts is not income or expense.</Muted>
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button title="Save" busy={cmd.busy} onPress={handleSubmit((x) => cmd.submit({ id: uuidv7(), date: x.date, fromAccountId: x.from, toAccountId: x.to, amountCents: cents(x.amount), notes: x.notes }))} />
    </Screen>
  );
}
