import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ActionTile, C, Card, F, IconButton, Loading, Muted, Pill, R, Row, Screen, T } from '../../components/ui';
import { useBatches, useCages } from '../../lib/queries';
import { today } from '../../lib/config';

const ACTIONS = [
  ['alert-triangle', 'Mortality', '/forms/mortality'],
  ['droplet', 'Feed', '/forms/feed'],
  ['repeat', 'House / move', '/forms/birds'],
  ['scissors', 'Process', '/forms/processing'],
  ['shopping-cart', 'Buy chicks', '/forms/chick-purchase'],
  ['tag', 'Daily price', '/forms/price'],
  ['plus-square', 'New cage', '/forms/cage'],
  ['bar-chart-2', 'Batch report', '/report/batch-performance?title=Batch%20performance'],
] as const;

export default function Farm() {
  const cages = useCages();
  const batches = useBatches();
  const totalCap = (cages.data ?? []).filter((c) => c.status !== 'inactive').reduce((s, c) => s + c.capacity, 0);
  const occ = (cages.data ?? []).reduce((s, c) => s + c.occupancy, 0);
  return (
    <Screen title="Farm" right={<IconButton name="plus" onPress={() => router.push('/forms/chick-purchase')} />}>
      <View style={s.summary}>
        <View style={{ flex: 1 }}>
          <T v="caption" color={C.heroMuted}>Birds housed</T>
          <T v="title" color={C.white}>{occ}<T v="h2" color={C.heroMuted}> / {totalCap}</T></T>
        </View>
        <View style={s.meterWrap}>
          <View style={[s.meter, { width: `${totalCap ? Math.min(100, (occ / totalCap) * 100) : 0}%` }]} />
        </View>
        <T v="caption" color={C.mint} style={{ fontFamily: F.bold }}>{totalCap ? Math.round((occ / totalCap) * 100) : 0}% full</T>
      </View>

      <View style={s.tiles}>
        {ACTIONS.map(([icon, label, href]) => <ActionTile key={href} icon={icon} label={label} onPress={() => router.push(href as never)} />)}
      </View>

      <Card title="Cages">
        {cages.isLoading ? <Loading /> : (cages.data ?? []).map((c) => {
          const ratio = c.capacity ? c.occupancy / c.capacity : 0;
          return (
            <View key={c.id}>
              <Row
                icon="grid"
                iconTone={c.status === 'active' ? 'green' : c.status === 'maintenance' ? 'warn' : 'neutral'}
                left={c.name}
                sub={c.batches.length ? c.batches.map((b) => `${b.batchNo}: ${b.quantity}`).join(' · ') : c.status === 'active' ? 'Empty' : c.status}
                trailing={<Pill tone={ratio >= 0.9 ? 'danger' : ratio > 0 ? 'green' : 'neutral'} label={`${c.occupancy}/${c.capacity}`} />}
                onPress={() => router.push(`/forms/cage?id=${c.id}`)}
              />
            </View>
          );
        })}
      </Card>

      <Card title="Active batches">
        {batches.isLoading ? <Loading /> : (batches.data ?? []).length === 0 ? <Muted>No active batches. Buy chicks to start one.</Muted> : (batches.data ?? []).map((b) => {
          const due = b.expected_maturity_date <= today();
          return (
            <Row
              key={b.id}
              icon="layers"
              iconTone={due ? 'green' : 'neutral'}
              left={`${b.batch_no}${b.vendor_name ? ` · ${b.vendor_name}` : ''}`}
              sub={`${due ? 'Ready' : 'Matures'} ${b.expected_maturity_date}${b.unhoused ? ` · ${b.unhoused} not housed` : ''}`}
              dot={b.unhoused ? 'warn' : due ? 'good' : undefined}
              trailing={<T v="money">{b.remaining}<T v="caption">/{b.initial_quantity}</T></T>}
              onPress={() => router.push(`/batch/${b.id}`)}
            />
          );
        })}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  summary: { backgroundColor: C.hero, borderRadius: 24, padding: 18, gap: 10 },
  meterWrap: { height: 10, borderRadius: R.pill, backgroundColor: C.heroLine, overflow: 'hidden' },
  meter: { height: 10, borderRadius: R.pill, backgroundColor: C.mint },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 16 },
});
