import { Stack } from 'expo-router';
import { View } from 'react-native';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7, yieldBp } from '@farm/shared';
import { Button, Card, ErrorText, Muted, Screen } from '../../components/ui';
import { FMoney, FNumber, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useCages, useItems, useMoneyAccounts } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, grams, optMoney, zDate, zId, zInt, zKg } from '../../lib/schemas';
import { kg, pct } from '../../lib/format';

const source = z.object({ cageId: zId, batchId: zId, quantity: zInt, liveKg: zKg });
const schema = z.object({ date: zDate, outputItemId: zId, dressedKg: zKg, cost: optMoney, moneyAccountId: z.string().optional(), notes: z.string().optional(), sources: z.array(source).min(1) });

export default function ProcessingForm() {
  const cages = useCages();
  const items = useItems();
  const accounts = useMoneyAccounts();
  const dressed = items.data?.find((i) => i.item_class === 'dressed_chicken');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { date: today(), outputItemId: dressed?.id, sources: [{ cageId: '', batchId: '', quantity: '', liveKg: '' }] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'sources' });
  const v = useWatch({ control });
  let liveG = 0, birds = 0, dressedG = 0;
  try {
    liveG = (v.sources ?? []).reduce((s, x) => s + grams(x?.liveKg), 0);
    birds = (v.sources ?? []).reduce((s, x) => s + Number(x?.quantity || 0), 0);
    dressedG = grams(v.dressedKg);
  } catch { /* typing */ }
  const cmd = useCommand('processing.record', { successMessage: (r) => `${r.refNo} · yield ${pct(r.yieldBp)} · ${kg(r.totalDressedWeightG)} dressed` });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Processing session' }} />
      <FText control={control} name="date" label="Date" />
      <FSelect control={control} name="outputItemId" label="Output item" options={(items.data ?? []).filter((i) => i.item_class === 'dressed_chicken').map((i) => ({ value: i.id, label: i.name }))} />
      {fields.map((f, i) => {
        const cage = cages.data?.find((c) => c.id === v.sources?.[i]?.cageId);
        return (
          <Card key={f.id} title={`Source ${i + 1}`}>
            <FSelect control={control} name={`sources.${i}.cageId`} label="Cage" options={(cages.data ?? []).filter((c) => c.occupancy > 0).map((c) => ({ value: c.id, label: c.name, sub: `${c.occupancy} birds` }))} />
            <FSelect control={control} name={`sources.${i}.batchId`} label="Batch" options={(cage?.batches ?? []).map((b) => ({ value: b.batchId, label: b.batchNo, sub: `${b.quantity} in cage` }))} />
            <FNumber control={control} name={`sources.${i}.quantity`} label="Birds" />
            <FText control={control} name={`sources.${i}.liveKg`} label="Live weight (kg, before)" keyboardType="decimal-pad" />
            {fields.length > 1 ? <Button kind="secondary" title="Remove source" onPress={() => remove(i)} /> : null}
          </Card>
        );
      })}
      <Button kind="secondary" title="Add another cage / batch" onPress={() => append({ cageId: '', batchId: '', quantity: '', liveKg: '' })} />
      <FText control={control} name="dressedKg" label="Total dressed weight (kg, after skin removal)" keyboardType="decimal-pad" />
      <Card title="Summary">
        <Muted>{`${birds} birds · live ${kg(liveG)} · dressed ${kg(dressedG)}${liveG && dressedG ? ` · yield ${pct(yieldBp(dressedG, liveG))} · avg live ${kg(Math.round(liveG / Math.max(birds, 1)))}` : ''}`}</Muted>
      </Card>
      <FMoney control={control} name="cost" label="Processing expenses (optional)" />
      <FSelect control={control} name="moneyAccountId" label="Paid from" options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name }))} />
      <View />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          cmd.submit({
            id: uuidv7(), date: x.date, outputItemId: x.outputItemId, totalDressedWeightG: grams(x.dressedKg), processingCostCents: cents(x.cost),
            moneyAccountId: x.moneyAccountId || null, notes: x.notes,
            sources: x.sources.map((s) => ({ cageId: s.cageId, batchId: s.batchId, quantity: Number(s.quantity), liveWeightG: grams(s.liveKg) })),
          }),
        )}
      />
    </Screen>
  );
}
