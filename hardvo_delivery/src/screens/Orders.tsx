/** Module 2 — Available / assigned / completed orders. Module 3 — accept from the list. */
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { acceptOrder, errorMessage, listOrders, OrderCard, Rider, Scope } from '../api';
import { C, rupee } from '../theme';
import { Badge, Button, Card, ErrorView, Header, Loading, Screen, T, useNav } from '../ui';

const TABS: { key: Scope; label: string }[] = [
  { key: 'available', label: 'Available' },
  { key: 'assigned', label: 'My orders' },
  { key: 'completed', label: 'Completed' },
];

export const fmtDate = (d: string) =>
  new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const statusTone = (s: string) =>
  s === 'Delivered' ? 'green' : s === 'Out For Delivery' ? 'yellow' : s === 'Cancelled' ? 'red' : 'neutral';

export function OrdersScreen({ rider, onLogout }: { rider: Rider; onLogout: () => void }) {
  const nav = useNav();
  const [tab, setTab] = useState<Scope>('assigned');
  const [items, setItems] = useState<OrderCard[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [accepting, setAccepting] = useState<number | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setItems(null);
      setError('');
      try {
        setItems(await listOrders(tab));
      } catch (e) {
        setError(errorMessage(e));
      }
    },
    [tab],
  );

  useEffect(() => {
    load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  };

  const accept = async (o: OrderCard) => {
    setAccepting(o.id);
    try {
      await acceptOrder(o.id);
      setTab('assigned');
      nav.push({ name: 'OrderDetail', id: o.id });
    } catch (e) {
      Alert.alert('Could not accept', errorMessage(e));
      load(true);
    } finally {
      setAccepting(null);
    }
  };

  const logout = () =>
    Alert.alert('Log out?', 'You will need an OTP to log in again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: onLogout },
    ]);

  return (
    <Screen>
      <Header
        title={`Hi, ${rider.name?.split(' ')[0] ?? 'Partner'}`}
        sub={`+91 ${rider.mobile}`}
        right={
          <Pressable onPress={logout} hitSlop={10}>
            <Text style={{ color: C.muted, fontWeight: '700' }}>Log out</Text>
          </Pressable>
        }
      />
      <View style={st.tabs}>
        {TABS.map(t => (
          <Pressable key={t.key} onPress={() => setTab(t.key)} style={[st.tab, tab === t.key && st.tabOn]}>
            <Text style={[st.tabTxt, tab === t.key && { color: C.dark }]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      {error ? (
        <ErrorView message={error} onRetry={() => load()} />
      ) : !items ? (
        <Loading />
      ) : (
        <FlatList
          data={items}
          keyExtractor={o => String(o.id)}
          contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.yellow} colors={[C.yellow]} />}
          ListEmptyComponent={
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 80 }}>
              <Text style={T.h2}>{tab === 'available' ? 'No orders waiting' : tab === 'assigned' ? 'No active deliveries' : 'Nothing delivered yet'}</Text>
              <Text style={[T.muted, { marginTop: 6, textAlign: 'center' }]}>
                {tab === 'available' ? 'New orders ready for pickup appear here. Pull down to refresh.' : tab === 'assigned' ? 'Accept an order from the Available tab.' : 'Delivered orders will be listed here.'}
              </Text>
            </View>
          }
          renderItem={({ item: o }) => (
            <Card onPress={tab === 'available' ? undefined : () => nav.push({ name: 'OrderDetail', id: o.id })}>
              <View style={st.cardTop}>
                <Text style={st.orderNo}>#{o.orderNumber}</Text>
                <Badge text={o.status} tone={statusTone(o.status) as any} />
              </View>
              <Text style={[T.muted, { marginTop: 4 }]}>
                {fmtDate(o.date)} · {o.units ?? 0} item{o.units === 1 ? '' : 's'}
              </Text>
              {o.customerName ? <Text style={[T.body, { marginTop: 10, fontWeight: '700' }]}>{o.customerName}</Text> : null}
              <Text style={[T.body, { marginTop: o.customerName ? 2 : 10 }]} numberOfLines={2}>
                {o.address ?? 'Address not available'}
              </Text>
              {o.landmark ? <Text style={T.muted}>Near {o.landmark}</Text> : null}
              <View style={st.cardBottom}>
                {o.amountToCollect > 0 ? (
                  <Badge text={`COLLECT ${rupee(o.amountToCollect)}`} tone="yellow" />
                ) : (
                  <Badge text={o.paymentStatus === 'Paid' ? 'PREPAID' : (o.paymentMethod ?? '—').toUpperCase()} tone="green" />
                )}
                <Text style={st.total}>{rupee(o.totalAmount)}</Text>
              </View>
              {tab === 'available' ? <Button title="Accept order" style={{ marginTop: 12 }} loading={accepting === o.id} disabled={accepting !== null} onPress={() => accept(o)} /> : null}
            </Card>
          )}
        />
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  tabs: { flexDirection: 'row', margin: 16, marginBottom: 0, backgroundColor: C.card, borderRadius: 12, padding: 4 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: 'center' },
  tabOn: { backgroundColor: C.yellow },
  tabTxt: { color: C.muted, fontWeight: '800', fontSize: 13 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  orderNo: { color: C.text, fontWeight: '800', fontSize: 14, flexShrink: 1 },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
  total: { color: C.text, fontWeight: '800', fontSize: 16 },
});
