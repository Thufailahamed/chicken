import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ActionTile, Card, EmptyState, F, IconButton, Loading, Pill, R, Row, Screen, StatBand, T } from '../../components/ui';
import { useColors } from '../../components/theme';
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
  const c = useColors();
  const cages = useCages();
  const batches = useBatches();
  const totalCap = (cages.data ?? []).filter((x) => x.status !== 'inactive').reduce((s, x) => s + x.capacity, 0);
  const occ = (cages.data ?? []).reduce((s, x) => s + x.occupancy, 0);
  const pctFull = totalCap ? Math.round((occ / totalCap) * 100) : 0;
  return (
    <Screen title="Farm" subtitle="Flock & Cages" right={<IconButton name="plus" onPress={() => router.push('/forms/chick-purchase')} />}>
      <StatBand
        items={[
          { label: 'Housed', value: occ },
          { label: 'Capacity', value: totalCap },
          { label: 'Occupancy', value: `${pctFull}%`, accent: pctFull >= 85 },
          { label: 'Batches', value: (batches.data ?? []).length },
        ]}
      />
      <View style={[s.meterWrap, { backgroundColor: c.line }]}>
        <View style={[s.meter, { backgroundColor: pctFull >= 90 ? c.danger : c.copper, width: `${totalCap ? Math.min(100, (occ / totalCap) * 100) : 0}%` }]} />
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
        {batches.isLoading ? <Loading /> : (batches.data ?? []).length === 0 ? (
          <EmptyState icon="layers" title="No active batches" body="Record a chick purchase to start tracking a batch." actionLabel="Buy chicks" onAction={() => router.push('/forms/chick-purchase')} />
        ) : (batches.data ?? []).map((b) => {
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
  meterWrap: { height: 6, borderRadius: R.pill, overflow: 'hidden', marginTop: -6 },
  meter: { height: 6, borderRadius: R.pill },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 16 },
});
