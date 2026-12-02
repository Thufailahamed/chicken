import { useCallback, useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { Button, Card, Muted, Row, Screen } from '../components/ui';
import { discardFailed, flush, listOutbox, retryFailed, useSync, type OutboxRow } from '../lib/outbox';

export default function SyncScreen() {
  const sync = useSync();
  const [rows, setRows] = useState<OutboxRow[]>([]);
  const load = useCallback(() => listOutbox().then(setRows), []);
  useEffect(() => void load(), [load, sync.pending, sync.failed, sync.syncing]);
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Sync' }} />
      <Card title={sync.online ? 'Online' : 'Offline'}>
        <Muted>{`${sync.pending} pending · ${sync.failed} failed · last sync ${sync.lastSyncAt ?? 'never'}`}</Muted>
        <Button title="Sync now" busy={sync.syncing} onPress={() => void flush().then(load)} />
      </Card>
      <Card title="Recent entries">
        {rows.map((r) => (
          <Row
            key={r.key}
            left={`${r.name} · ${r.status}`}
            sub={`${new Date(r.created_at).toLocaleString()}${r.error ? '\n' + r.error : ''}`}
            onPress={r.status === 'failed' ? () => void retryFailed(r.key).then(load) : undefined}
            right={r.status === 'failed' ? 'retry' : undefined}
          />
        ))}
      </Card>
      {rows.some((r) => r.status === 'failed') ? (
        <Button kind="danger" title="Discard failed entries" onPress={() => void Promise.all(rows.filter((r) => r.status === 'failed').map((r) => discardFailed(r.key))).then(load)} />
      ) : null}
    </Screen>
  );
}
