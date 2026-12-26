import { useState } from 'react';
import { View } from 'react-native';
import { uuidv7 } from '@farm/shared';
import { Button, Card, Field, Muted, Row, Segmented, Select } from './ui';
import { useCategories, useItems, useMoneyAccounts } from '../lib/queries';
import { today } from '../lib/config';
import { cents, milli } from '../lib/schemas';
import { lkr } from '../lib/format';

const safe = (fn: () => number) => {
  try {
    return fn();
  } catch {
    return 0;
  }
};

export interface InlinePaymentLine {
  id: string;
  method: 'cash' | 'bank' | 'cheque' | 'barter';
  amountCents: number;
  moneyAccountId?: string;
  cheque?: { chequeNo: string; bankName: string; chequeDate: string; moneyAccountId?: string };
  barter?: {
    itemId: string;
    quantityMilli: number;
    valuation: 'agreed';
    destination?: 'farm_inventory' | 'household_inventory' | 'household_expense';
    expenseCategoryId?: string;
  };
  label: string;
}

/**
 * Reusable split/cheque/barter payment builder for Sale and Purchase forms.
 * Keeps standard cash/bank flows fast while enabling multi-line mixed payments.
 */
export function InlinePaymentsEditor({
  direction,
  lines,
  onChange,
}: {
  direction: 'in' | 'out';
  lines: InlinePaymentLine[];
  onChange: (next: InlinePaymentLine[]) => void;
}) {
  const accounts = useMoneyAccounts();
  const items = useItems();
  const cats = useCategories();

  const [method, setMethod] = useState<'cash' | 'bank' | 'cheque' | 'barter'>('cash');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState<string | undefined>(undefined);
  const [chequeNo, setChequeNo] = useState('');
  const [bankName, setBankName] = useState('');
  const [chequeDate, setChequeDate] = useState(today());
  const [itemId, setItemId] = useState<string | undefined>(undefined);
  const [qty, setQty] = useState('');
  const [dest, setDest] = useState<'household_expense' | 'household_inventory' | 'farm_inventory'>('household_expense');
  const [catId, setCatId] = useState<string | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);

  const addLine = () => {
    setErr(null);
    const amtCents = safe(() => cents(amount));
    if (amtCents <= 0) return setErr('Enter a positive amount');

    if (method === 'cash' || method === 'bank') {
      const acc = accounts.data?.find((a) => a.id === accountId) ?? accounts.data?.find((a) => a.kind === method);
      if (!acc) return setErr(`Select a ${method} account`);
      onChange([
        ...lines,
        { id: uuidv7(), method, amountCents: amtCents, moneyAccountId: acc.id, label: `${method.toUpperCase()} · ${acc.name}` },
      ]);
    } else if (method === 'cheque') {
      if (!chequeNo.trim() || !bankName.trim()) return setErr('Enter cheque number and bank');
      const drawnAcc = direction === 'out' ? accounts.data?.find((a) => a.id === accountId) : undefined;
      if (direction === 'out' && !drawnAcc) return setErr('Select account cheque is drawn on');
      onChange([
        ...lines,
        {
          id: uuidv7(),
          method: 'cheque',
          amountCents: amtCents,
          cheque: {
            chequeNo: chequeNo.trim(),
            bankName: bankName.trim(),
            chequeDate: chequeDate.trim() || today(),
            ...(drawnAcc ? { moneyAccountId: drawnAcc.id } : {}),
          },
          label: `Cheque #${chequeNo.trim()} · ${bankName.trim()}`,
        },
      ]);
      setChequeNo('');
    } else {
      const it = items.data?.find((i) => i.id === itemId);
      const qMilli = safe(() => milli(qty));
      if (!it || qMilli <= 0) return setErr('Select goods item and quantity');
      if (direction === 'in' && dest === 'household_expense' && !catId) return setErr('Select household category');
      onChange([
        ...lines,
        {
          id: uuidv7(),
          method: 'barter',
          amountCents: amtCents,
          barter: {
            itemId: it.id,
            quantityMilli: qMilli,
            valuation: 'agreed',
            ...(direction === 'in' ? { destination: dest, ...(dest === 'household_expense' ? { expenseCategoryId: catId } : {}) } : {}),
          },
          label: `Goods · ${qty} ${it.unit} ${it.name}`,
        },
      ]);
      setQty('');
    }
    setAmount('');
  };

  return (
    <Card title="Split / cheque / goods payments">
      {lines.length ? (
        <View style={{ gap: 6 }}>
          {lines.map((l) => (
            <Row
              key={l.id}
              left={l.label}
              right={lkr(l.amountCents)}
              trailing={<Button small kind="ghost" title="Remove" onPress={() => onChange(lines.filter((x) => x.id !== l.id))} />}
            />
          ))}
        </View>
      ) : (
        <Muted>Add one or more cash, bank, cheque, or goods barter payment lines below.</Muted>
      )}
      <Segmented
        value={method}
        onChange={(m) => {
          setMethod(m);
          setErr(null);
        }}
        options={[
          { value: 'cash', label: 'Cash' },
          { value: 'bank', label: 'Bank' },
          { value: 'cheque', label: 'Cheque' },
          { value: 'barter', label: 'Goods' },
        ]}
      />
      <Field label={method === 'barter' ? 'Agreed value (LKR)' : 'Payment amount (LKR)'} keyboardType="decimal-pad" placeholder="0.00" value={amount} onChangeText={setAmount} />
      {method === 'cash' || method === 'bank' ? (
        <Select
          label={direction === 'in' ? 'Account' : 'Paid from'}
          value={accountId}
          onChange={setAccountId}
          options={(accounts.data ?? []).filter((a) => a.kind === method).map((a) => ({ value: a.id, label: a.name, sub: a.kind }))}
        />
      ) : null}
      {method === 'cheque' ? (
        <>
          <Field label="Cheque number" value={chequeNo} onChangeText={setChequeNo} />
          <Field label="Bank" value={bankName} onChangeText={setBankName} />
          <Field label="Cheque date" value={chequeDate} onChangeText={setChequeDate} />
          {direction === 'out' ? (
            <Select
              label="Drawn on"
              value={accountId}
              onChange={setAccountId}
              options={(accounts.data ?? []).filter((a) => a.kind === 'bank').map((a) => ({ value: a.id, label: a.name }))}
            />
          ) : null}
        </>
      ) : null}
      {method === 'barter' ? (
        <>
          <Select
            label={direction === 'in' ? 'Goods received' : 'Goods given'}
            value={itemId}
            onChange={setItemId}
            options={(items.data ?? []).map((i) => ({ value: i.id, label: i.name, sub: `${i.item_class} · ${i.unit}` }))}
          />
          <Field label="Quantity" keyboardType="decimal-pad" value={qty} onChangeText={setQty} />
          {direction === 'in' ? (
            <>
              <Segmented
                value={dest}
                onChange={setDest}
                options={[
                  { value: 'household_expense', label: 'Home use' },
                  { value: 'household_inventory', label: 'Home stock' },
                  { value: 'farm_inventory', label: 'Farm stock' },
                ]}
              />
              {dest === 'household_expense' ? (
                <Select
                  label="Household category"
                  value={catId}
                  onChange={setCatId}
                  options={(cats.data ?? []).filter((c) => c.scope === 'household').map((c) => ({ value: c.id, label: c.name }))}
                />
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
      {err ? <Muted>{err}</Muted> : null}
      <Button kind="secondary" title="Add payment line" onPress={addLine} />
    </Card>
  );
}
