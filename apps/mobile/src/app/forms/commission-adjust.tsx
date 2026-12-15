import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Field, Screen, Segmented, Select } from '../../components/ui';
import { useCommissionAgents } from '../../lib/queries';
import { useCommand } from '../../lib/useCommand';
import { today } from '../../lib/config';
import { cents } from '../../lib/schemas';
import { lkr } from '../../lib/format';

export default function CommissionAdjustForm() {
  const { agentId: initialAgent } = useLocalSearchParams<{ agentId?: string }>();
  const agents = useCommissionAgents();
  const [agentId, setAgentId] = useState(initialAgent ?? '');
  const [date, setDate] = useState(today());
  const [dir, setDir] = useState<'add' | 'deduct'>('add');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const cmd = useCommand('commission.adjust', { successMessage: (r) => `${r.refNo} · ${lkr(r.amountCents)}` });

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Commission adjustment' }} />
      <Select
        label="Commission agent"
        value={agentId}
        onChange={setAgentId}
        options={(agents.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: `Due ${lkr(a.outstanding_cents)}` }))}
      />
      <Field label="Date" value={date} onChangeText={setDate} />
      <Segmented value={dir} onChange={setDir} options={[{ value: 'add', label: 'Add (+)' }, { value: 'deduct', label: 'Deduct (−)' }]} />
      <Field label="Amount (LKR)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} placeholder="0.00" />
      <Field label="Reason" value={notes} onChangeText={setNotes} placeholder="Reason for adjustment" />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Post adjustment"
        busy={cmd.busy}
        disabled={!agentId || !amount.trim() || notes.trim().length < 2}
        onPress={() =>
          void cmd.submit({
            id: uuidv7(),
            agentId,
            date,
            amountCents: (dir === 'add' ? 1 : -1) * cents(amount),
            payer: 'seller',
            notes: notes.trim(),
          })
        }
      />
    </Screen>
  );
}
