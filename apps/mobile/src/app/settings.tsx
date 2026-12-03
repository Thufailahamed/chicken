import { Stack } from 'expo-router';
import { Alert } from 'react-native';
import { SETTINGS } from '@farm/shared';
import { Button, Card, Loading, Muted, Row, Screen } from '../components/ui';
import { useT } from '../lib/i18n';
import { useApi } from '../lib/queries';
import { useCommand } from '../lib/useCommand';
import { useAuth } from '../lib/auth';

/** Owner confirms or changes the business-rule assumptions (brief §29). */
export default function Settings() {
  const t = useT();
  const q = useApi<{ key: string; value: unknown; needs_confirmation: number }[]>('/v1/settings');
  const { submit, busy } = useCommand('settings.update', { stay: true });
  const signOut = useAuth((s) => s.signOut);
  const rows = q.data ?? [];
  const pending = rows.filter((r) => r.needs_confirmation);

  const confirmAll = async () => {
    for (const r of pending) await submit({ key: r.key, value: r.value, confirm: true });
    await q.refetch();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t('rules.title') }} />
      {!q.isLoading ? (
        <Card title="Confirmation status">
          <Row
            left={pending.length ? `${pending.length} rules need confirmation` : 'All business rules confirmed'}
            right={pending.length ? 'Pending' : 'OK'}
          />
          {pending.length ? (
            <Button
              kind="secondary"
              title={`Confirm all ${pending.length} defaults`}
              busy={busy}
              onPress={() =>
                Alert.alert('Confirm all defaults?', 'You can still change any rule later; changes apply to new transactions only.', [
                  { text: t('common.cancel'), style: 'cancel' },
                  { text: 'Confirm all', onPress: () => void confirmAll() },
                ])
              }
            />
          ) : null}
        </Card>
      ) : null}
      {q.isLoading ? <Loading /> : rows.map((s) => {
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
                    { text: t('common.cancel'), style: 'cancel' as const },
                  ])
                }
              />
            ) : typeof s.value === 'boolean' ? (
              <Button kind="secondary" title={`Set to ${!s.value}`} onPress={() => void submit({ key: s.key, value: !s.value, confirm: true }).then(() => q.refetch())} />
            ) : null}
          </Card>
        );
      })}
      <Button kind="danger" title={t('more.signOut')} onPress={() => void signOut()} />
    </Screen>
  );
}
