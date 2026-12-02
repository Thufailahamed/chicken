import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Screen, Segmented } from '../../components/ui';
import { FMoney, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { cents, milli, optMoney } from '../../lib/schemas';

const schema = z.object({ name: z.string().min(1, 'Required'), unit: z.string().min(1, 'Required'), price: optMoney, reorder: z.string().optional() });
type Cls = 'feed' | 'egg' | 'grocery' | 'medicine' | 'supply' | 'other';

export default function ItemForm() {
  const [cls, setCls] = useState<Cls>('feed');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { unit: 'kg' } });
  const cmd = useCommand('inventory.item.create');
  return (
    <Screen>
      <Stack.Screen options={{ title: 'New inventory item' }} />
      <Segmented value={cls} onChange={setCls} options={[{ value: 'feed', label: 'Feed' }, { value: 'egg', label: 'Eggs' }, { value: 'grocery', label: 'Grocery' }, { value: 'medicine', label: 'Medicine' }, { value: 'supply', label: 'Supply' }]} />
      <FText control={control} name="name" label="Name" />
      <FText control={control} name="unit" label="Unit (kg, bag, egg, piece, litre)" />
      <FMoney control={control} name="price" label="Default selling price (optional)" />
      <FText control={control} name="reorder" label="Low-stock alert level (optional)" keyboardType="decimal-pad" />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          cmd.submit({ id: uuidv7(), name: x.name, itemClass: cls, unit: x.unit, defaultSellingPriceCents: x.price ? cents(x.price) : null, reorderLevelMilli: x.reorder ? milli(x.reorder) : null }),
        )}
      />
    </Screen>
  );
}
