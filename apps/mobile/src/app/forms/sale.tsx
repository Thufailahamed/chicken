import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatLkr, lineTotalPerKg, lineTotalPerUnit, parseDecimal, uuidv7 } from '@farm/shared';
import { CommissionPicker, type CommissionInputPayload } from '../../components/CommissionPicker';
import { InlinePaymentsEditor, type InlinePaymentLine } from '../../components/InlinePaymentsEditor';
import {
  Button, C, Card, ErrorText, F, Field, Icon, IconButton, KeyboardScrollView, Muted, R, Segmented, Select, Stepper, T, TicketBar, type IconName,
} from '../../components/ui';
import { useColors } from '../../components/theme';
import { useCommand } from '../../lib/useCommand';
import { useApi, useCages, useItems, useMoneyAccounts, useParties, type Item } from '../../lib/queries';
import { today } from '../../lib/config';
import { lkr } from '../../lib/format';
import { sharePdfFromApi } from '../../lib/share';

type Cat = 'live' | 'dressed_chicken' | 'egg' | 'other';
type Basis = 'per_kg' | 'per_unit';

interface Line {
  key: string;
  kind: 'live' | 'item';
  cageId?: string;
  batchId?: string;
  itemId?: string;
  title: string;
  sub: string;
  unit: string;
  max: number; // birds, or item quantity in units
  integer: boolean;
  qty: string;
  weightKg: string;
  price: string;
}

const safe = (f: () => number) => {
  try {
    return f();
  } catch {
    return 0;
  }
};
const cents = (s: string) => (s.trim() ? parseDecimal(s, 2) : 0);
const milli = (s: string) => (s.trim() ? parseDecimal(s, 3) : 0);

function lineTotal(l: Line, basis: Basis) {
  return safe(() => {
    const p = cents(l.price);
    if (basis === 'per_kg') return lineTotalPerKg(milli(l.weightKg || (l.unit === 'kg' ? l.qty : '')), p);
    return l.kind === 'live' ? Number(l.qty || 0) * p : lineTotalPerUnit(milli(l.qty), p);
  });
}

const CAT_ICON: Record<Cat, IconName> = { live: 'feather', dressed_chicken: 'scissors', egg: 'circle', other: 'package' };

/**
 * Point-of-sale style sale entry: pick a category, tap products to build a ticket, set weight/price,
 * choose the buyer and payment, then Charge. Prices default to today's reviewed daily rate.
 */
export default function SaleScreen() {
  const insets = useSafeAreaInsets();
  const c = useColors();
  const params = useLocalSearchParams<{ partyId?: string }>();
  const buyers = useParties('buyer');
  const cages = useCages();
  const items = useItems();
  const accounts = useMoneyAccounts();
  const date = today();
  const prices = useApi<any[]>(`/v1/prices?from=${date}&to=${date}`);
  const [cat, setCat] = useState<Cat>('live');
  const [basis, setBasis] = useState<Basis>('per_kg');
  const [lines, setLines] = useState<Line[]>([]);
  const [partyId, setPartyId] = useState<string | undefined>(params.partyId);
  const [pay, setPay] = useState<'paid' | 'credit' | 'split'>('paid');
  const [paid, setPaid] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [splitLines, setSplitLines] = useState<InlinePaymentLine[]>([]);
  const [discount, setDiscount] = useState('');
  const [accountId, setAccountId] = useState<string | undefined>();
  const [localError, setLocalError] = useState<string | null>(null);
  const [lastSaleId, setLastSaleId] = useState<string | null>(null);
  const [commission, setCommission] = useState<CommissionInputPayload | undefined>(undefined);
  const cmd = useCommand('sale.create', { stay: true, successMessage: (r) => `${r.refNo} · ${lkr(r.totalCents)}${r.outstandingCents ? ` · balance ${lkr(r.outstandingCents)}` : ' · paid'}` });

  const rate = (product: string) => prices.data?.find((p) => p.product_type === product);
  const liveRate = rate('live_chicken');

  const itemCat = (i: Item): Cat => (i.item_class === 'dressed_chicken' ? 'dressed_chicken' : i.item_class === 'egg' ? 'egg' : 'other');
  const products = useMemo(() => {
    if (cat === 'live')
      return (cages.data ?? []).flatMap((c) =>
        c.batches.map((b) => ({
          key: `${c.id}|${b.batchId}`, kind: 'live' as const, cageId: c.id, batchId: b.batchId, title: c.name, sub: b.batchNo,
          stock: `${b.quantity} birds`, unit: 'bird', max: b.quantity, integer: true,
          price: liveRate ? (liveRate.calculated_rate_cents / 100).toFixed(2) : '',
        })),
      );
    return (items.data ?? [])
      .filter((i) => itemCat(i) === cat && i.quantity_milli > 0)
      .map((i) => {
        const r = i.item_class === 'dressed_chicken' ? rate('dressed_chicken') : null;
        const def = r ? r.calculated_rate_cents : i.default_selling_price_cents;
        return {
          key: i.id, kind: 'item' as const, itemId: i.id, title: i.name, sub: i.unit, stock: `${i.quantity_milli / 1000} ${i.unit}`, unit: i.unit,
          max: i.quantity_milli / 1000, integer: i.unit !== 'kg', price: def ? (def / 100).toFixed(2) : '',
        };
      });
  }, [cat, cages.data, items.data, prices.data]);

  const counts: Record<Cat, number> = {
    live: (cages.data ?? []).reduce((n, c) => n + c.batches.length, 0),
    dressed_chicken: (items.data ?? []).filter((i) => itemCat(i) === 'dressed_chicken' && i.quantity_milli > 0).length,
    egg: (items.data ?? []).filter((i) => itemCat(i) === 'egg' && i.quantity_milli > 0).length,
    other: (items.data ?? []).filter((i) => itemCat(i) === 'other' && i.quantity_milli > 0).length,
  };

  const lineOf = (key: string) => lines.find((l) => l.key === key);
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const tap = (p: (typeof products)[number]) => {
    const cur = lineOf(p.key);
    if (cur) {
      if (cur.integer && Number(cur.qty) < p.max) update(p.key, { qty: String(Number(cur.qty) + 1) });
      return;
    }
    setLines((ls) => [...ls, { key: p.key, kind: p.kind, cageId: p.kind === 'live' ? p.cageId : undefined, batchId: p.kind === 'live' ? p.batchId : undefined, itemId: p.kind === 'item' ? p.itemId : undefined, title: p.title, sub: p.sub, unit: p.unit, max: p.max, integer: p.integer, qty: '1', weightKg: '', price: p.price }]);
  };
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));

  const subtotal = lines.reduce((s, l) => s + lineTotal(l, basis), 0);
  const total = Math.max(0, subtotal - safe(() => cents(discount)));
  const party = buyers.data?.find((b) => b.id === partyId);
  const units = lines.reduce((n, l) => n + (l.kind === 'live' ? Number(l.qty || 0) : 0), 0);

  async function charge() {
    setLocalError(null);
    if (!partyId) return setLocalError('Choose the buyer');
    if (!lines.length) return setLocalError('Add at least one product');
    for (const l of lines) {
      if (!Number(l.qty)) return setLocalError(`Quantity missing for ${l.title}`);
      if (basis === 'per_kg' && !l.weightKg && !(l.kind === 'item' && l.unit === 'kg')) return setLocalError(`Weight (kg) missing for ${l.title}`);
      if (!l.price) return setLocalError(`Price missing for ${l.title}`);
    }
    const acc = accounts.data?.find((a) => a.id === accountId) ?? accounts.data?.find((a) => a.kind === 'cash');
    const amountPaid = pay === 'paid' ? total : safe(() => cents(paid));
    const payments =
      pay === 'split'
        ? splitLines.map(({ label: _l, ...rest }) => rest)
        : amountPaid > 0 && acc
          ? [{ id: uuidv7(), method: acc.kind, amountCents: amountPaid, moneyAccountId: acc.id }]
          : [];
    const id = uuidv7();
    const ok = await cmd.submit({
      id,
      partyId,
      date,
      dueDate: pay !== 'paid' && dueDate.trim() ? dueDate.trim() : undefined,
      paymentTerms: pay === 'paid' ? 'immediate' : 'credit',
      discountCents: safe(() => cents(discount)),
      lines: lines.map((l) =>
        l.kind === 'live'
          ? { type: 'live_chicken' as const, cageId: l.cageId!, batchId: l.batchId!, headCount: Number(l.qty), weightG: l.weightKg ? milli(l.weightKg) : undefined, priceBasis: basis, unitPriceCents: cents(l.price), dailyPriceId: liveRate?.id }
          : { type: 'inventory' as const, itemId: l.itemId!, quantityMilli: milli(l.qty), weightG: l.weightKg ? milli(l.weightKg) : undefined, priceBasis: basis, unitPriceCents: cents(l.price) },
      ),
      payments,
      commission,
    });
    if (ok) {
      setLastSaleId(id);
      setLines([]);
      setPaid('');
      setDueDate('');
      setSplitLines([]);
      setDiscount('');
      setCommission(undefined);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          title: 'Sell',
          headerLargeTitle: false,
          headerRight: () => (lastSaleId ? <IconButton name="share" onPress={() => sharePdfFromApi(`/v1/sales/${lastSaleId}/invoice.html`)} /> : null),
        }}
      />
      <KeyboardScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 140 }}>
        <Segmented
          scroll
          value={cat}
          onChange={setCat}
          options={[
            { value: 'live', label: 'Live birds', count: counts.live },
            { value: 'dressed_chicken', label: 'Dressed', count: counts.dressed_chicken },
            { value: 'egg', label: 'Eggs', count: counts.egg },
            { value: 'other', label: 'Other', count: counts.other },
          ]}
        />

        <View style={s.grid}>
          {products.length === 0 ? (
            <Card style={{ width: '100%' }}><Muted>{cat === 'live' ? 'No birds housed in cages yet.' : 'Nothing in stock in this category.'}</Muted></Card>
          ) : (
            products.map((p) => {
              const l = lineOf(p.key);
              return (
                <Pressable key={p.key} onPress={() => tap(p)} style={({ pressed }) => [s.product, { backgroundColor: c.card }, l && { borderColor: c.accent }, pressed && { transform: [{ scale: 0.97 }] }]}>
                  <View style={[s.thumb, { backgroundColor: l ? c.accentSoft : c.field }]}>
                    <Icon name={CAT_ICON[cat]} size={20} color={l ? c.primary : c.muted} />
                    <T v="h1" color={l ? c.primary : c.text} style={{ marginTop: 4 }}>{p.stock.split(' ')[0]}</T>
                    <T v="caption" style={{ fontSize: 11 }}>{p.stock.split(' ').slice(1).join(' ')} left</T>
                    {l ? (
                      <>
                        <Pressable hitSlop={8} onPress={() => remove(p.key)} style={[s.minus, { backgroundColor: c.card }]}><Icon name="minus" size={14} /></Pressable>
                        <View style={[s.badge, { backgroundColor: c.accent }]}><T v="caption" color={c.onAccent} style={{ fontFamily: F.semibold }}>{l.qty || '0'}</T></View>
                      </>
                    ) : null}
                  </View>
                  <T v="bodyStrong" numberOfLines={1} style={{ fontSize: 14 }}>{p.title}</T>
                  <T v="caption" numberOfLines={1}>{p.sub}</T>
                  <T v="money" style={{ fontSize: 14 }} numberOfLines={1}>
                    {p.price ? formatLkr(Math.round(Number(p.price) * 100), false) : 'Set price'}
                    {p.price ? <T v="caption">{cat === 'live' || p.unit === 'kg' ? ' /kg' : ' ea'}</T> : null}
                  </T>
                </Pressable>
              );
            })
          )}
        </View>

        {lines.length ? (
          <Card title="Ticket">
            <Segmented value={basis} onChange={setBasis} options={[{ value: 'per_kg', label: 'Price per kg' }, { value: 'per_unit', label: 'Price per bird / unit' }]} />
            {lines.map((l) => (
              <View key={l.key} style={s.line}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <T v="bodyStrong">{l.title}</T>
                    <T v="caption">{l.sub} · max {l.max} {l.kind === 'live' ? 'birds' : l.unit}</T>
                  </View>
                  {l.integer ? (
                    <Stepper value={Number(l.qty || 0)} min={1} max={l.max} onChange={(n) => update(l.key, { qty: String(n) })} />
                  ) : null}
                  <T v="money" style={{ minWidth: 86, textAlign: 'right' }}>{lkr(lineTotal(l, basis))}</T>
                </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {!l.integer ? (
                    <View style={{ flex: 1 }}><Field label={`Qty (${l.unit})`} keyboardType="decimal-pad" value={l.qty} onChangeText={(t) => update(l.key, { qty: t })} /></View>
                  ) : null}
                  {basis === 'per_kg' ? (
                    <View style={{ flex: 1 }}><Field label="Weight (kg)" keyboardType="decimal-pad" placeholder="0.000" value={l.weightKg} onChangeText={(t) => update(l.key, { weightKg: t })} /></View>
                  ) : null}
                  <View style={{ flex: 1 }}><Field label={basis === 'per_kg' ? 'LKR / kg' : 'LKR each'} keyboardType="decimal-pad" placeholder="0.00" value={l.price} onChangeText={(t) => update(l.key, { price: t })} /></View>
                </View>
              </View>
            ))}
            {liveRate && cat === 'live' ? <Muted>{`Today's live rate ${lkr(liveRate.calculated_rate_cents)}/kg (${liveRate.formula}) — review before charging.`}</Muted> : null}
          </Card>
        ) : null}

        <Card title="Customer & payment">
          <Select label="Buyer" value={partyId} onChange={setPartyId} options={(buyers.data ?? []).map((b) => ({ value: b.id, label: b.name, sub: b.receivable_cents ? `owes ${lkr(b.receivable_cents)}` : undefined }))} />
          <Segmented
            value={pay}
            onChange={setPay}
            options={[
              { value: 'paid', label: 'Paid in full' },
              { value: 'credit', label: 'Credit / part paid' },
              { value: 'split', label: 'Split / cheque / goods' },
            ]}
          />
          {pay === 'credit' ? <Field label="Received now (optional)" keyboardType="decimal-pad" placeholder="0.00" value={paid} onChangeText={setPaid} /> : null}
          {pay !== 'paid' ? <Field label="Due date for reminder (optional, YYYY-MM-DD)" placeholder="YYYY-MM-DD" value={dueDate} onChangeText={setDueDate} /> : null}
          {pay !== 'split' ? (
            <Select label="Received into" value={accountId ?? accounts.data?.find((a) => a.kind === 'cash')?.id} onChange={setAccountId} options={(accounts.data ?? []).map((a) => ({ value: a.id, label: a.name, sub: a.kind }))} />
          ) : null}
          <Field label="Discount (optional)" keyboardType="decimal-pad" placeholder="0.00" value={discount} onChangeText={setDiscount} />
        </Card>
        {pay === 'split' ? <InlinePaymentsEditor direction="in" lines={splitLines} onChange={setSplitLines} /> : null}
        <CommissionPicker
          grossCents={total}
          qtyMilli={lines.reduce((s, l) => s + safe(() => (l.weightKg ? milli(l.weightKg) : l.kind === 'live' ? Number(l.qty || 0) * 1000 : milli(l.qty))), 0)}
          isSale
          onChange={setCommission}
        />
        {localError || cmd.error ? <ErrorText>{localError ?? cmd.error}</ErrorText> : null}
        {lastSaleId ? <Button kind="secondary" icon="share" title="Share last invoice (PDF)" onPress={() => sharePdfFromApi(`/v1/sales/${lastSaleId}/invoice.html`)} /> : null}
      </KeyboardScrollView>

      <View style={[s.ticketWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <TicketBar
          title={`Ticket · ${lines.length} ${lines.length === 1 ? 'item' : 'items'}`}
          sub={[party?.name, units ? `${units} ${units === 1 ? 'bird' : 'birds'}` : null].filter(Boolean).join(' · ') || 'Add products'}
          amount={lkr(total)}
          action={pay === 'paid' ? 'Charge' : 'Save'}
          busy={cmd.busy}
          onAction={() => void charge()}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  product: { width: '31.5%', backgroundColor: C.card, borderRadius: R.tile, padding: 8, gap: 3, borderWidth: 2, borderColor: 'transparent' },
  productOn: { borderColor: C.primary },
  thumb: { height: 84, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  minus: { position: 'absolute', top: 6, left: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 6, right: 6, minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  line: { gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  ticketWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, paddingTop: 8, backgroundColor: 'transparent' },
});
