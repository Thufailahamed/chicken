import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Screen, Segmented } from '../../components/ui';
import { FNumber, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useBatches, useCages } from '../../lib/queries';
import { today } from '../../lib/config';
import { zDate, zId, zInt } from '../../lib/schemas';

const schema = z.object({ batchId: zId, fromCageId: z.string().optional(), toCageId: zId, quantity: zInt, date: zDate, reason: z.string().optional() });

/** House newly bought birds into a cage, or move birds between cages. */
export default function BirdsForm() {
  const [mode, setMode] = useState<'allocate' | 'transfer'>('allocate');
  const cages = useCages();
  const batches = useBatches();
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const v = useWatch({ control });
  const alloc = useCommand('batch.allocate');
  const xfer = useCommand('birds.transfer');
  const cmd = mode === 'allocate' ? alloc : xfer;
  const from = cages.data?.find((c) => c.id === v.fromCageId);
  return (
    <Screen>
      <Stack.Screen options={{ title: 'House / move birds' }} />
      <Segmented value={mode} onChange={setMode} options={[{ value: 'allocate', label: 'House new birds' }, { value: 'transfer', label: 'Cage → cage' }]} />
      {mode === 'transfer' ? (
        <FSelect control={control} name="fromCageId" label="From cage" options={(cages.data ?? []).filter((c) => c.occupancy > 0).map((c) => ({ value: c.id, label: c.name, sub: `${c.occupancy} birds` }))} />
      ) : null}
      <FSelect
        control={control}
        name="batchId"
        label="Batch"
        options={
          mode === 'allocate'
            ? (batches.data ?? []).filter((b) => b.unhoused > 0).map((b) => ({ value: b.id, label: b.batch_no, sub: `${b.unhoused} not housed` }))
            : (from?.batches ?? []).map((b) => ({ value: b.batchId, label: b.batchNo, sub: `${b.quantity} in cage` }))
        }
      />
      <FSelect control={control} name="toCageId" label="To cage" options={(cages.data ?? []).filter((c) => c.status !== 'inactive' && c.id !== v.fromCageId).map((c) => ({ value: c.id, label: `${c.name}${c.status === 'maintenance' ? ' (maintenance)' : ''}`, sub: `${c.capacity - c.occupancy} free` }))} />
      <FNumber control={control} name="quantity" label="Number of birds" />
      <FText control={control} name="date" label="Date" />
      {mode === 'transfer' ? <FText control={control} name="reason" label="Reason" /> : null}
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          mode === 'allocate'
            ? alloc.submit({ id: uuidv7(), batchId: x.batchId, cageId: x.toCageId, quantity: Number(x.quantity), date: x.date })
            : xfer.submit({ id: uuidv7(), batchId: x.batchId, fromCageId: x.fromCageId ?? '', toCageId: x.toCageId, quantity: Number(x.quantity), date: x.date, reason: x.reason }),
        )}
      />
    </Screen>
  );
}
