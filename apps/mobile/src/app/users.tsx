import { useState } from 'react';
import { Stack, router } from 'expo-router';
import { Modal, Pressable, View } from 'react-native';
import { Button, Card, Loading, Muted, Row, Screen } from '../components/ui';
import { useColors } from '../components/theme';
import { useApi } from '../lib/queries';
import { useCommand } from '../lib/useCommand';

interface Member { user_id: string; full_name: string; email: string; role_key: string; role_name: string; status: string }
interface Role { key: string; name: string; permissions: string[] }

export default function Users() {
  const c = useColors();
  const members = useApi<Member[]>('/v1/users');
  const roles = useApi<Role[]>('/v1/roles');
  const upd = useCommand('user.update', { stay: true });
  const [selected, setSelected] = useState<Member | null>(null);
  const runUpdate = (payload: { userId: string; roleKey?: string; status?: 'active' | 'disabled' }) => {
    setSelected(null);
    void upd.submit(payload).then(() => members.refetch());
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Users & roles' }} />
      <Button title="Add user" onPress={() => router.push('/forms/user')} />
      {upd.error ? <Card><Row left="Could not update" sub={upd.error} /></Card> : null}
      <Card title="Users">
        {members.isLoading ? <Loading /> : (members.data ?? []).map((m) => (
          <Row key={m.user_id} left={m.full_name} sub={m.email} right={`${m.role_name}${m.status === 'disabled' ? ' (off)' : ''}`} onPress={() => setSelected(m)} />
        ))}
      </Card>
      <Card title="Roles (tap to edit permissions)">
        {(roles.data ?? []).map((r) => (
          <Row key={r.key} left={r.name} right={`${r.permissions.length} permissions`} onPress={() => router.push(`/forms/role?key=${r.key}`)} />
        ))}
      </Card>
      <Modal visible={!!selected} transparent animationType="fade" onRequestClose={() => setSelected(null)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 }} onPress={() => setSelected(null)}>
          <Pressable style={{ backgroundColor: c.card, borderRadius: 26, padding: 18, gap: 10 }} onPress={() => {}}>
            {selected ? (
              <>
                <Row left={selected.full_name} sub={`${selected.email} · ${selected.role_name} · ${selected.status}`} />
                {(roles.data ?? [])
                  .filter((r) => r.key !== selected.role_key)
                  .map((r) => (
                    <Button key={r.key} kind="secondary" title={`Make ${r.name}`} onPress={() => runUpdate({ userId: selected.user_id, roleKey: r.key })} />
                  ))}
                {selected.status === 'active' ? (
                  <Button kind="danger" title="Disable sign-in" onPress={() => runUpdate({ userId: selected.user_id, status: 'disabled' })} />
                ) : (
                  <Button kind="secondary" title="Enable sign-in" onPress={() => runUpdate({ userId: selected.user_id, status: 'active' })} />
                )}
                <Button kind="secondary" title="Cancel" onPress={() => setSelected(null)} />
                <Muted>Disabled users cannot sign in or refresh sessions.</Muted>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}
