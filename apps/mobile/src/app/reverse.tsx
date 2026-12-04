import { useState } from 'react';
import { Stack, router } from 'expo-router';
import { FlatList, View } from 'react-native';
import { ErrorText, Loading, Muted, Row, SearchField } from '../components/ui';
import { useColors } from '../components/theme';
import { useApi } from '../lib/queries';
import { lkr, sourceLabel } from '../lib/format';

interface Tx { source_type: string; source_id: string; date: string; journal_ref: string; description: string; amount_cents: number }

export default function ReverseList() {
  const [q, setQ] = useState('');
  const c = useColors();
  const list = useApi<Tx[]>(`/v1/transactions${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: 'Reverse a transaction' }} />
      <View style={{ padding: 12, gap: 8 }}>
        <SearchField value={q} onChangeText={setQ} placeholder="Search ref, vendor, or description…" />
        <Muted>Reversing posts an equal and opposite entry. The original stays in the records.</Muted>
      </View>
      {list.isLoading ? <Loading /> : list.error ? <ErrorText>{(list.error as Error).message}</ErrorText> : (
        <FlatList
          data={list.data ?? []}
          keyExtractor={(t) => `${t.source_type}:${t.source_id}`}
          renderItem={({ item: t }) => (
            <Row
              left={t.description ?? t.source_type}
              sub={`${t.date} · ${t.journal_ref} · ${sourceLabel(t.source_type)}`}
              right={t.amount_cents ? lkr(t.amount_cents) : undefined}
              onPress={() => router.push({ pathname: '/forms/reverse', params: { sourceType: t.source_type, sourceId: t.source_id, label: t.description ?? t.journal_ref } })}
            />
          )}
          ListEmptyComponent={<Muted>Nothing to reverse.</Muted>}
        />
      )}
    </View>
  );
}
