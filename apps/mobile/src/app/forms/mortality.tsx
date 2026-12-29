import { useState } from 'react';
import { Stack } from 'expo-router';
import { TextInput, View } from 'react-native';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, Card, ErrorText, F, Muted, Row, Screen, Segmented } from '../../components/ui';
import { useColors } from '../../components/theme';
import { FNumber, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useApi, useCages } from '../../lib/queries';
import { today } from '../../lib/config';
import { zDate, zId, zInt } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({ cageId: zId, date: zDate, quantity: zInt, batchId: z.string().optional(), cause: z.string().optional(), notes: z.string().optional() });
type Method = 'fifo' | 'weighted_average' | 'manual';

export default function MortalityForm() {
  const c = useColors();
  const cages = useCages();
  const [known, setKnown] = useState<'known' | 'unknown'>('known');
  const [method, setMethod] = useState<Method>('fifo');
  const [manual, setManual] = useState<Record<string, string>>({});
  const { control, handleSubmit, setError, clearErrors } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const v = useWatch({ control });
  const cage = cages.data?.find((c) => c.id === v.cageId);
  const sug = useApi<{ ok: boolean; available: number; allocations: { batchId: string; batchNo: string; inCage: number; quantity: number }[] }>(
    known === 'unknown' && v.cageId && Number(v.quantity) > 0 ? `/v1/cages/${v.cageId}/mortality-suggestion?quantity=${v.quantity}&method=${method}` : null,
  );
  const allocations = (sug.data?.allocations ?? []).map((a) => ({ ...a, quantity: manual[a.batchId] !== undefined ? Number(manual[a.batchId] || 0) : a.quantity }));
  const cmd = useCommand('mortality.record', { successMessage: (r) => `${r.refNo} · loss ${lkr(r.lossCents)} (${r.costingMethod})` });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Mortality' }} />
      <FSelect control={control} name="cageId" label="Cage" options={(cages.data ?? []).filter((c) => c.occupancy > 0).map((c) => ({ value: c.id, label: c.name, sub: `${c.occupancy} birds` }))} />
      <FText control={control} name="date" label="Date" />
      <FNumber control={control} name="quantity" label="Birds died" />
      <Segmented value={known} onChange={setKnown} options={[{ value: 'known', label: 'I know the batch' }, { value: 'unknown', label: 'Batch unknown' }]} />
      {known === 'known' ? (
        <FSelect control={control} name="batchId" label="Batch" options={(cage?.batches ?? []).map((b) => ({ value: b.batchId, label: b.batchNo, sub: `${b.quantity} in cage` }))} />
      ) : (
        <Card title="Suggested allocation — confirm or edit">
          <Segmented value={method} onChange={(m) => (setMethod(m), setManual({}))} options={[{ value: 'fifo', label: 'Oldest first' }, { value: 'weighted_average', label: 'Proportional' }, { value: 'manual', label: 'Manual' }]} />
          {sug.data && !sug.data.ok ? <ErrorText>{`Only ${sug.data.available} birds in this cage`}</ErrorText> : null}
          {allocations.map((a) => (
            <View key={a.batchId} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}><Row left={a.batchNo} sub={`${a.inCage} in cage`} /></View>
              <TextInput keyboardType="number-pad" value={String(a.quantity)} onChangeText={(t) => setManual({ ...manual, [a.batchId]: t })} style={{ width: 76, borderRadius: 14, padding: 12, textAlign: 'center', fontFamily: F.medium, fontSize: 16, color: c.text, backgroundColor: c.field }} />
            </View>
          ))}
          <Muted>{`Costing method recorded: ${Object.keys(manual).length ? 'manual' : method}`}</Muted>
        </Card>
      )}
      <FText control={control} name="cause" label="Cause (optional)" />
      <FText control={control} name="notes" label="Notes" />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) => {
          if (known === 'known' && !x.batchId) {
            setError('batchId', { type: 'manual', message: 'Select a batch' });
            return;
          }
          clearErrors('batchId');
          return cmd.submit({
            id: uuidv7(), date: x.date, cageId: x.cageId, quantity: Number(x.quantity), cause: x.cause, notes: x.notes,
            ...(known === 'known'
              ? { batchId: x.batchId }
              : { allocations: allocations.filter((a) => a.quantity > 0).map((a) => ({ batchId: a.batchId, quantity: a.quantity })), costingMethod: Object.keys(manual).length ? 'manual' : method }),
          });
        })}
      />
    </Screen>
  );
}
