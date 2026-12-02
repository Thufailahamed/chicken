import { Stack, router } from 'expo-router';
import { Alert } from 'react-native';
import { Button, Card, Loading, Muted, Row, Screen } from '../components/ui';
import { useApi } from '../lib/queries';
import { useCommand } from '../lib/useCommand';
import { lkr } from '../lib/format';
import { today } from '../lib/config';

export default function Recurring() {
  const q = useApi<any[]>('/v1/recurring');
  const upd = useCommand('recurring.update', { stay: true });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Recurring expenses' }} />
      <Button title="Add recurring expense" onPress={() => router.push('/forms/recurring')} />
      <Card>
        {q.isLoading ? <Loading /> : (q.data ?? []).length === 0 ? <Muted>None yet. Add rent, school fees, electricity…</Muted> : (q.data ?? []).map((r) => {
          const due = r.is_active && r.next_due_date <= today();
          return (
            <Row
              key={r.id}
              left={`${r.description}${r.is_active ? '' : ' (paused)'}${due ? '  · DUE' : ''}`}
              sub={`${r.category_name} · ${r.frequency} · next ${r.next_due_date}${r.last_posted ? ` · last paid ${r.last_posted}` : ''}`}
              right={lkr(r.amount_cents)}
              onPress={() =>
                Alert.alert(r.description, `Next due ${r.next_due_date}`, [
                  ...(r.is_active ? [{ text: 'Record payment now', onPress: () => router.push(`/forms/recurring-post?id=${r.id}`) }] : []),
                  { text: r.is_active ? 'Pause' : 'Resume', onPress: () => void upd.submit({ recurringId: r.id, isActive: !r.is_active }).then(() => q.refetch()) },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
            />
          );
        })}
      </Card>
    </Screen>
  );
}
