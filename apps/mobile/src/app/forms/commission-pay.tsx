import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { uuidv7 } from '@farm/shared';
import { Button, Card, ErrorText, Field, Muted, Row, Screen, Segmented, Select } from '../../components/ui';
import { useApi, useCommissionAgents, useMoneyAccounts } from '../../lib/queries';
import { useCommand } from '../../lib/useCommand';
import { today } from '../../lib/config';
import { cents } from '../../lib/schemas';
import { lkr } from '../../lib/format';

export default function CommissionPayForm() {
  const { agentId: initialAgent } = useLocalSearchParams<{ agentId?: string }>();
  const agents = useCommissionAgents();
  const accounts = useMoneyAccounts();
  const [agentId, setAgentId] = useState(initialAgent ?? '');
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<'cash' | 'bank'>('cash');
  const [moneyAccountId, setMoneyAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const open = useApi<any[]>(agentId ? `/v1/open-commissions?agentId=${agentId}` : null);
  const cmd = useCommand('commission.pay', { successMessage: (r) => `${r.refNo} · paid ${lkr(r.amountCents)}` });

  const submit = () => {
    const total = cents(amount);
    let rem = total;
    const allocations: { commissionId: string; amountCents: number }[] = [];
    for (const c of open.data ?? []) {
      if (rem <= 0) break;
      const take = Math.min(rem, c.outstanding_cents);
      if (take > 0) {
        allocations.push({ commissionId: c.id, amountCents: take });
        rem -= take;
      }
    }
    return cmd.submit({
      id: uuidv7(),
      agentId,
      date,
      method,
      moneyAccountId,
      amountCents: total,
      reference: reference.trim() || undefined,
      notes: notes.trim() || undefined,
      allocations,
    });
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Pay commission' }} />
      <Select
        label="Commission agent"
        value={agentId}
        onChange={setAgentId}
        options={(agents.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: `Due ${lkr(a.outstanding_cents)}` }))}
      />
      <Field label="Payment date" value={date} onChangeText={setDate} />
      <Segmented value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank transfer' }]} />
      <Select
        label={method === 'cash' ? 'Cash account' : 'Bank account'}
        value={moneyAccountId}
        onChange={setMoneyAccountId}
        options={(accounts.data ?? []).filter((a) => a.kind === method).map((a) => ({ value: a.id, label: a.name, sub: lkr(a.balance_cents) }))}
      />
      <Field label="Amount (LKR)" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} placeholder="0.00" />
      <Field label="Reference (optional)" value={reference} onChangeText={setReference} />
      <Field label="Notes (optional)" value={notes} onChangeText={setNotes} />
      {(open.data ?? []).length > 0 ? (
        <Card title="Open commissions (FIFO allocated)">
          {(open.data ?? []).map((c) => (
            <Row key={c.id} left={`${c.ref_no} · ${c.product_category}`} sub={c.transaction_date} right={lkr(c.outstanding_cents)} />
          ))}
        </Card>
      ) : agentId ? (
        <Muted>No open commission items; payment will be recorded on account.</Muted>
      ) : null}
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button title="Record payment" busy={cmd.busy} disabled={!agentId || !moneyAccountId || !amount.trim()} onPress={() => void submit()} />
    </Screen>
  );
}
