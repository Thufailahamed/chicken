import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Screen, Segmented } from '../../components/ui';
import { zReq } from '../../lib/schemas';
import { FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';

const schema = z.object({ name: zReq(), phone: z.string().optional(), address: z.string().optional(), idNumber: z.string().optional(), notes: z.string().optional() });

export default function PartyForm() {
  const [role, setRole] = useState<'buyer' | 'vendor' | 'both'>('buyer');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { name: '' } });
  const cmd = useCommand('party.create');
  return (
    <Screen>
      <Stack.Screen options={{ title: 'New party' }} />
      <Segmented value={role} onChange={setRole} options={[{ value: 'buyer', label: 'Buyer' }, { value: 'vendor', label: 'Vendor' }, { value: 'both', label: 'Both' }]} />
      <FText control={control} name="name" label="Name" />
      <FText control={control} name="phone" label="Phone" keyboardType="phone-pad" />
      <FText control={control} name="address" label="Address" />
      <FText control={control} name="idNumber" label="NIC / business reg. (optional)" />
      <FText control={control} name="notes" label="Notes" multiline />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((v) => cmd.submit({ id: uuidv7(), ...v, roles: role === 'both' ? ['buyer', 'vendor'] : [role] }))}
      />
    </Screen>
  );
}
