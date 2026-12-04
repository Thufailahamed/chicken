import { Stack, router } from 'expo-router';
import { View } from 'react-native';
import { ActionTile, Card, IconButton, Loading, Muted, Pill, Row, Screen, type IconName } from '../components/ui';
import { useItems } from '../lib/queries';
import { lkr, qty } from '../lib/format';

const ICON: Record<string, IconName> = { feed: 'droplet', egg: 'circle', dressed_chicken: 'scissors', grocery: 'shopping-bag', medicine: 'plus-circle', supply: 'tool', other: 'package' };

export default function Inventory() {
  const items = useItems();
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Inventory', headerRight: () => <IconButton name="plus" onPress={() => router.push('/forms/item')} /> }} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <ActionTile icon="truck" label="Buy stock" onPress={() => router.push('/forms/stock-purchase')} />
        <ActionTile icon="log-out" label="Use stock" onPress={() => router.push('/forms/stock-use')} />
        <ActionTile icon="clipboard" label="Count" onPress={() => router.push('/forms/stock-adjust')} />
        <ActionTile icon="list" label="Movements" onPress={() => router.push('/report/stock-movements?title=Stock%20movements')} />
      </View>
      <Card title="Items">
        {items.isLoading ? <Loading /> : (items.data ?? []).length === 0 ? <Muted>No items yet.</Muted> : (items.data ?? []).map((i) => (
          <Row
            key={i.id}
            icon={ICON[i.item_class] ?? 'package'}
            iconTone={i.low_stock ? 'warn' : 'green'}
            left={i.name}
            sub={`${qty(i.quantity_milli)} ${i.unit} · value ${lkr(i.value_cents)}`}
            dot={i.low_stock ? 'warn' : undefined}
            trailing={i.low_stock ? <Pill tone="warn" label="Order" onPress={() => router.push('/forms/stock-purchase')} /> : undefined}
          />
        ))}
      </Card>
    </Screen>
  );
}
