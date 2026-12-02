import { Stack, router } from 'expo-router';
import { Alert } from 'react-native';
import { Button, Card, Loading, Row, Screen } from '../components/ui';
import { useApi } from '../lib/queries';
import { useCommand } from '../lib/useCommand';

interface Member { user_id: string; full_name: string; email: string; role_key: string; role_name: string; status: string }
interface Role { key: string; name: string; permissions: string[] }

export default function Users() {
  const members = useApi<Member[]>('/v1/users');
  const roles = useApi<Role[]>('/v1/roles');
  const upd = useCommand('user.update', { stay: true });
  const act = (m: Member) =>
    Alert.alert(m.full_name, `${m.email}\n${m.role_name} · ${m.status}`, [
      ...(roles.data ?? [])
        .filter((r) => r.key !== m.role_key)
        .map((r) => ({ text: `Make ${r.name}`, onPress: () => void upd.submit({ userId: m.user_id, roleKey: r.key }).then(() => members.refetch()) })),
      m.status === 'active'
        ? { text: 'Disable sign-in', style: 'destructive' as const, onPress: () => void upd.submit({ userId: m.user_id, status: 'disabled' }).then(() => members.refetch()) }
        : { text: 'Enable sign-in', onPress: () => void upd.submit({ userId: m.user_id, status: 'active' }).then(() => members.refetch()) },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Users & roles' }} />
      <Button title="Add user" onPress={() => router.push('/forms/user')} />
      {upd.error ? <Card><Row left="Could not update" sub={upd.error} /></Card> : null}
      <Card title="Users">
        {members.isLoading ? <Loading /> : (members.data ?? []).map((m) => (
          <Row key={m.user_id} left={m.full_name} sub={m.email} right={`${m.role_name}${m.status === 'disabled' ? ' (off)' : ''}`} onPress={() => act(m)} />
        ))}
      </Card>
      <Card title="Roles (tap to edit permissions)">
        {(roles.data ?? []).map((r) => (
          <Row key={r.key} left={r.name} right={`${r.permissions.length} permissions`} onPress={() => router.push(`/forms/role?key=${r.key}`)} />
        ))}
      </Card>
    </Screen>
  );
}
