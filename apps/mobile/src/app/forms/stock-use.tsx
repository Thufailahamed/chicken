import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Muted, Screen, Segmented } from '../../components/ui';
import { FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useBusinessUnits, useItems } from '../../lib/queries';
import { today } from '../../lib/config';
import { milli, zDate, zId, zQty } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({ itemId: zId, date: zDate, quantity: zQty, fromBu: z.string().optional(), toBu: z.string().optional(), notes: z.string().optional() });

/** Farm use, home use, or internal transfer to another business unit (e.g. shop) at cost. */
export default function StockUse() {
  const items = useItems();
  const bus = useBusinessUnits();
  const [kind, setKind] = useState<'farm_consumption' | 'home_consumption' | 'transfer'>('home_consumption');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const consume = useCommand('stock.consume', { successMessage: (r) => `${r.refNo} · cost ${lkr(r.costCents)}` });
  const transfer = useCommand('stock.transfer', { successMessage: (r) => `${r.refNo} · at cost ${lkr(r.costCents)}` });
  const cmd = kind === 'transfer' ? transfer : consume;
  const farm = bus.data?.find((b) => b.kind === 'farm');
  const home = bus.data?.find((b) => b.kind === 'household');
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Use stock' }} />
      <Segmented value={kind} onChange={setKind} options={[{ value: 'home_consumption', label: 'Home use' }, { value: 'farm_consumption', label: 'Farm use' }, { value: 'transfer', label: 'Transfer' }]} />
      <FSelect control={control} name="itemId" label="Item" options={(items.data ?? []).filter((i) => i.quantity_milli > 0).map((i) => ({ value: i.id, label: i.name, sub: `${i.quantity_milli / 1000} ${i.unit}` }))} />
      <FSelect control={control} name="fromBu" label="From location" options={(bus.data ?? []).map((b) => ({ value: b.id, label: b.name, sub: b.kind }))} />
      <FText control={control} name="quantity" label="Quantity" keyboardType="decimal-pad" />
      <FText control={control} name="date" label="Date" />
      {kind === 'transfer' ? (
        <>
          <FSelect control={control} name="toBu" label="To" options={(bus.data ?? []).filter((b) => b.kind !== 'farm').map((b) => ({ value: b.id, label: b.name }))} />
          <Muted>Internal transfers are at cost — not a sale.</Muted>
        </>
      ) : null}
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) => {
          const defaultFrom = kind === 'home_consumption' ? (home?.id ?? farm?.id) : farm?.id;
          const fromBusinessUnitId = x.fromBu || defaultFrom || undefined;
          return kind === 'transfer'
            ? transfer.submit({ id: uuidv7(), date: x.date, itemId: x.itemId, quantityMilli: milli(x.quantity), fromBusinessUnitId: fromBusinessUnitId ?? '', toBusinessUnitId: x.toBu ?? '', notes: x.notes })
            : consume.submit({ id: uuidv7(), date: x.date, itemId: x.itemId, quantityMilli: milli(x.quantity), kind, fromBusinessUnitId, notes: x.notes });
        })}
      />
    </Screen>
  );
}
