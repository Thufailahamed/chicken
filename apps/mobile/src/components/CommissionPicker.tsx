import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { mulDivRound, parseDecimal, type CommandPayload } from '@farm/shared';
import { Card, Field, Muted, Row, Segmented, Select, Toggle } from './ui';
import { useCommissionAgents, useParties } from '../lib/queries';
import { lkr } from '../lib/format';

export type CommissionInputPayload = CommandPayload<'sale.create'>['commission'];

const safeInt = (s: string, scale: number) => {
  try {
    return s.trim() ? parseDecimal(s, scale) : 0;
  } catch {
    return 0;
  }
};

export function CommissionPicker({
  grossCents,
  qtyMilli,
  isSale,
  onChange,
}: {
  grossCents: number;
  qtyMilli: number;
  isSale: boolean;
  onChange: (c: CommissionInputPayload | undefined) => void;
}) {
  const agents = useCommissionAgents();
  const parties = useParties();
  const [enabled, setEnabled] = useState(false);
  const [agentId, setAgentId] = useState('');
  const [calcMethod, setCalcMethod] = useState<'fixed_tx' | 'fixed_unit' | 'percent' | 'manual'>('fixed_tx');
  const [rateStr, setRateStr] = useState('');
  const [overrideStr, setOverrideStr] = useState('');
  const [payer, setPayer] = useState<'seller' | 'buyer' | 'shared' | 'third_party'>('seller');
  const [sellerShareStr, setSellerShareStr] = useState('');
  const [thirdPartyId, setThirdPartyId] = useState('');

  const activeAgents = (agents.data ?? []).filter((a) => a.status === 'active');

  const selectAgent = (id: string) => {
    setAgentId(id);
    const a = activeAgents.find((x) => x.id === id);
    if (!a) return;
    setCalcMethod(a.default_calc_method);
    setPayer(a.default_payer);
    if (a.default_calc_method === 'percent') setRateStr(a.default_rate_bp ? String(a.default_rate_bp / 100) : '');
    else setRateStr(a.default_rate_cents ? String(a.default_rate_cents / 100) : '');
  };

  const computedCents = (() => {
    const ov = safeInt(overrideStr, 2);
    if (ov > 0) return ov;
    if (calcMethod === 'fixed_tx' || calcMethod === 'manual') return safeInt(rateStr, 2);
    if (calcMethod === 'fixed_unit') return qtyMilli > 0 ? mulDivRound(qtyMilli, safeInt(rateStr, 2), 1000) : 0;
    const bp = safeInt(rateStr, 2); // e.g. "2.5" -> 250 bp
    return grossCents > 0 ? mulDivRound(grossCents, bp, 10000) : 0;
  })();

  const sellerShare = payer === 'seller' ? computedCents : payer === 'shared' ? (safeInt(sellerShareStr, 2) || Math.floor(computedCents / 2)) : 0;
  const buyerShare = payer === 'buyer' ? computedCents : payer === 'shared' ? Math.max(0, computedCents - sellerShare) : 0;

  useEffect(() => {
    if (!enabled || !agentId || computedCents <= 0) {
      onChange(undefined);
      return;
    }
    const ov = safeInt(overrideStr, 2);
    onChange({
      agentId,
      calcMethod,
      rateCents: calcMethod === 'fixed_tx' || calcMethod === 'fixed_unit' ? safeInt(rateStr, 2) : undefined,
      rateBp: calcMethod === 'percent' ? safeInt(rateStr, 2) : undefined,
      quantityMilli: qtyMilli > 0 ? qtyMilli : undefined,
      commissionCents: ov > 0 ? ov : computedCents,
      isOverride: ov > 0,
      payer,
      sellerShareCents: payer === 'shared' ? sellerShare : undefined,
      buyerShareCents: payer === 'shared' ? buyerShare : undefined,
      thirdPartyId: payer === 'third_party' && thirdPartyId ? thirdPartyId : undefined,
    });
  }, [enabled, agentId, calcMethod, rateStr, overrideStr, payer, sellerShareStr, thirdPartyId, computedCents, qtyMilli, sellerShare, buyerShare, onChange]);

  return (
    <Card title="Broker / Commission (optional)">
      <Toggle label="Use commission agent" sub="Record broker commission separately from product price" value={enabled} onChange={setEnabled} />
      {enabled ? (
        <View style={{ gap: 10 }}>
          <Select
            label="Commission agent"
            value={agentId}
            onChange={selectAgent}
            options={activeAgents.map((a) => ({ value: a.id, label: a.name, sub: a.phone ?? a.default_calc_method }))}
          />
          <Segmented
            scroll
            value={calcMethod}
            onChange={setCalcMethod}
            options={[
              { value: 'fixed_tx', label: 'Fixed' },
              { value: 'fixed_unit', label: 'Per unit/kg' },
              { value: 'percent', label: '%' },
              { value: 'manual', label: 'Manual' },
            ]}
          />
          <Field
            label={calcMethod === 'percent' ? 'Commission (%)' : calcMethod === 'fixed_unit' ? 'Rate per unit/kg (LKR)' : 'Commission amount (LKR)'}
            keyboardType="decimal-pad"
            value={rateStr}
            onChangeText={setRateStr}
            placeholder={calcMethod === 'percent' ? '2.5' : '50.00'}
          />
          {calcMethod !== 'manual' ? (
            <Field
              label="Override amount (LKR, optional)"
              keyboardType="decimal-pad"
              value={overrideStr}
              onChangeText={setOverrideStr}
              placeholder="Leave blank to use formula"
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
          {payer === 'shared' ? (
            <Field
              label="Seller's share (LKR, rest to buyer)"
              keyboardType="decimal-pad"
              value={sellerShareStr}
              onChangeText={setSellerShareStr}
              placeholder={String((computedCents / 200).toFixed(2))}
            />
          ) : null}
          {payer === 'third_party' ? (
            <Select
              label="Paying party"
              value={thirdPartyId}
              onChange={setThirdPartyId}
              options={(parties.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
            />
          ) : null}
          {computedCents > 0 ? (
            <View style={{ gap: 2 }}>
              <Row left="Gross transaction" right={lkr(grossCents)} />
              <Row left="Commission" right={lkr(computedCents)} />
              {isSale ? (
                <>
                  <Row left="Farm net proceeds" right={lkr(grossCents - sellerShare)} />
                  <Row left="Buyer payable" right={lkr(grossCents + buyerShare)} />
                </>
              ) : (
                <Muted>{`Vendor payable adjustment: -${lkr(sellerShare)} · Farm expense: ${lkr(buyerShare)}`}</Muted>
              )}
            </View>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}
