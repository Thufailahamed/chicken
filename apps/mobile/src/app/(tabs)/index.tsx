import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { useColors } from '../../components/theme';
import {
  ActionTile, BarChart, Card, ErrorText, F, Icon, IconButton, Loading, Muted, PageHeader, Pill, Row,
  SegmentGauge, Segmented, Stat, StatGrid, SummaryCard, T,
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
const PERIOD_LABEL: Record<Period, string> = { day: 'Today', week: 'Last 7 days', month: 'This month', year: 'This year' };

const greeting = () => {
  const h = new Date(Date.now() + 330 * 60_000).getUTCHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const ACTIONS = [
  ['truck', 'Buy chicks', '/forms/chick-purchase'],
  ['alert-triangle', 'Mortality', '/forms/mortality'],
  ['droplet', 'Feed', '/forms/feed'],
  ['repeat', 'Move birds', '/forms/birds'],
  ['scissors', 'Process', '/forms/processing'],
  ['download', 'Collect', '/forms/settlement?direction=in'],
  ['upload', 'Pay', '/forms/settlement?direction=out'],
  ['file-text', 'Expense', '/forms/expense?scope=household'],
] as const;

export default function Today() {
  const { width } = useWindowDimensions();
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
  const series: number[] = (d?.sales?.series ?? []).map((x: { cents: number }) => x.cents);
  const dayLabel = new Date(`${today()}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <PageHeader
        title={firstName ? `${greeting()}, ${firstName}` : session?.orgName ?? 'Today'}
        left={<IconButton name="refresh-cw" label="Sync status" badge={sync.pending + sync.failed > 0} onPress={() => router.push('/sync')} />}
        right={<IconButton name="bell" label="Notifications" badge={(notes.data ?? []).some((n) => !n.read_at)} onPress={() => router.push('/notifications')} />}
      />
      <ScrollView
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.primary} />}
      >
        <SegmentGauge
          width={Math.min(width - 32, 420)}
          ratio={(d?.farm?.occupancyBp ?? 0) / 10_000}
          label={d ? `${d.farm.housedChickens} birds housed of ${d.farm.totalCapacity} capacity` : 'Loading flock size'}
        >
          <Icon name="feather" size={20} color={c.accent} />
          <T v="caption" color={sync.online ? c.text : c.danger} style={{ marginTop: 6 }}>{sync.online ? dayLabel : `Offline · ${dayLabel}`}</T>
          <T v="title" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontVariant: ['tabular-nums'] }}>{d ? `${d.farm.housedChickens} birds` : '—'}</T>
          <T v="caption" color={c.primary} style={{ fontFamily: F.medium }}>{d ? `Capacity ${d.farm.totalCapacity}` : ' '}</T>
        </SegmentGauge>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/forms/mortality')}
          style={({ pressed }) => [s.logBar, { backgroundColor: c.sunken }, pressed && { transform: [{ scale: 0.985 }] }]}
        >
          <Icon name="plus" size={20} />
          <T v="bodyStrong">Daily log</T>
        </Pressable>

        <Segmented
          value={period}
          onChange={setPeriod}
          options={[{ value: 'day', label: 'Today' }, { value: 'week', label: '7 days' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]}
        />

        <SummaryCard
          icon="shopping-cart"
          title="Sales"
          sub={PERIOD_LABEL[period]}
          value={d ? lkr(d.sales.totalCents) : '—'}
          note={change !== null && change !== undefined ? `${change >= 0 ? '+' : ''}${formatDecimal(Math.round(change / 100), 0)}% vs before` : undefined}
          noteTone={(change ?? 0) < 0 ? 'danger' : 'good'}
          metrics={[
            { label: 'Orders', value: d ? String(d.sales.count) : '—' },
            { label: 'Average', value: d ? lkr(d.sales.averageCents) : '—' },
          ]}
          onPress={() => router.push('/report/sales?title=Sales')}
        >
          {series.some((v) => v > 0) ? <BarChart values={series} /> : null}
        </SummaryCard>

        <View style={s.tiles}>
          {ACTIONS.map(([icon, label, href]) => (
            <ActionTile key={href} icon={icon} label={label} onPress={() => router.push(href as never)} />
          ))}
        </View>

        <Card title="Needs attention" count={attention.length} action={attention.length > 3 ? 'See all' : undefined} onAction={() => router.push('/farm')}>
          {attention.length === 0 ? (
            <Muted>All good. Nothing running low, no full cages, no batches due.</Muted>
          ) : (
            attention.slice(0, 5).map((a) => (
              <Row key={a.key} icon={a.icon} iconTone={a.dot === 'danger' ? 'danger' : a.dot === 'good' ? 'green' : 'warn'} left={a.title} sub={a.sub}
                trailing={<Pill tone="green" label={a.pill} onPress={() => router.push(a.go as never)} />} />
            ))
          )}
        </Card>

      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{(q.error as Error).message}</ErrorText> : d ? (
        <>
          <Card title="Farm" action="Open" onAction={() => router.push('/farm')}>
            <StatGrid>
              <Stat label="Chickens on farm" value={String(d.farm.currentChickens)} sub={`${d.farm.activeBatches} active ${d.farm.activeBatches === 1 ? 'batch' : 'batches'}`} />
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
    </View>
  );
}

const s = StyleSheet.create({
  scroll: { paddingHorizontal: 16, paddingTop: 8, gap: 12, paddingBottom: 60 },
  logBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15, borderRadius: 22, marginTop: 8 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14, marginVertical: 6 },
});
