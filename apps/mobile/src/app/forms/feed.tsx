import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Muted, Screen, Segmented } from '../../components/ui';
import { FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useCages, useItems } from '../../lib/queries';
import { today } from '../../lib/config';
import { milli, zDate, zId, zQty } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({ cageId: z.string().optional(), itemId: zId, date: zDate, quantity: zQty, batchId: z.string().optional(), notes: z.string().optional() });

export default function FeedForm() {
  const cages = useCages();
  const items = useItems();
  const [method, setMethod] = useState<'proportional' | 'single_batch' | 'none'>('proportional');
  const { control, handleSubmit, watch } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const cage = cages.data?.find((c) => c.id === watch('cageId'));
  const cmd = useCommand('feed.record', { successMessage: (r) => `${r.refNo} · cost ${lkr(r.costCents)}` });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Feed consumption' }} />
      <FSelect control={control} name="itemId" label="Feed" options={(items.data ?? []).filter((i) => i.item_class === 'feed').map((i) => ({ value: i.id, label: i.name, sub: `${i.quantity_milli / 1000} ${i.unit} left` }))} />
      <FSelect control={control} name="cageId" label="Cage (leave empty for farm level)" options={(cages.data ?? []).map((c) => ({ value: c.id, label: c.name, sub: `${c.occupancy} birds` }))} />
      <FText control={control} name="date" label="Date" />
      <FText control={control} name="quantity" label="Quantity (kg)" keyboardType="decimal-pad" />
      <Segmented value={method} onChange={setMethod} options={[{ value: 'proportional', label: 'Split by birds' }, { value: 'single_batch', label: 'One batch' }, { value: 'none', label: 'Farm level' }]} />
      {method === 'single_batch' ? <FSelect control={control} name="batchId" label="Batch" options={(cage?.batches ?? []).map((b) => ({ value: b.batchId, label: b.batchNo }))} /> : null}
      <Muted>Feed is deducted from stock at average cost and expensed to the farm.</Muted>
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          cmd.submit({
            id: uuidv7(), date: x.date, cageId: x.cageId || null, itemId: x.itemId, quantityMilli: milli(x.quantity), notes: x.notes,
            allocation: { method: x.cageId ? method : method === 'single_batch' ? 'single_batch' : 'none', batchId: x.batchId },
          }),
        )}
      />
    </Screen>
  );
}
