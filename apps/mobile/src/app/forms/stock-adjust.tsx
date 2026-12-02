import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { parseDecimal, uuidv7 } from '@farm/shared';
import { Button, ErrorText, Muted, Screen, Segmented } from '../../components/ui';
import { FMoney, FSelect, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useItems } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, optMoney, zDate, zId } from '../../lib/schemas';

const schema = z.object({
  itemId: zId, date: zDate, quantity: z.string().regex(/^-?\d+(\.\d{1,3})?$/, 'e.g. 12.5 or -3'), unitCost: optMoney, reason: z.string().min(3, 'Give a reason'),
});

/** Opening stock or authorised count correction (+/-). Requires inventory.adjust permission. */
export default function StockAdjust() {
  const items = useItems();
  const [kind, setKind] = useState<'opening' | 'adjustment'>('opening');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const cmd = useCommand('stock.adjust', { successMessage: (r) => r.refNo });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Stock count / opening' }} />
      <Segmented value={kind} onChange={setKind} options={[{ value: 'opening', label: 'Opening stock' }, { value: 'adjustment', label: 'Count correction' }]} />
      <FSelect control={control} name="itemId" label="Item" options={(items.data ?? []).map((i) => ({ value: i.id, label: i.name, sub: `${i.quantity_milli / 1000} ${i.unit}` }))} />
      <FText control={control} name="quantity" label={kind === 'opening' ? 'Quantity on hand' : 'Change (+ found / − missing)'} keyboardType="numbers-and-punctuation" />
      <FMoney control={control} name="unitCost" label="Cost per unit (required when adding)" />
      <FText control={control} name="date" label="Date" />
      <FText control={control} name="reason" label="Reason" />
      <Muted>Corrections are posted as gains/losses with a journal entry; nothing is edited silently.</Muted>
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          cmd.submit({ id: uuidv7(), date: x.date, itemId: x.itemId, kind, quantityMilli: parseDecimal(x.quantity, 3), unitCostCents: x.unitCost ? cents(x.unitCost) : undefined, reason: x.reason }),
        )}
      />
    </Screen>
  );
}
