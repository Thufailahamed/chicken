import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { Avatar, IconButton, Loading, Muted, Pill, Row, Screen, SearchField, Segmented } from '../components/ui';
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
      <Stack.Screen options={{ title: 'Buyers & vendors', headerRight: () => <IconButton name="user-plus" label="Add buyer or vendor" onPress={() => router.push('/forms/party')} /> }} />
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
          ListEmptyComponent={
            <View style={{ padding: 20 }}>
              <Muted>{q.trim() ? 'No matching buyers or vendors.' : 'No buyers or vendors yet.'}</Muted>
            </View>
          }
          renderItem={({ item: p }) => {
            const ar = p.receivable_cents ?? 0;
            const ap = p.payable_cents ?? 0;
            const settled = ar === 0 && ap === 0;
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, paddingLeft: 16 }}>
                <Avatar name={p.name} size={38} />
                <View style={{ flex: 1 }}>
                  <Row
                    left={p.name}
                    sub={[p.roles?.replace(',', ' & '), p.phone].filter(Boolean).join(' · ')}
                    trailing={
                      settled ? (
                        <Pill tone="neutral" label="Settled" />
                      ) : (
                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          {ar !== 0 ? (
                            <Pill tone={ar > 0 ? 'green' : 'warn'} label={ar > 0 ? `Owes ${lkr(ar)}` : `Buyer adv ${lkr(-ar)}`} />
                          ) : null}
                          {ap !== 0 ? (
                            <Pill tone={ap > 0 ? 'warn' : 'green'} label={ap > 0 ? `We owe ${lkr(ap)}` : `Vendor adv ${lkr(-ap)}`} />
                          ) : null}
                        </View>
                      )
                    }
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
