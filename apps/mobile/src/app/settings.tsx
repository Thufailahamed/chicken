import { Stack } from 'expo-router';
import { Alert } from 'react-native';
import { SETTINGS } from '@farm/shared';
import { Button, Card, Loading, Muted, Row, Screen } from '../components/ui';
import { useApi } from '../lib/queries';
import { useCommand } from '../lib/useCommand';
import { useAuth } from '../lib/auth';

/** Owner confirms or changes the business-rule assumptions (brief §29). */
export default function Settings() {
  const q = useApi<{ key: string; value: unknown; needs_confirmation: number }[]>('/v1/settings');
  const { submit } = useCommand('settings.update', { stay: true });
  const signOut = useAuth((s) => s.signOut);
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Business rules' }} />
      {q.isLoading ? <Loading /> : (q.data ?? []).map((s) => {
        const def = (SETTINGS as Record<string, { question: string; options?: readonly unknown[] }>)[s.key];
        return (
          <Card key={s.key} title={s.key}>
            <Muted>{def?.question ?? ''}</Muted>
            <Row left={`Current: ${JSON.stringify(s.value)}`} right={s.needs_confirmation ? 'needs confirmation' : 'confirmed'} />
            {s.needs_confirmation ? <Button kind="secondary" title="Confirm current value" onPress={() => void submit({ key: s.key, value: s.value, confirm: true }).then(() => q.refetch())} /> : null}
            {def?.options ? (
              <Button
                kind="secondary"
                title="Change…"
                onPress={() =>
                  Alert.alert(s.key, 'Choose', [
                    ...def.options!.map((o) => ({ text: String(o), onPress: () => void submit({ key: s.key, value: o, confirm: true }).then(() => q.refetch()) })),
                    { text: 'Cancel', style: 'cancel' as const },
                  ])
                }
              />
            ) : typeof s.value === 'boolean' ? (
              <Button kind="secondary" title={`Set to ${!s.value}`} onPress={() => void submit({ key: s.key, value: !s.value, confirm: true }).then(() => q.refetch())} />
            ) : null}
          </Card>
        );
      })}
      <Button kind="danger" title="Sign out" onPress={() => void signOut()} />
    </Screen>
  );
}
