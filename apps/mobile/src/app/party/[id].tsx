import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Attachments } from '../../components/Attachments';
import { Button, Card, Loading, Muted, Row, Screen } from '../../components/ui';
import { useApi } from '../../lib/queries';
import { lkr } from '../../lib/format';
import { sharePdfFromApi } from '../../lib/share';

export default function PartyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = useApi<any>(`/v1/parties/${id}`);
  const led = useApi<any>(`/v1/parties/${id}/ledger`);
  const isBuyer = p.data?.roles?.includes('buyer');
  const isVendor = p.data?.roles?.includes('vendor');
  return (
    <Screen>
      <Stack.Screen options={{ title: p.data?.name ?? 'Party' }} />
      <Card title={p.data?.name}>
        <Muted>{[p.data?.phone, p.data?.address, (p.data?.roles ?? []).join(', ')].filter(Boolean).join(' · ')}</Muted>
        {isBuyer || (led.data?.receivableCents ?? 0) !== 0 ? (
          <Row left="Buyer receivable (owes us)" right={lkr(led.data?.receivableCents ?? 0)} />
        ) : null}
        {isVendor || (led.data?.payableCents ?? 0) !== 0 ? (
          <Row left="Vendor payable (we owe)" right={lkr(led.data?.payableCents ?? 0)} />
        ) : null}
      </Card>
      {isBuyer ? <Button title="New sale" onPress={() => router.push(`/forms/sale?partyId=${id}`)} /> : null}
      {isBuyer ? <Button kind="secondary" title="Record collection" onPress={() => router.push(`/forms/settlement?direction=in&partyId=${id}`)} /> : null}
      {isVendor ? <Button kind="secondary" title="Record payment" onPress={() => router.push(`/forms/settlement?direction=out&partyId=${id}`)} /> : null}
      <Button kind="secondary" title="Share statement (PDF)" onPress={() => sharePdfFromApi(`/v1/parties/${id}/statement.html`)} />
      <Button
        kind="secondary"
        title="Send balance SMS"
        onPress={() =>
          router.push({
            pathname: '/forms/sms',
            params: {
              partyId: id,
              name: p.data?.name ?? '',
              phone: p.data?.phone ?? '',
              balanceCents: String(led.data?.closingCents ?? 0),
            },
          })
        }
      />
      <Card title="Ledger (tap invoice to share · long-press to reverse)">
        {led.isLoading ? <Loading /> : (led.data?.rows ?? []).map((r: any, i: number) => (
          <Row
            key={i}
            left={r.memo ?? r.source_type}
            sub={`${r.entry_date} · ${r.debit_cents ? 'Dr ' + lkr(r.debit_cents) : 'Cr ' + lkr(r.credit_cents)}`}
            right={lkr(r.balance_cents)}
            onPress={r.source_type === 'sale' ? () => sharePdfFromApi(`/v1/sales/${r.source_id}/invoice.html`) : undefined}
            onLongPress={r.source_type !== 'reversal' ? () => router.push({ pathname: '/forms/reverse', params: { sourceType: r.source_type, sourceId: r.source_id, label: r.memo } }) : undefined}
          />
        ))}
      </Card>
      {id ? <Attachments entityType="party" entityId={id} /> : null}
    </Screen>
  );
}
