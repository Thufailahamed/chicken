import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Muted, Screen, Segmented } from '../../components/ui';
import { FMoney, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useMoneyAccounts } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, zDate, zId, zMoney } from '../../lib/schemas';

const schema = z.object({ moneyAccountId: zId, amount: zMoney, date: zDate, notes: z.string().optional() });

export default function Capital() {
  const [kind, setKind] = useState<'contribution' | 'drawing'>('contribution');
  const accounts = useMoneyAccounts();
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const cmd = useCommand('owner.capital', { successMessage: (r) => r.refNo });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Owner money' }} />
      <Segmented value={kind} onChange={setKind} options={[{ value: 'contribution', label: 'Owner puts in' }, { value: 'drawing', label: 'Owner takes out' }]} />
      <FSelect control={control} name="moneyAccountId" label="Account" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
      <FMoney control={control} name="amount" label="Amount" />
      <FText control={control} name="date" label="Date" />
      <FText control={control} name="notes" label="Notes" />
      <Muted>Owner money is capital, not income or expense.</Muted>
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button title="Save" busy={cmd.busy} onPress={handleSubmit((x) => cmd.submit({ id: uuidv7(), kind, moneyAccountId: x.moneyAccountId, amountCents: cents(x.amount), date: x.date, notes: x.notes }))} />
    </Screen>
  );
}
