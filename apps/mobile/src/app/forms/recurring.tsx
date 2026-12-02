import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Screen, Segmented } from '../../components/ui';
import { FMoney, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useBusinessUnits, useCategories } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, zDate, zId, zMoney } from '../../lib/schemas';

const schema = z.object({
  categoryId: zId, description: z.string().trim().min(1, 'Required'), amount: zMoney, nextDueDate: zDate,
  farmPct: z.string().regex(/^\d{1,3}$/, '0–100').refine((s) => Number(s) <= 100, '0–100'),
});
type Freq = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export default function RecurringForm() {
  const cats = useCategories();
  const bus = useBusinessUnits();
  const [freq, setFreq] = useState<Freq>('monthly');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { nextDueDate: today(), farmPct: '0' } });
  const catId = useWatch({ control, name: 'categoryId' });
  const cat = cats.data?.find((c) => c.id === catId);
  const cmd = useCommand('recurring.create');
  const farm = bus.data?.find((b) => b.kind === 'farm');
  const home = bus.data?.find((b) => b.kind === 'household');
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Recurring expense' }} />
      <FSelect control={control} name="categoryId" label="Category" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name, sub: c.scope }))} />
      <FText control={control} name="description" label="Description (e.g. House rent)" />
      <FMoney control={control} name="amount" label="Usual amount" />
      <Segmented value={freq} onChange={setFreq} options={[{ value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'yearly', label: 'Yearly' }]} />
      <FText control={control} name="nextDueDate" label="Next due date" />
      {cat?.scope === 'shared' ? (
        <FText control={control} name="farmPct" label="Farm share % (rest household)" keyboardType="number-pad" />
      ) : null}
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) => {
          const farmPct = cat?.scope === 'farm' ? 100 : cat?.scope === 'household' ? 0 : Number(x.farmPct);
          const split = [
            { businessUnitId: farm?.id ?? '', shareBp: farmPct * 100 },
            { businessUnitId: home?.id ?? '', shareBp: (100 - farmPct) * 100 },
          ].filter((s) => s.shareBp > 0);
          return cmd.submit({ id: uuidv7(), categoryId: x.categoryId, description: x.description, amountCents: cents(x.amount), frequency: freq, nextDueDate: x.nextDueDate, split });
        })}
      />
    </Screen>
  );
}
