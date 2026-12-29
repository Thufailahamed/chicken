import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActionTile, CapsuleMeter, Card, EmptyState, IconButton, Loading, Row, Screen, SectionHeader, SummaryCard, T } from '../../components/ui';
import { useColors } from '../../components/theme';
import { useBatches, useCages } from '../../lib/queries';
import { today } from '../../lib/config';

const ACTIONS = [
  ['alert-triangle', 'Mortality', '/forms/mortality'],
  ['droplet', 'Feed', '/forms/feed'],
  ['repeat', 'House / move', '/forms/birds'],
  ['scissors', 'Process', '/forms/processing'],
  ['truck', 'Buy chicks', '/forms/chick-purchase'],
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
    <Screen
      title="Farm"
      left={<IconButton name="tag" label="Daily price" onPress={() => router.push('/forms/price')} />}
      right={<IconButton name="plus" label="Buy chicks" onPress={() => router.push('/forms/chick-purchase')} />}
    >
      <SummaryCard
        icon="feather"
        title="Flock"
        sub={`${(batches.data ?? []).length} active ${(batches.data ?? []).length === 1 ? 'batch' : 'batches'}`}
        value={`${occ} birds`}
        note={`${pctFull}% of capacity`}
        noteTone={pctFull >= 90 ? 'danger' : 'good'}
        metrics={[
          { label: 'Capacity', value: String(totalCap) },
          { label: 'Free space', value: String(Math.max(0, totalCap - occ)) },
          { label: 'Cages', value: String((cages.data ?? []).length) },
        ]}
      />

      <View style={s.tiles}>
        {ACTIONS.map(([icon, label, href]) => <ActionTile key={href} icon={icon} label={label} onPress={() => router.push(href as never)} />)}
      </View>

      <SectionHeader title="Cages" count={(cages.data ?? []).length} action="New cage" onAction={() => router.push('/forms/cage')} />
      {cages.isLoading ? <Loading /> : (
        <View style={s.cages}>
          {(cages.data ?? []).map((cage) => {
            const ratio = cage.capacity ? cage.occupancy / cage.capacity : 0;
            return (
              <Pressable
                key={cage.id}
                accessibilityRole="button"
                accessibilityLabel={`${cage.name}, ${cage.occupancy} of ${cage.capacity} birds`}
                onPress={() => router.push(`/forms/cage?id=${cage.id}`)}
                style={({ pressed }) => [s.cage, { backgroundColor: c.card }, pressed && { transform: [{ scale: 0.98 }] }]}
              >
                <View style={{ gap: 2 }}>
                  <T v="bodyStrong" numberOfLines={1}>{cage.name}</T>
                  <T v="caption" numberOfLines={1}>
                    {cage.batches.length ? cage.batches.map((b) => b.batchNo).join(', ') : cage.status === 'active' ? 'Empty' : cage.status}
                  </T>
                </View>
                <T v="title" numberOfLines={1} adjustsFontSizeToFit>{cage.occupancy}<T v="caption">{` / ${cage.capacity}`}</T></T>
                <CapsuleMeter ratio={ratio} tone={ratio >= 0.9 ? 'danger' : 'good'} />
              </Pressable>
            );
          })}
        </View>
      )}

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
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14, marginVertical: 6 },
  cages: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  cage: { flexBasis: '46%', flexGrow: 1, maxWidth: '48.4%', borderRadius: 26, padding: 18, gap: 14 },
});
