import { useState } from 'react';
import { Stack, router } from 'expo-router';
import { Card, EmptyState, IconButton, Loading, Pill, Row, Screen, SearchField, StatBand } from '../components/ui';
import { useCommissionAgents } from '../lib/queries';
import { lkr } from '../lib/format';

export default function CommissionsList() {
  const [q, setQ] = useState('');
  const list = useCommissionAgents(q);
  const agents = list.data ?? [];
  const totalEarned = agents.reduce((s, a) => s + a.earned_cents, 0);
  const totalPaid = agents.reduce((s, a) => s + a.paid_cents, 0);
  const totalOut = agents.reduce((s, a) => s + a.outstanding_cents, 0);

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: 'Commission agents',
          headerRight: () => <IconButton name="user-plus" onPress={() => router.push('/forms/commission-agent')} />,
        }}
      />
      <StatBand
        items={[
          { label: 'Earned', value: lkr(totalEarned) },
          { label: 'Paid', value: lkr(totalPaid) },
          { label: 'Outstanding', value: lkr(totalOut), accent: totalOut > 0 },
        ]}
      />
      <SearchField value={q} onChangeText={setQ} placeholder="Search agent name or phone…" />
      <Card title="Brokers & Agents">
        {list.isLoading ? (
          <Loading />
        ) : agents.length === 0 ? (
          <EmptyState
            icon="users"
            title="No commission agents"
            body="Add brokers or intermediaries who arrange chicken, egg, or feed transactions."
            actionLabel="Add agent"
            onAction={() => router.push('/forms/commission-agent')}
          />
        ) : (
          agents.map((a) => (
            <Row
              key={a.id}
              icon="briefcase"
              iconTone={a.status === 'active' ? 'green' : 'neutral'}
              left={a.name}
              sub={`${a.tx_count} tx · Earned ${lkr(a.earned_cents)} · Paid ${lkr(a.paid_cents)}`}
              trailing={
                <Pill
                  tone={a.outstanding_cents > 0 ? 'warn' : 'neutral'}
                  label={a.outstanding_cents > 0 ? `Due ${lkr(a.outstanding_cents)}` : 'Settled'}
                />
              }
              onPress={() => router.push(`/commission-agent/${a.id}`)}
            />
          ))
        )}
      </Card>
    </Screen>
  );
}
