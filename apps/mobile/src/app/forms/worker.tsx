import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { uuidv7 } from '@farm/shared';
import { Button, Card, ErrorText, Muted, Screen, Segmented } from '../../components/ui';
import { FMoney, FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useApi, useBusinessUnits } from '../../lib/queries';
import { today } from '../../lib/config';
import { cents, optMoney } from '../../lib/schemas';

const schema = z.object({
  name: z.string().trim().min(1, 'Required'), phone: z.string().optional(), roleTitle: z.string().optional(), startDate: z.string().optional(),
  rate: optMoney, farmPct: z.string().regex(/^\d{1,3}$/, '0–100').refine((s) => Number(s) <= 100, '0–100'),
});
type PayType = 'monthly' | 'weekly' | 'daily' | 'piece';

/** Create or edit a worker. Farm % / home % decides how their salary is charged (cost centres). */
export default function WorkerForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const workers = useApi<any[]>('/v1/workers');
  const existing = workers.data?.find((w) => w.id === id);
  const bus = useBusinessUnits();
  const farm = bus.data?.find((b) => b.kind === 'farm');
  const home = bus.data?.find((b) => b.kind === 'household');
  const [payType, setPayType] = useState<PayType>((existing?.pay_type as PayType) ?? 'monthly');
  const [status, setStatus] = useState<'active' | 'inactive'>(existing?.status ?? 'active');
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { farmPct: '100', startDate: today() },
    values: existing ? { name: existing.name, phone: existing.phone ?? '', roleTitle: existing.role_title ?? '', rate: (existing.pay_rate_cents / 100).toFixed(2), farmPct: String(Math.round(existing.farm_share_bp / 100)) } : undefined,
  });
  const create = useCommand('worker.create');
  const update = useCommand('worker.update');
  const cmd = existing ? update : create;
  const shares = (pct: number) =>
    [
      { businessUnitId: farm?.id ?? '', shareBp: pct * 100 },
      { businessUnitId: home?.id ?? '', shareBp: (100 - pct) * 100 },
    ].filter((a) => a.shareBp > 0);
  return (
    <Screen>
      <Stack.Screen options={{ title: existing ? existing.name : 'New worker' }} />
      <FText control={control} name="name" label="Name" />
      <FText control={control} name="phone" label="Phone" keyboardType="phone-pad" />
      <FText control={control} name="roleTitle" label="Job (e.g. farm hand, cook)" />
      {!existing ? <FText control={control} name="startDate" label="Start date" /> : null}
      <Segmented value={payType} onChange={setPayType} options={[{ value: 'monthly', label: 'Monthly' }, { value: 'weekly', label: 'Weekly' }, { value: 'daily', label: 'Daily' }]} />
      <FMoney control={control} name="rate" label="Pay rate (LKR)" />
      <Card title="Cost centre">
        <FText control={control} name="farmPct" label="Farm share % (rest is household)" keyboardType="number-pad" />
        <Muted>{existing ? 'Changing the split applies to salaries accrued from today.' : 'Example: 100 = farm only, 0 = household only, 70 = shared.'}</Muted>
      </Card>
      {existing ? <Segmented value={status} onChange={setStatus} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} /> : null}
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Save"
        busy={cmd.busy}
        onPress={handleSubmit((x) =>
          existing
            ? update.submit({ id: existing.id, name: x.name, phone: x.phone, roleTitle: x.roleTitle, payRateCents: cents(x.rate), status, ...(Number(x.farmPct) * 100 !== existing.farm_share_bp ? { assignments: shares(Number(x.farmPct)), assignmentsEffectiveFrom: today() } : {}) })
            : create.submit({ id: uuidv7(), name: x.name, phone: x.phone, roleTitle: x.roleTitle, startDate: x.startDate || null, payType, payRateCents: cents(x.rate), assignments: shares(Number(x.farmPct)) }),
        )}
      />
    </Screen>
  );
}
