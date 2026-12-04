import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { Avatar, IconButton, Loading, Pill, Row, Screen, SearchField, Segmented } from '../components/ui';
import { useColors } from '../components/theme';
import { useApi, type Party } from '../lib/queries';
import { lkr } from '../lib/format';

export default function Parties() {
  const c = useColors();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<'all' | 'buyer' | 'vendor'>('all');
  const list = useApi<Party[]>(`/v1/parties?${role !== 'all' ? `role=${role}&` : ''}q=${encodeURIComponent(q)}`);
  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ title: 'Buyers & vendors', headerRight: () => <IconButton name="user-plus" onPress={() => router.push('/forms/party')} /> }} />
      <View style={{ paddingHorizontal: 16, gap: 10, paddingBottom: 8 }}>
        <SearchField value={q} onChangeText={setQ} placeholder="Search by name or phone…" />
        <Segmented value={role} onChange={setRole} options={[{ value: 'all', label: 'All' }, { value: 'buyer', label: 'Buyers' }, { value: 'vendor', label: 'Vendors' }]} />
      </View>
      {list.isLoading ? <Loading /> : (
        <FlatList
          data={list.data ?? []}
          keyExtractor={(p) => p.id}
          onRefresh={() => void list.refetch()}
          refreshing={list.isFetching}
          contentContainerStyle={{ margin: 16, borderRadius: 22, overflow: 'hidden', backgroundColor: c.card }}
          renderItem={({ item: p }) => {
            const bal = p.receivable_cents - p.payable_cents;
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, paddingLeft: 16 }}>
                <Avatar name={p.name} size={38} />
                <View style={{ flex: 1 }}>
                  <Row
                    left={p.name}
                    sub={[p.roles?.replace(',', ' & '), p.phone].filter(Boolean).join(' · ')}
                    trailing={<Pill tone={bal > 0 ? 'green' : bal < 0 ? 'warn' : 'neutral'} label={bal === 0 ? 'Settled' : bal > 0 ? `Owes ${lkr(bal)}` : `We owe ${lkr(-bal)}`} />}
                    onPress={() => router.push(`/party/${p.id}`)}
                  />
                </View>
              </View>
            );
          }}
        />
      )}
    </Screen>
  );
}
