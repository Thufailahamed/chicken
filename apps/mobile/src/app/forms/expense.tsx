import { useState } from 'react';
import { View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Field, Muted, Screen, Segmented } from '../../components/ui';
import { FMoney, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useBusinessUnits, useCategories, useMoneyAccounts } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, optMoney, zDate, zId, zMoney } from '../../lib/schemas';

const schema = z.object({ categoryId: zId, date: zDate, amount: zMoney, description: z.string().optional(), moneyAccountId: zId, farmShare: optMoney, person: z.string().optional() });

/** Farm, household or shared expense. Shared expenses are split between the farm and home cost centres. */
export default function ExpenseForm() {
  const params = useLocalSearchParams<{ scope?: 'farm' | 'household' }>();
  const [scope, setScope] = useState<'farm' | 'household' | 'shared'>(params.scope ?? 'farm');
  const cats = useCategories();
  const accounts = useMoneyAccounts();
  const bus = useBusinessUnits();
  const farm = bus.data?.find((b) => b.kind === 'farm');
  const home = bus.data?.find((b) => b.kind === 'household');
  const { control, handleSubmit, setValue } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const cmd = useCommand('expense.create', { successMessage: (r) => r.refNo });
  const catCmd = useCommand('expense.category.create', { stay: true });
  const [addingCat, setAddingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  async function addCategory() {
    const name = newCatName.trim();
    if (!name) return;
    const id = uuidv7();
    const ok = await catCmd.submit({ id, name, scope });
    if (ok) {
      setValue('categoryId', id);
      setNewCatName('');
      setAddingCat(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: scope === 'household' ? 'Home expense' : scope === 'shared' ? 'Shared expense' : 'Farm expense' }} />
      <Segmented value={scope} onChange={setScope} options={[{ value: 'farm', label: 'Farm' }, { value: 'household', label: 'Home' }, { value: 'shared', label: 'Shared' }]} />
      <FSelect control={control} name="categoryId" label="Category" options={(cats.data ?? []).filter((c) => c.scope === scope).map((c) => ({ value: c.id, label: c.name }))} />
      {addingCat ? (
        <View style={{ gap: 8 }}>
          <Field label="New category name" value={newCatName} onChangeText={setNewCatName} placeholder="e.g. Education" />
          {catCmd.error ? <ErrorText>{catCmd.error}</ErrorText> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button small title="Add category" busy={catCmd.busy} onPress={() => void addCategory()} />
            <Button small kind="ghost" title="Cancel" onPress={() => setAddingCat(false)} />
          </View>
        </View>
      ) : (
        <Button small kind="ghost" icon="plus" title="New category" onPress={() => setAddingCat(true)} />
      )}
      <FText control={control} name="date" label="Date" />
      <FMoney control={control} name="amount" label="Amount (LKR)" />
      <FText control={control} name="description" label="Description" />
      <FSelect control={control} name="moneyAccountId" label="Paid from" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
      {scope === 'shared' ? (
        <>
          <FMoney control={control} name="farmShare" label="Farm's share (LKR) — rest goes to home" />
          <Muted>Only the farm share counts in farm profit.</Muted>
        </>
      ) : null}
      <FText control={control} name="person" label="Person responsible (optional)" />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) => {
          const total = cents(x.amount);
          const f = cents(x.farmShare);
          const allocations =
            scope === 'shared' && farm && home
              ? [{ businessUnitId: farm.id, amountCents: f }, { businessUnitId: home.id, amountCents: total - f }].filter((a) => a.amountCents > 0)
              : undefined;
          return cmd.submit({ id: uuidv7(), date: x.date, categoryId: x.categoryId, amountCents: total, description: x.description, moneyAccountId: x.moneyAccountId, personResponsible: x.person, allocations });
        })}
      />
    </Screen>
  );
}
