import { useEffect, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { uuidv7 } from '@farm/shared';
import { Button, ErrorText, Field, Screen, Segmented } from '../../components/ui';
import { useApi } from '../../lib/queries';
import { useCommand } from '../../lib/useCommand';
import { cents } from '../../lib/schemas';

export default function CommissionAgentForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = !!id;
  const existing = useApi<any>(id ? `/v1/commission-agents/${id}` : null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [method, setMethod] = useState<'fixed_tx' | 'fixed_unit' | 'percent' | 'manual'>('fixed_tx');
  const [rate, setRate] = useState('');
  const [payer, setPayer] = useState<'seller' | 'buyer' | 'shared' | 'third_party'>('seller');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  useEffect(() => {
    const a = existing.data?.agent;
    if (!a) return;
    setName(a.name ?? '');
    setPhone(a.phone ?? '');
    setAddress(a.address ?? '');
    setNotes(a.notes ?? '');
    setMethod(a.default_calc_method ?? 'fixed_tx');
    setPayer(a.default_payer ?? 'seller');
    setStatus(a.status ?? 'active');
    if (a.default_calc_method === 'percent') setRate(a.default_rate_bp ? String(a.default_rate_bp / 100) : '');
    else setRate(a.default_rate_cents ? String(a.default_rate_cents / 100) : '');
  }, [existing.data]);

  const createCmd = useCommand('commission.agent.create');
  const updateCmd = useCommand('commission.agent.update');
  const cmd = isEdit ? updateCmd : createCmd;

  const save = () => {
    const val = rate.trim() ? cents(rate) : 0;
    const payload = {
      name: name.trim(),
      phone: phone.trim() || null,
      address: address.trim() || null,
      notes: notes.trim() || null,
      defaultCalcMethod: method,
      defaultRateCents: method === 'fixed_tx' || method === 'fixed_unit' ? val : 0,
      defaultRateBp: method === 'percent' ? val : 0,
      defaultPayer: payer,
    };
    if (isEdit) return updateCmd.submit({ id: id!, ...payload, status });
    return createCmd.submit({ id: uuidv7(), ...payload });
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: isEdit ? 'Edit commission agent' : 'New commission agent' }} />
      <Field label="Agent / broker name" value={name} onChangeText={setName} placeholder="Kamal Perera" />
      <Field label="Phone" keyboardType="phone-pad" value={phone} onChangeText={setPhone} placeholder="+9477..." />
      <Field label="Address (optional)" value={address} onChangeText={setAddress} />
      <Segmented
        scroll
        value={method}
        onChange={setMethod}
        options={[
          { value: 'fixed_tx', label: 'Fixed' },
          { value: 'fixed_unit', label: 'Per unit/kg' },
          { value: 'percent', label: '%' },
          { value: 'manual', label: 'Manual' },
        ]}
      />
      {method !== 'manual' ? (
        <Field
          label={method === 'percent' ? 'Default rate (%)' : 'Default rate (LKR)'}
          keyboardType="decimal-pad"
          value={rate}
          onChangeText={setRate}
          placeholder={method === 'percent' ? '2.5' : '50.00'}
        />
      ) : null}
      <Segmented
        scroll
        value={payer}
        onChange={setPayer}
        options={[
          { value: 'seller', label: 'Seller pays' },
          { value: 'buyer', label: 'Buyer pays' },
          { value: 'shared', label: 'Shared' },
          { value: 'third_party', label: '3rd party' },
        ]}
      />
      {isEdit ? (
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
          ]}
        />
      ) : null}
      <Field label="Notes (optional)" value={notes} onChangeText={setNotes} />
      {cmd.error ? <ErrorText>{cmd.error}</ErrorText> : null}
      <Button title="Save agent" busy={cmd.busy} disabled={!name.trim()} onPress={() => void save()} />
    </Screen>
  );
}
