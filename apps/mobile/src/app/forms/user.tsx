import { useState } from 'react';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Muted, Screen, Select } from '../../components/ui';
import { zReq } from '../../lib/schemas';
import { FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useApi } from '../../lib/queries';

const schema = z.object({
  fullName: zReq(),
  email: z.email('Enter a valid email'),
  phone: z.string().optional(),
  password: z.string({ error: 'Required' }).min(10, 'At least 10 characters'),
});

export default function UserForm() {
  const roles = useApi<{ key: string; name: string }[]>('/v1/roles');
  const [role, setRole] = useState('staff');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const cmd = useCommand('user.create');
  return (
    <Screen>
      <Stack.Screen options={{ title: 'New user' }} />
      <FText control={control} name="fullName" label="Full name" />
      <FText control={control} name="email" label="Email (used to sign in)" autoCapitalize="none" keyboardType="email-address" />
      <FText control={control} name="phone" label="Phone" keyboardType="phone-pad" />
      <FText control={control} name="password" label="Temporary password" secureTextEntry />
      <Select label="Role" value={role} onChange={setRole} options={(roles.data ?? []).map((r) => ({ value: r.key, label: r.name }))} />
      <Muted>Give the password to the person directly. Staff can record mortality, feed and processing but not money.</Muted>
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button title="Create user" busy={cmd.busy} onPress={handleSubmit((x) => cmd.submit({ id: uuidv7(), ...x, email: x.email.trim().toLowerCase(), roleKey: role }))} />
    </Screen>
  );
}
