import { Stack, router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Button, Card, IconButton, Loading, Muted, Row, Screen, StatBand } from '../../components/ui';
import { useApi } from '../../lib/queries';
import { lkr } from '../../lib/format';

export default function CommissionAgentDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApi<any>(`/v1/commission-agents/${id}`);
  const d = q.data;

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: d?.agent?.name ?? 'Agent',
          headerRight: () => <IconButton name="edit-2" onPress={() => router.push(`/forms/commission-agent?id=${id}`)} />,
        }}
      />
      {q.isLoading || !d ? (
        <Loading />
      ) : (
        <>
          <StatBand
            items={[
              { label: 'Earned', value: lkr(d.earnedCents) },
              { label: 'Paid', value: lkr(d.paidCents) },
              { label: 'Outstanding', value: lkr(d.outstandingCents), accent: d.outstandingCents > 0 },
            ]}
          />
          <Card title="Agent details">
            <Muted>{[d.agent.phone, d.agent.address, `Default: ${d.agent.default_calc_method} · ${d.agent.default_payer} pays`].filter(Boolean).join(' · ')}</Muted>
            {d.agent.notes ? <Muted>{d.agent.notes}</Muted> : null}
          </Card>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button title="Pay commission" onPress={() => router.push(`/forms/commission-pay?agentId=${id}`)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button kind="secondary" title="Adjust" onPress={() => router.push(`/forms/commission-adjust?agentId=${id}`)} />
            </View>
          </View>

          <Card title="Commission ledger">
            {d.ledger.length === 0 ? (
              <Muted>No transactions yet.</Muted>
            ) : (
              d.ledger.map((r: any) => (
                <Row
                  key={r.id}
                  left={r.description}
                  sub={`${r.date} · ${r.refNo} · ${r.creditCents ? '+' + lkr(r.creditCents) : '-' + lkr(r.debitCents)}`}
                  right={lkr(r.balanceCents)}
                />
              ))
            )}
          </Card>

          <Card title="Payment history">
            {d.payments.length === 0 ? (
              <Muted>No payments recorded yet.</Muted>
            ) : (
              d.payments.map((p: any) => (
                <Row
                  key={p.id}
                  left={`${p.ref_no} · ${p.account_name}`}
                  sub={`${p.payment_date} · ${p.method}${p.is_active ? '' : ' · REVERSED'}`}
                  right={lkr(p.amount_cents)}
                />
              ))
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}
