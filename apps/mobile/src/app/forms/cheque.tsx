import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Button, Card, ErrorText, Field, Muted, Row, Screen, Select } from '../../components/ui';
import { useCommand } from '../../lib/useCommand';
import { useApi, useMoneyAccounts } from '../../lib/queries';
import { today } from '../../lib/config';
import { lkr } from '../../lib/format';

/** Cheque life-cycle: deposit, clear (moves value to bank), bounce/cancel (reverses the settlement). */
export default function ChequeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const list = useApi<any[]>('/v1/cheques');
  const ch = list.data?.find((c) => c.id === id);
  const accounts = useMoneyAccounts();
  const [bank, setBank] = useState<string | undefined>();
  const [date, setDate] = useState(today());
  const cmd = useCommand('cheque.status');
  if (!ch) return <Screen><Muted>Loading…</Muted></Screen>;
  const act = (toStatus: 'deposited' | 'cleared' | 'bounced' | 'cancelled') => cmd.submit({ chequeId: ch.id, toStatus, date, moneyAccountId: bank ?? ch.money_account_id });
  return (
    <Screen>
      <Stack.Screen options={{ title: `Cheque #${ch.cheque_no}` }} />
      <Card>
        <Row left={`${ch.direction} · ${ch.party_name ?? ''}`} sub={`${ch.bank_name} · dated ${ch.cheque_date} · ${ch.status}`} right={lkr(ch.amount_cents)} />
      </Card>
      <Select label="Bank account" value={bank ?? ch.money_account_id} onChange={setBank} options={(accounts.data ?? []).filter((a) => a.kind === 'bank').map((a) => ({ value: a.id, label: a.name }))} />
      <Field label="Date" value={date} onChangeText={setDate} />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      {ch.direction === 'received' && ch.status === 'pending' ? <Button kind="secondary" title="Mark deposited" busy={cmd.busy} onPress={() => void act('deposited')} /> : null}
      <Button title="Mark cleared" busy={cmd.busy} onPress={() => void act('cleared')} />
      <Button kind="danger" title="Bounced" busy={cmd.busy} onPress={() => void act('bounced')} />
      {ch.status === 'pending' ? <Button kind="secondary" title="Cancel cheque" onPress={() => void act('cancelled')} /> : null}
      <Muted>Bounced or cancelled cheques restore the amount owed.</Muted>
    </Screen>
  );
}
