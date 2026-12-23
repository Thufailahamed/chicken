import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlockoraMark } from '../../components/FlockoraLogo';
import { useColors, useIsDark } from '../../components/theme';
import {
  ActionTile, BarChart, Button, C, Card, ErrorText, F, HeroCard, IconButton, Loading, Muted, Pill, Row,
  Segmented, Stat, StatGrid, T,
} from '../../components/ui';
import { useApi, useBatches, useCages, useItems } from '../../lib/queries';
import { kg, lkr, pct, qty } from '../../lib/format';
import { today } from '../../lib/config';
import { useSync } from '../../lib/outbox';
import { useAuth } from '../../lib/auth';
import { formatDecimal } from '@farm/shared';

type Period = 'day' | 'week' | 'month' | 'year';
const rangeFor = (p: Period) => {
  const t = today();
  const d = new Date(`${t}T00:00:00Z`);
  if (p === 'week') d.setUTCDate(d.getUTCDate() - 6);
  if (p === 'month') d.setUTCDate(1);
  if (p === 'year') d.setUTCMonth(0, 1);
  return { from: p === 'day' ? t : d.toISOString().slice(0, 10), to: t };
};
const PERIOD_LABEL: Record<Period, string> = { day: "Today's sales", week: 'Sales · last 7 days', month: 'Sales this month', year: 'Sales this year' };

const greeting = () => {
  const h = new Date(Date.now() + 330 * 60_000).getUTCHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const ACTIONS = [
  ['shopping-cart', 'Buy chicks', '/forms/chick-purchase'],
  ['alert-triangle', 'Mortality', '/forms/mortality'],
  ['droplet', 'Feed', '/forms/feed'],
  ['repeat', 'Move birds', '/forms/birds'],
  ['scissors', 'Process', '/forms/processing'],
  ['download', 'Collect', '/forms/settlement?direction=in'],
  ['upload', 'Pay', '/forms/settlement?direction=out'],
  ['file-text', 'Expense', '/forms/expense?scope=household'],
] as const;

export default function Today() {
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<Period>('day');
  const { from, to } = rangeFor(period);
  const q = useApi<any>(`/v1/dashboard?from=${from}&to=${to}`);
  const items = useItems();
  const batches = useBatches();
  const cages = useCages();
  const notes = useApi<any[]>('/v1/notifications');
  const sync = useSync();
  const session = useAuth((s) => s.session);
  const c = useColors();
  const dark = useIsDark();
  const d = q.data;
  const firstName = session?.user.fullName.split(' ')[0] ?? '';

  // "Needs attention": low stock, batches due, full cages, unhoused chicks
  const attention = [
    ...(items.data ?? []).filter((i) => i.low_stock).map((i) => ({
      key: `i${i.id}`, icon: 'package' as const, title: i.name, sub: `${qty(i.quantity_milli)} ${i.unit} left`, dot: 'warn' as const, pill: 'Order', go: '/forms/stock-purchase',
    })),
    ...(batches.data ?? []).filter((b) => b.unhoused > 0).map((b) => ({
      key: `u${b.id}`, icon: 'home' as const, title: `Batch ${b.batch_no}`, sub: `${b.unhoused} chicks not housed`, dot: 'warn' as const, pill: 'House', go: '/forms/birds',
    })),
    ...(batches.data ?? []).filter((b) => b.expected_maturity_date <= to && b.remaining > 0).map((b) => ({
      key: `m${b.id}`, icon: 'calendar' as const, title: `Batch ${b.batch_no} ready`, sub: `${b.remaining} birds · due ${b.expected_maturity_date}`, dot: 'good' as const, pill: 'Sell', go: '/forms/sale',
    })),
    ...(cages.data ?? []).filter((c) => c.status === 'active' && c.occupancy >= c.capacity * 0.9).map((c) => ({
      key: `c${c.id}`, icon: 'maximize' as const, title: `${c.name} nearly full`, sub: `${c.occupancy}/${c.capacity} birds`, dot: 'danger' as const, pill: 'Move', go: '/forms/birds',
    })),
  ];

  const change = d?.sales?.changeBp as number | null | undefined;

  return (
    <ScrollView
      style={{ backgroundColor: c.bg }}
      contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, gap: 18, paddingBottom: 130 }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={q.isFetching} onRefresh={() => void q.refetch()} tintColor={c.primary} />}
    >
      <View style={s.header}>
        <FlockoraMark size={40} variant={dark ? 'dark' : 'light'} />
        <View style={{ flex: 1, gap: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 12, height: 1.5, backgroundColor: c.copper }} />
            <T v="eyebrow" color={c.copper}>{greeting()}</T>
          </View>
          <T v="h1" style={{ fontSize: 22 }}>{firstName || session?.orgName}</T>
        </View>
        <IconButton name="refresh-cw" label="Sync status" badge={sync.pending + sync.failed > 0} onPress={() => router.push('/sync')} />
        <IconButton name="bell" label="Notifications" badge={(notes.data ?? []).some((n) => !n.read_at)} onPress={() => router.push('/notifications')} />
      </View>

      <HeroCard>
        <View style={s.heroTop}>
          <View style={[s.livePill, { backgroundColor: c.mintSoft }]}>
            <View style={[s.liveDot, { backgroundColor: sync.online ? c.copper : c.danger }]} />
            <T v="caption" color={c.mint} style={{ fontFamily: F.bold }}>{sync.online ? 'Farm open' : 'Offline'}</T>
          </View>
          <T v="caption" color={c.heroMuted} style={{ fontFamily: F.semibold }} numberOfLines={1}>{session?.orgName}</T>
        </View>
        <View>
          <T v="body" color={c.heroMuted}>{PERIOD_LABEL[period]}</T>
          <T v="display" color={c.white} style={{ fontVariant: ['tabular-nums'] }}>{q.isLoading ? '—' : lkr(d?.sales?.totalCents)}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
            {change !== null && change !== undefined ? (
              <Pill tone="mint" label={`${change >= 0 ? '↗ +' : '↘ '}${formatDecimal(Math.round(change / 100), 0)}%`} />
            ) : null}
            <T v="caption" color={c.heroMuted}>
              {d ? `${d.sales.count} ${d.sales.count === 1 ? "sale" : "sales"} · avg ${lkr(d.sales.averageCents)}` : " "}
            </T>
          </View>
        </View>
        <BarChart values={(d?.sales?.series ?? []).map((x: { cents: number }) => x.cents)} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button kind="mint" title="New sale" onPress={() => router.push('/forms/sale')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button kind="dark" title="Daily log" onPress={() => router.push('/forms/mortality')} />
          </View>
        </View>
      </HeroCard>

      <Segmented
        value={period}
        onChange={setPeriod}
        options={[{ value: 'day', label: 'Today' }, { value: 'week', label: '7 days' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]}
      />

      <View style={s.tiles}>
        {ACTIONS.map(([icon, label, href]) => (
          <ActionTile key={href} icon={icon} label={label} onPress={() => router.push(href as never)} />
        ))}
      </View>

      <Card title="Needs attention" action={attention.length > 3 ? `See all ${attention.length}` : undefined} onAction={() => router.push('/farm')}>
        {attention.length === 0 ? (
          <Muted>All good — nothing running low, no full cages, no batches due.</Muted>
        ) : (
          attention.slice(0, 5).map((a) => (
            <Row key={a.key} icon={a.icon} iconTone={a.dot === 'danger' ? 'danger' : a.dot === 'good' ? 'green' : 'warn'} left={a.title} sub={a.sub} dot={a.dot}
              trailing={<Pill label={a.pill} onPress={() => router.push(a.go as never)} />} />
          ))
        )}
      </Card>

      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{(q.error as Error).message}</ErrorText> : d ? (
        <>
          <Card title="Farm" action="Open" onAction={() => router.push('/farm')}>
            <StatGrid>
              <Stat label="Chickens on farm" value={String(d.farm.currentChickens)} sub={`${d.farm.activeBatches} active batches`} />
              <Stat label="Cage occupancy" value={pct(d.farm.occupancyBp)} sub={`${d.farm.housedChickens}/${d.farm.totalCapacity} · ${d.farm.availableCapacity} free`} />
              <Stat label="Mortality" value={String(d.farm.mortality)} tone={d.farm.mortality ? 'danger' : undefined} />
              <Stat label="Feed used" value={`${qty(d.farm.feedConsumedMilli)} kg`} />
              <Stat label="Processed" value={String(d.farm.chickensProcessed)} />
              <Stat label="Dressed stock" value={kg(d.farm.dressedStockG)} />
            </StatGrid>
          </Card>
          {d.finance ? (
            <Card title="Money" action="Open" onAction={() => router.push('/accounts')}>
              <StatGrid>
                <Stat label="Cash" value={lkr(d.finance.cashCents)} />
                <Stat label="Bank" value={lkr(d.finance.bankCents)} />
                <Stat label="Buyers owe us" value={lkr(d.finance.outstandingReceivablesCents)} />
                <Stat label="We owe vendors" value={lkr(d.finance.outstandingPayablesCents)} tone={d.finance.outstandingPayablesCents ? 'danger' : undefined} />
                <Stat label="Farm expenses" value={lkr(d.finance.farmExpensesCents)} />
                <Stat label="Home expenses" value={lkr(d.finance.householdExpensesCents)} />
                <Stat
                  label="Est. farm profit"
                  value={lkr(d.finance.estimatedFarmProfitCents)}
                  tone={d.finance.estimatedFarmProfitCents < 0 ? 'danger' : 'good'}
                  sub="accrual basis"
                />
                <Stat label="Cheques in hand" value={lkr(d.finance.chequesInHandCents)} sub="not cash yet" />
              </StatGrid>
            </Card>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  livePill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.mintSoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.mint },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 16 },
});
