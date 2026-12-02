import { Stack, useLocalSearchParams } from 'expo-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { parseDecimal, uuidv7 } from '@farm/shared';
import { Button, Card, ErrorText, Muted, Row, Screen } from '../../components/ui';
import { FText } from '../../components/FormFields';
import { useCommand } from '../../lib/useCommand';
import { useMoneyAccounts } from '../../lib/queries';
import { today } from '../../lib/config';
import { zDate } from '../../lib/schemas';
import { lkr } from '../../lib/format';

const schema = z.object({ date: zDate, balance: z.string().regex(/^-?[\d,]+(\.\d{1,2})?$/, 'Amount from the bank statement'), notes: z.string().optional() });

/** Compare the bank statement balance with the books on the statement date; the difference is recorded. */
export default function Reconcile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const accounts = useMoneyAccounts();
  const acc = accounts.data?.find((a) => a.id === id);
  const { control, handleSubmit } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { date: today() } });
  const cmd = useCommand('bank.reconcile', {
    successMessage: (r) => (r.differenceCents === 0 ? 'Matched the books.' : `Difference ${lkr(r.differenceCents)} (statement ${lkr(r.statementBalanceCents)} vs books ${lkr(r.ledgerBalanceCents)}). Look for missing entries or uncleared cheques.`),
  });
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Reconcile' }} />
      <Card title={acc?.name}>
        <Row left="Balance in books today" right={lkr(acc?.balance_cents)} />
      </Card>
      <FText control={control} name="date" label="Statement date" />
      <FText control={control} name="balance" label="Statement closing balance (LKR)" keyboardType="numbers-and-punctuation" />
      <FText control={control} name="notes" label="Notes" />
      <Muted>The comparison uses entries dated on or before the statement date.</Muted>
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button
        title="Compare and save"
        busy={cmd.busy}
        onPress={handleSubmit((x) => cmd.submit({ id: uuidv7(), moneyAccountId: id, statementDate: x.date, statementBalanceCents: parseDecimal(x.balance, 2), notes: x.notes }))}
      />
    </Screen>
  );
}
