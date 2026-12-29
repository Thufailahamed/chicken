import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ActionTile, Card, IconButton, Loading, Muted, Pill, Row, Screen, SummaryCard } from '../../components/ui';
import { useApi, useMoneyAccounts } from '../../lib/queries';
import { lkr } from '../../lib/format';
import { today } from '../../lib/config';

const ACTIONS = [
  ['download', 'Collect', '/forms/settlement?direction=in'],
  ['upload', 'Pay vendor', '/forms/settlement?direction=out'],
  ['file-text', 'Farm expense', '/forms/expense?scope=farm'],
  ['home', 'Home expense', '/forms/expense?scope=household'],
  ['shuffle', 'Cash ↔ bank', '/forms/transfer'],
  ['user-check', 'Salary', '/forms/salary'],
  ['repeat', 'Recurring', '/recurring'],
  ['credit-card', 'Accounts', '/money-accounts'],
] as const;

export default function Money() {
  const accounts = useMoneyAccounts();
  const ar = useApi<any>(`/v1/reports/receivables?to=${today()}`);
  const ap = useApi<any>(`/v1/reports/payables?to=${today()}`);
  const cheques = useApi<any[]>('/v1/cheques?status=pending');
  const total = (accounts.data ?? []).reduce((s, a) => s + a.balance_cents, 0);
  return (
    <Screen
      title="Money"
      left={<IconButton name="repeat" label="Move money between accounts" onPress={() => router.push('/forms/transfer')} />}
      right={<IconButton name="pie-chart" label="Reports" onPress={() => router.push('/reports')} />}
    >
      <SummaryCard
        icon="dollar-sign"
        title="Balance"
        sub="Cash and bank"
        value={accounts.isLoading ? '—' : lkr(total)}
        metrics={[
          { label: 'Buyers owe us', value: ar.data ? lkr(ar.data.totalCents) : '—' },
          { label: 'We owe vendors', value: ap.data ? lkr(ap.data.totalCents) : '—' },
        ]}
      />

      <View style={s.tiles}>
        {ACTIONS.map(([icon, label, href]) => <ActionTile key={href} icon={icon} label={label} onPress={() => router.push(href as never)} />)}
      </View>

      <Card title="Accounts" action="Manage" onAction={() => router.push('/money-accounts')}>
        {accounts.isLoading ? <Loading /> : (accounts.data ?? []).map((a) => (
          <Row key={a.id} icon={a.kind === 'bank' ? 'credit-card' : 'dollar-sign'} iconTone="green" left={a.name} sub={a.kind === 'bank' ? 'Bank' : 'Cash'} right={lkr(a.balance_cents)} />
        ))}
      </Card>
      <Card title="Receivables" action={ar.data?.parties?.length ? 'Report' : undefined} onAction={() => router.push('/report/receivables?title=Buyer%20receivables')}>
        {(ar.data?.parties ?? []).length === 0 ? <Muted>No buyer owes money.</Muted> : (ar.data?.parties ?? []).map((p: any) => (
          <Row key={p.partyId} icon="user" left={p.name} sub={p['90+'] ? `${lkr(p['90+'])} over 90 days` : 'Current'} dot={p['90+'] ? 'danger' : undefined} right={lkr(p.balanceCents)} onPress={() => router.push(`/party/${p.partyId}`)} />
        ))}
      </Card>
      <Card title="Payables">
        {(ap.data?.parties ?? []).length === 0 ? <Muted>Nothing owed to vendors.</Muted> : (ap.data?.parties ?? []).map((p: any) => (
          <Row key={p.partyId} icon="truck" left={p.name} right={lkr(p.balanceCents)} onPress={() => router.push(`/party/${p.partyId}`)} />
        ))}
      </Card>
      <Card title="Cheques not cleared">
        {(cheques.data ?? []).length === 0 ? <Muted>No pending cheques.</Muted> : (cheques.data ?? []).map((c) => (
          <Row key={c.id} icon="credit-card" iconTone="warn" left={`#${c.cheque_no} · ${c.party_name ?? ''}`} sub={`${c.direction} · ${c.bank_name} · ${c.cheque_date}`}
            onPress={() => router.push(`/forms/cheque?id=${c.id}`)}
            trailing={<Pill tone="warn" label={lkr(c.amount_cents)} onPress={() => router.push(`/forms/cheque?id=${c.id}`)} />} />
        ))}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14, marginVertical: 6 },
});
