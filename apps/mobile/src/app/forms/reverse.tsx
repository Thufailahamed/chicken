import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Button, Card, ErrorText, Field, Muted, Screen, Toggle } from '../../components/ui';
import { useCommand } from '../../lib/useCommand';
import { today } from '../../lib/config';
import { sourceLabel } from '../../lib/format';

type Source = 'purchase' | 'sale' | 'settlement' | 'expense' | 'salary' | 'money_transfer' | 'capital' | 'mortality' | 'feed' | 'processing' | 'stock_operation' | 'bird_operation';

export default function ReverseForm() {
  const p = useLocalSearchParams<{ sourceType: Source; sourceId: string; label?: string }>();
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(today());
  const [cascade, setCascade] = useState(false);
  const cmd = useCommand('transaction.reverse', { successMessage: () => 'Reversed. The original and the reversal both stay in the history.' });
  const needsCascade = cmd.error?.startsWith('DOCUMENT_HAS_SETTLEMENTS');
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Reverse' }} />
      <Card title={p.label ?? p.sourceType}>
        <Muted>{sourceLabel(p.sourceType)}</Muted>
      </Card>
      <Field label="Reason (required)" value={reason} onChangeText={setReason} placeholder="e.g. entered twice" />
      <Field label="Reversal date" value={date} onChangeText={setDate} />
      {needsCascade || cascade ? <Toggle label="Also reverse its payments" sub="Only payments that belong to this document alone" value={cascade} onChange={setCascade} /> : null}
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        kind="danger"
        title="Reverse"
        busy={cmd.busy}
        disabled={reason.trim().length < 3}
        onPress={() => void cmd.submit({ sourceType: p.sourceType, sourceId: p.sourceId, date, reason: reason.trim(), cascadeSettlements: cascade })}
      />
    </Screen>
  );
}
