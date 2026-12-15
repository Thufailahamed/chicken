import { Stack, router } from 'expo-router';
import { Card, Row, Screen, type IconName } from '../components/ui';

const GROUPS: [string, [string, string][]][] = [
  ['Financial', [['profit-loss', 'Profit & loss (accrual)'], ['cash-flow', 'Cash flow (actual money)'], ['balance-sheet', 'Balance sheet'], ['trial-balance', 'Trial balance'], ['receivables', 'Buyer receivables'], ['payables', 'Vendor payables'], ['settlements', 'Payments & collections'], ['barter', 'Barter transactions'], ['commissions', 'Commissions & brokers'], ['combined', 'Farm + home combined']]],
  ['Farm', [['batch-performance', 'Batch performance'], ['cage-occupancy', 'Cage occupancy'], ['mortality', 'Mortality'], ['feed', 'Feed consumption'], ['processing', 'Processing & yield'], ['sales', 'Sales'], ['purchases', 'Purchases']]],
  ['Inventory', [['inventory-valuation', 'Inventory valuation'], ['stock-movements', 'Stock movements']]],
  ['Household', [['household', 'Household expenses by category'], ['salaries', 'Salaries by cost centre']]],
];

const ICONS: Record<string, IconName> = { Financial: 'trending-up', Farm: 'feather', Inventory: 'package', Household: 'home' };

export default function Reports() {
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Reports' }} />
      {GROUPS.map(([g, items]) => (
        <Card key={g} title={g}>
          {items.map(([k, label]) => <Row key={k} icon={ICONS[g]} iconTone="green" left={label} onPress={() => router.push(`/report/${k}?title=${encodeURIComponent(label)}`)} />)}
        </Card>
      ))}
      <Card title="Other">
        <Row icon="sliders" left="Manage" sub="Workers, users, accounts, recurring, corrections" onPress={() => router.push('/manage')} />
        <Row icon="refresh-cw" left="Sync status" onPress={() => router.push('/sync')} />
        <Row icon="check-square" left="Business rules to confirm" onPress={() => router.push('/settings')} />
      </Card>
    </Screen>
  );
}
