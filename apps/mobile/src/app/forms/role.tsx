import { useEffect, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { PERMISSIONS } from '@farm/shared';
import { Button, Card, ErrorText, Muted, Screen, Toggle } from '../../components/ui';
import { useCommand } from '../../lib/useCommand';
import { useApi } from '../../lib/queries';

const GROUPS: [string, string][] = [
  ['parties', 'Parties'], ['purchases', 'Purchasing'], ['sales', 'Sales'], ['settlements', 'Payments'], ['cheques', 'Cheques'],
  ['transactions', 'Corrections'], ['poultry', 'Birds'], ['cages', 'Cages'], ['mortality', 'Mortality'], ['feed', 'Feed'],
  ['processing', 'Processing'], ['pricing', 'Pricing'], ['inventory', 'Inventory'], ['expenses', 'Expenses'], ['workers', 'Workers'],
  ['money', 'Cash & bank'], ['reports', 'Reports'], ['settings', 'Settings'], ['users', 'Users'], ['audit', 'Audit'],
];

export default function RoleForm() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const roles = useApi<{ key: string; name: string; permissions: string[] }[]>('/v1/roles');
  const role = roles.data?.find((r) => r.key === key);
  const [perms, setPerms] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (role) setPerms(new Set(role.permissions));
  }, [role]);
  const cmd = useCommand('role.permissions.set');
  if (!role) return <Screen><Muted>Loading…</Muted></Screen>;
  const locked = role.key === 'owner';
  return (
    <Screen>
      <Stack.Screen options={{ title: role.name }} />
      {locked ? <Muted>The owner role always has every permission.</Muted> : null}
      {GROUPS.map(([prefix, title]) => {
        const keys = PERMISSIONS.filter((p) => p.startsWith(`${prefix}.`));
        return keys.length ? (
          <Card key={prefix} title={title}>
            {keys.map((p) => (
              <Toggle
                key={p}
                label={p}
                value={perms.has(p)}
                onChange={(on) => {
                  if (locked) return;
                  const next = new Set(perms);
                  if (on) next.add(p);
                  else next.delete(p);
                  setPerms(next);
                }}
              />
            ))}
          </Card>
        ) : null;
      })}
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      {!locked ? <Button title="Save permissions" busy={cmd.busy} onPress={() => void cmd.submit({ roleKey: role.key, permissions: [...perms] })} /> : null}
    </Screen>
  );
}
