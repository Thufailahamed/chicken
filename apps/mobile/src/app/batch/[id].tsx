import { Stack, useLocalSearchParams } from 'expo-router';
import { Attachments } from '../../components/Attachments';
import { Card, Loading, Row, Screen, Stat, StatGrid } from '../../components/ui';
import { useApi } from '../../lib/queries';
import { lkr } from '../../lib/format';

export default function BatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApi<any>(`/v1/batches/${id}`);
  if (q.isLoading || !q.data) return <Loading />;
  const { batch: b, byCage, history } = q.data;
  return (
    <Screen>
      <Stack.Screen options={{ title: `Batch ${b.batch_no}` }} />
      <StatGrid>
        <Stat label="Initial" value={String(b.initial_quantity)} />
        <Stat label="Cost per chick" value={lkr(b.unit_cost_cents)} />
        <Stat label="Status" value={b.status} />
        <Stat label="Growth period" value={`${b.expected_growth_days} days`} />
      </StatGrid>
      <Card title="Where the birds are">
        {byCage.map((c: any, i: number) => <Row key={i} left={c.cage_name ?? 'Not housed yet'} right={String(c.quantity)} />)}
      </Card>
      <Card title="History">
        {history.map((h: any, i: number) => (
          <Row key={i} left={`${h.movement_type}${h.cage_name ? ' · ' + h.cage_name : ''}`} sub={`${h.movement_date}${h.reason ? ' · ' + h.reason : ''}`} right={h.quantity > 0 ? `+${h.quantity}` : String(h.quantity)} />
        ))}
      </Card>
      {id ? <Attachments entityType="chicken_batch" entityId={id} /> : null}
    </Screen>
  );
}
