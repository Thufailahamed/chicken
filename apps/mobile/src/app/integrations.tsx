import { useState } from 'react';
import { Stack } from 'expo-router';
import { Alert } from 'react-native';
import { uuidv7 } from '@farm/shared';
import { Button, Card, ErrorText, Field, Loading, Muted, Row, Screen, Select, T } from '../components/ui';
import { useApi, useBusinessUnits } from '../lib/queries';
import { useCommand } from '../lib/useCommand';

export default function Integrations() {
  const q = useApi<any[]>('/v1/integrations');
  const bus = useBusinessUnits();
  const [name, setName] = useState('');
  const [buId, setBuId] = useState('');
  const [latestKey, setLatestKey] = useState<string | null>(null);
  const createCmd = useCommand('integration.create', {
    stay: true,
    successMessage: (r) => {
      if (r?.apiKey) setLatestKey(r.apiKey);
      return 'Integration created';
    },
  });
  const updateCmd = useCommand('integration.update', {
    stay: true,
    successMessage: (r) => {
      if (r?.apiKey) setLatestKey(r.apiKey);
      return 'Integration updated';
    },
  });

  const create = async () => {
    if (!name.trim() || !buId) return;
    await createCmd.submit({ id: uuidv7(), kind: 'shop', name: name.trim(), businessUnitId: buId });
    setName('');
    await q.refetch();
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Shop integrations' }} />
      {latestKey ? (
        <Card title="Copy your API key (shown once)">
          <T selectable>{latestKey}</T>
          <Muted>Use header X-API-Key for GET /v1/integrations/shop/products and POST /v1/integrations/shop/sales.</Muted>
        </Card>
      ) : null}
      <Card title="Add shop integration">
        <Field label="Integration name" value={name} onChangeText={setName} placeholder="Town Chicken Shop" />
        <Select
          label="Business unit"
          value={buId}
          onChange={setBuId}
          options={(bus.data ?? []).map((b) => ({ value: b.id, label: `${b.name} (${b.kind})` }))}
        />
        {createCmd.error ? <ErrorText>{createCmd.error}</ErrorText> : null}
        <Button title="Create API key" busy={createCmd.busy} onPress={() => void create()} />
      </Card>
      <Card title="Configured integrations">
        {q.isLoading ? <Loading /> : (q.data ?? []).length === 0 ? (
          <Muted>No external integrations configured yet.</Muted>
        ) : (
          (q.data ?? []).map((i) => (
            <Row
              key={i.id}
              left={i.name}
              sub={`${i.business_unit_name ?? 'All units'} · ${i.synced_count} synced · ${i.status}`}
              right="Manage"
              onPress={() =>
                Alert.alert(i.name, 'Choose action', [
                  {
                    text: i.status === 'active' ? 'Disable' : 'Enable',
                    onPress: () =>
                      void updateCmd.submit({ id: i.id, status: i.status === 'active' ? 'disabled' : 'active' }).then(() => q.refetch()),
                  },
                  {
                    text: 'Rotate API key',
                    onPress: () => void updateCmd.submit({ id: i.id, rotateKey: true }).then(() => q.refetch()),
                  },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
            />
          ))
        )}
      </Card>
    </Screen>
  );
}
