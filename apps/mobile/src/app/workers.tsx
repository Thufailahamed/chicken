import { Stack, router } from 'expo-router';
import { Button, Card, Loading, Muted, Row, Screen } from '../components/ui';
import { useApi } from '../lib/queries';
import { lkr } from '../lib/format';

export default function Workers() {
  const q = useApi<any[]>('/v1/workers');
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Workers' }} />
      <Button title="Add worker" onPress={() => router.push('/forms/worker')} />
      <Button kind="secondary" title="Accrue / pay salary" onPress={() => router.push('/forms/salary')} />
      <Card>
        {q.isLoading ? <Loading /> : (q.data ?? []).length === 0 ? <Muted>No workers yet.</Muted> : (q.data ?? []).map((w) => (
          <Row
            key={w.id}
            left={`${w.name}${w.status === 'inactive' ? ' (inactive)' : ''}`}
            sub={[w.role_title, `${w.pay_type} ${lkr(w.pay_rate_cents)}`, `${Math.round(w.farm_share_bp / 100)}% farm`].filter(Boolean).join(' · ')}
            icon="user"
            iconTone="green"
            right={w.salary_payable_cents > 0 ? `owed ${lkr(w.salary_payable_cents)}` : w.salary_payable_cents < 0 ? `advance ${lkr(-w.salary_payable_cents)}` : 'settled'}
            onPress={() => router.push(`/forms/worker?id=${w.id}`)}
          />
        ))}
      </Card>
    </Screen>
  );
}
