import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Button, ErrorText, Field, Loading, Screen } from '../../components/ui';
import { DataView } from '../../components/DataView';
import { useApi } from '../../lib/queries';
import { today } from '../../lib/config';
import { shareCsv, sharePdfFromApi } from '../../lib/share';

export default function Report() {
  const { name, title } = useLocalSearchParams<{ name: string; title?: string }>();
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today());
  const path = `/v1/reports/${name}?from=${from}&to=${to}`;
  const q = useApi<unknown>(/^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) ? path : null);
  return (
    <Screen>
      <Stack.Screen options={{ title: title ?? name }} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Field label="From" value={from} onChangeText={setFrom} /></View>
        <View style={{ flex: 1 }}><Field label="To" value={to} onChangeText={setTo} /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Button kind="secondary" title="Export CSV" onPress={() => shareCsv(`${path}&format=csv`, title ?? name)} /></View>
        <View style={{ flex: 1 }}><Button kind="secondary" title="Share PDF" onPress={() => sharePdfFromApi(`${path}&format=html`)} /></View>
      </View>
      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{(q.error as Error).message}</ErrorText> : <DataView data={q.data} />}
    </Screen>
  );
}
