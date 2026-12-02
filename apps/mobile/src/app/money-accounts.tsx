import { Stack, router } from 'expo-router';
import { Button, Card, Loading, Muted, Row, Screen } from '../components/ui';
import { useApi, useBusinessUnits, useMoneyAccounts } from '../lib/queries';
import { lkr } from '../lib/format';

export default function MoneyAccounts() {
  const accounts = useMoneyAccounts();
  const bus = useBusinessUnits();
  const recs = useApi<any[]>('/v1/reconciliations');
  const buName = (id: string) => bus.data?.find((b) => b.id === id)?.name ?? '';
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Cash & bank accounts' }} />
      <Button title="Add account" onPress={() => router.push('/forms/money-account')} />
      <Button kind="secondary" title="Owner money in / out" onPress={() => router.push('/forms/capital')} />
      <Card title="Accounts">
        {accounts.isLoading ? <Loading /> : (accounts.data ?? []).map((a) => (
          <Row
            key={a.id}
            left={a.name}
            sub={`${a.kind} · ${buName(a.business_unit_id)}${a.kind === 'bank' ? ' · tap to reconcile' : ''}`}
            right={lkr(a.balance_cents)}
            onPress={a.kind === 'bank' ? () => router.push(`/forms/reconcile?id=${a.id}`) : undefined}
          />
        ))}
      </Card>
      <Card title="Reconciliations">
        {(recs.data ?? []).length === 0 ? <Muted>None yet.</Muted> : (recs.data ?? []).map((r) => (
          <Row
            key={r.id}
            left={`${r.account_name} · ${r.statement_date}`}
            sub={`Statement ${lkr(r.statement_balance_cents)} · books ${lkr(r.ledger_balance_cents)}${r.notes ? ' · ' + r.notes : ''}`}
            right={r.difference_cents === 0 ? 'matched' : `diff ${lkr(r.difference_cents)}`}
          />
        ))}
      </Card>
    </Screen>
  );
}
