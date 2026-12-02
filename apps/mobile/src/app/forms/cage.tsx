import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Screen, Segmented } from '../../components/ui';
import { FNumber, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useCages } from '../../lib/queries';
import { today } from '../../lib/config';
import { zInt } from '../../lib/schemas';

const schema = z.object({ code: z.string().min(1, 'Required'), name: z.string().min(1, 'Required'), capacity: zInt, location: z.string().optional(), notes: z.string().optional() });

/** Create a cage, or edit one (capacity, status, mixing) and log cleaning. */
export default function CageForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cages = useCages();
  const existing = cages.data?.find((c) => c.id === id);
  const [status, setStatus] = useState<'active' | 'maintenance' | 'inactive'>((existing?.status as 'active') ?? 'active');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    values: existing ? { code: existing.code, name: existing.name, capacity: String(existing.capacity) } : undefined,
  });
  const create = useCommand('cage.create');
  const update = useCommand('cage.update');
  const clean = useCommand('cage.maintenance', { stay: true });
  const cmd = existing ? update : create;
  return (
    <Screen>
      <Stack.Screen options={{ title: existing ? existing.name : 'New cage' }} />
      <FText control={control} name="code" label="Code" editable={!existing} />
      <FText control={control} name="name" label="Name" />
      <FNumber control={control} name="capacity" label="Maximum birds" />
      <FText control={control} name="location" label="Location" />
      {existing ? <Segmented value={status} onChange={setStatus} options={[{ value: 'active', label: 'Active' }, { value: 'maintenance', label: 'Maintenance' }, { value: 'inactive', label: 'Inactive' }]} /> : null}
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          existing
            ? update.submit({ id: existing.id, name: x.name, capacity: Number(x.capacity), location: x.location, status })
            : create.submit({ id: uuidv7(), code: x.code, name: x.name, capacity: Number(x.capacity), location: x.location, notes: x.notes }),
        )}
      />
      {existing ? <Button kind="secondary" title="Log cleaning today" onPress={() => void clean.submit({ id: uuidv7(), cageId: existing.id, kind: 'cleaning', date: today() })} /> : null}
    </Screen>
  );
}
