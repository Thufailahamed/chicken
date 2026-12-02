import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Muted, Screen, Segmented, Select } from '../../components/ui';
import { FMoney, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useBusinessUnits } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, optMoney, zDate } from '../../lib/schemas';

const schema = z.object({ name: z.string().trim().min(1, 'Required'), bankName: z.string().optional(), last4: z.string().max(4).optional(), opening: optMoney, openingDate: zDate });

export default function MoneyAccountForm() {
  const [kind, setKind] = useState<'bank' | 'cash'>('bank');
  const bus = useBusinessUnits();
  const [bu, setBu] = useState<string | undefined>();
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { openingDate: today() } });
  const cmd = useCommand('money.account.create');
  const farmId = bus.data?.find((b) => b.kind === 'farm')?.id;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'New account' }} />
      <Segmented value={kind} onChange={setKind} options={[{ value: 'bank', label: 'Bank account' }, { value: 'cash', label: 'Cash box' }]} />
      <FText control={control} name="name" label="Name (e.g. BOC current)" />
      {kind === 'bank' ? (
        <>
          <FText control={control} name="bankName" label="Bank" />
          <FText control={control} name="last4" label="Last 4 digits (optional)" keyboardType="number-pad" maxLength={4} />
        </>
      ) : null}
      <Select label="Belongs to" value={bu ?? farmId} onChange={setBu} options={(bus.data ?? []).map((b) => ({ value: b.id, label: b.name }))} />
      <FMoney control={control} name="opening" label="Opening balance (optional)" />
      <FText control={control} name="openingDate" label="Opening balance date" />
      <Muted>Only the last 4 digits are stored — never the full account number.</Muted>
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          cmd.submit({ id: uuidv7(), kind, name: x.name, bankName: x.bankName, accountLast4: x.last4, businessUnitId: bu ?? farmId, openingBalanceCents: cents(x.opening), openingDate: x.openingDate }),
        )}
      />
    </Screen>
  );
}
