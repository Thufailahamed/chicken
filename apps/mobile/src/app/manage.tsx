import { Stack, router } from 'expo-router';
import { Card, Row, Screen, type IconName } from '../components/ui';
import { useAuth } from '../lib/auth';

/** Admin hub. Items are hidden when the user lacks the permission (the server enforces it anyway). */
export default function Manage() {
  const can = useAuth((s) => s.can);
  const items: [string, string, string, string, IconName][] = [
    ['Reverse a transaction', 'Correct a posted entry with a reversal', '/reverse', 'transactions.reverse', 'rotate-ccw'],
    ['Workers', 'Staff, pay and farm/home split', '/workers', 'workers.manage', 'user-check'],
    ['Users & roles', 'Who can sign in and what they can do', '/users', 'users.manage', 'shield'],
    ['Cash & bank accounts', 'Add accounts, reconcile with bank statements', '/money-accounts', 'money.manage', 'credit-card'],
    ['Recurring expenses', 'Rent, school fees, utilities…', '/recurring', 'expenses.household', 'repeat'],
    ['Business rules', 'Confirm pricing, costing and other assumptions', '/settings', 'settings.manage', 'check-square'],
    ['Shop integrations', 'API keys and external shop sync', '/integrations', 'settings.manage', 'link'],
    ['Sync status', 'Entries waiting to upload', '/sync', '', 'refresh-cw'],
  ];
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Manage' }} />
      <Card>
        {items
          .filter(([, , , p]) => !p || can(p))
          .map(([label, sub, href, , icon]) => <Row key={href} icon={icon} iconTone="green" left={label} sub={sub} onPress={() => router.push(href as never)} />)}
      </Card>
    </Screen>
  );
}
