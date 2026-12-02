import { router } from 'expo-router';
import { Alert } from 'react-native';
import { Card, Row, Screen, type IconName } from '../../components/ui';
import { useAuth } from '../../lib/auth';

const GROUPS: [string, [IconName, string, string, string, string?][]][] = [
  ['Business', [
    ['users', 'Buyers & vendors', 'Balances, ledgers, statements', '/parties', 'parties.read'],
    ['package', 'Inventory', 'Feed, eggs, dressed chicken, supplies', '/inventory', 'inventory.read'],
    ['user-check', 'Workers', 'Pay and farm/home split', '/workers', 'workers.manage'],
  ]],
  ['Insights', [
    ['pie-chart', 'Reports', 'Profit, cash flow, batches, household', '/reports'],
    ['bell', 'Reminders', 'Maturity, low stock, cheques', '/notifications'],
  ]],
  ['Settings', [
    ['sliders', 'Manage', 'Users, accounts, recurring, corrections', '/manage'],
    ['check-square', 'Business rules', 'Confirm pricing and costing rules', '/settings', 'settings.manage'],
    ['refresh-cw', 'Sync status', 'Entries waiting to upload', '/sync'],
  ]],
];

export default function More() {
  const can = useAuth((s) => s.can);
  const signOut = useAuth((s) => s.signOut);
  return (
    <Screen title="More">
      {GROUPS.map(([title, rows]) => (
        <Card key={title} title={title}>
          {rows
            .filter((r) => !r[4] || can(r[4]))
            .map(([icon, label, sub, href]) => (
              <Row key={href} icon={icon} iconTone="green" left={label} sub={sub} onPress={() => router.push(href as never)} />
            ))}
        </Card>
      ))}
      <Card>
        <Row icon="log-out" iconTone="danger" left="Sign out" onPress={() => Alert.alert('Sign out?', 'Unsynced entries stay on this phone.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => void signOut() }])} />
      </Card>
    </Screen>
  );
}
