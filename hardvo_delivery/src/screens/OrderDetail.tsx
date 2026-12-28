/**
 * Order details for the rider: modules 3 (accept), 4 (pickup location), 5 (picked up), 6 (out for delivery),
 * then hands over to Confirm (module 7) and finishes with Complete (module 8).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { acceptOrder, completeOrder, errorMessage, getOrder, markOutForDelivery, OrderDetail } from '../api';
import { C, rupee } from '../theme';
import { Badge, Button, Card, ErrorView, Header, Loading, Row, Screen, T, useNav } from '../ui';
import { statusTone } from './Orders';
import { callAvailable, callEngine } from '../call';

const STEPS = [
  { key: 'accepted', label: 'Accepted' },
  { key: 'pickedUp', label: 'Picked up from warehouse' },
  { key: 'outForDelivery', label: 'Out for delivery' },
  { key: 'confirmed', label: 'Delivery photo' },
  { key: 'delivered', label: 'Delivered' },
] as const;

export const openMaps = (lat: number | null, lng: number | null, address?: string | null) => {
  const q = lat != null && lng != null ? `${lat},${lng}` : encodeURIComponent(address ?? '');
  if (!q) return;
  const url = Platform.OS === 'ios' ? `http://maps.apple.com/?daddr=${q}` : `https://www.google.com/maps/dir/?api=1&destination=${q}`;
  Linking.openURL(url).catch(() => Alert.alert('Could not open maps'));
};

export function OrderDetailScreen({ id }: { id: number }) {
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const [o, setO] = useState<OrderDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setO(await getOrder(id));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Internet calling: join the order room once the parcel is picked up so the rider can call the
  // customer (and receive a call back). The backend enforces the real pickup/participant gate.
  useEffect(() => {
    if (!o) return;
    const canArm = callAvailable && o.assignedToMe && o.steps.pickedUp && !o.steps.delivered && o.status !== 'Cancelled';
    if (!canArm) return;
    callEngine.arm(o.id, o.address?.customerName ?? 'Customer');
    return () => callEngine.disarm(o.id);
  }, [o]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
      if (done) Alert.alert(done);
    } catch (e) {
      Alert.alert('Action failed', errorMessage(e));
      load();
    } finally {
      setBusy(false);
    }
  };

  if (error && !o)
    return (
      <Screen>
        <Header title="Order" />
        <ErrorView message={error} onRetry={load} />
      </Screen>
    );
  if (!o)
    return (
      <Screen>
        <Header title="Order" />
        <Loading />
      </Screen>
    );

  const s = o.steps;
  const a = o.address;
  const cod = o.payment.amountToCollect;
  const canCall = callAvailable && o.assignedToMe && s.pickedUp && !s.delivered && o.status !== 'Cancelled';

  let action: React.ReactNode = null;
  if (o.status === 'Cancelled') action = <Text style={[T.body, { color: C.red, textAlign: 'center' }]}>This order was cancelled. Return items to the warehouse.</Text>;
  else if (!o.assignedToMe) action = <Button title="Accept order" loading={busy} onPress={() => run(() => acceptOrder(o.id))} />;
  else if (!s.pickedUp) action = <Button title="Mark picked up (photo)" onPress={() => nav.push({ name: 'Pickup', id: o.id, orderNumber: o.orderNumber })} />;
  else if (!s.outForDelivery && !s.delivered) action = <Button title="Start delivery" loading={busy} onPress={() => run(() => markOutForDelivery(o.id))} />;
  else if (!s.confirmed && !s.delivered)
    action = <Button title="Confirm delivery (photo)" onPress={() => nav.push({ name: 'Confirm', id: o.id, orderNumber: o.orderNumber, amountToCollect: cod })} />;
  else if (!s.delivered)
    action = (
      <Button
        title={cod > 0 ? `Cash ${rupee(cod)} collected · Complete` : 'Complete order'}
        loading={busy}
        onPress={() =>
          Alert.alert('Complete this order?', cod > 0 ? `Confirm you collected ${rupee(cod)} in cash.` : 'The order will be marked Delivered.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Complete', onPress: () => run(() => completeOrder(o.id), 'Order delivered 🎉') },
          ])
        }
      />
    );
  else action = <Button title="Back to orders" variant="outline" onPress={nav.back} />;

  return (
    <Screen>
      <Header title={`#${o.orderNumber}`} sub={o.deliveryStatus} right={<Badge text={o.status} tone={statusTone(o.status) as any} />} />
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => (setRefreshing(true), await load(), setRefreshing(false))} tintColor={C.yellow} />}>
        {/* Progress */}
        <Card>
          {STEPS.map((st, i) => {
            const done = s[st.key];
            return (
              <View key={st.key} style={styles.step}>
                <View style={[styles.dot, done && { backgroundColor: C.yellow, borderColor: C.yellow }]}>{done ? <Text style={styles.tick}>✓</Text> : null}</View>
                {i < STEPS.length - 1 ? <View style={[styles.line, done && { backgroundColor: C.yellow }]} /> : null}
                <Text style={[T.body, { color: done ? C.text : C.dim, fontWeight: done ? '700' : '500' }]}>{st.label}</Text>
              </View>
            );
          })}
        </Card>

        {/* Payment */}
        <Card style={cod > 0 ? { borderColor: C.tintStrong, backgroundColor: C.tint } : undefined}>
          <Text style={T.label}>Payment</Text>
          {cod > 0 ? (
            <>
              <Text style={styles.cod}>Collect {rupee(cod)}</Text>
              <Text style={T.muted}>Cash on delivery</Text>
            </>
          ) : (
            <Text style={[T.h2, { marginTop: 6, color: C.green }]}>Prepaid · nothing to collect</Text>
          )}
        </Card>

        {/* Pickup */}
        <Card>
          <Text style={T.label}>Pick up from</Text>
          {o.pickup.length === 0 ? <Text style={[T.body, { marginTop: 6 }]}>Warehouse not assigned. Contact the store.</Text> : null}
          {o.pickup.map(w => (
            <View key={w.id} style={{ marginTop: 8 }}>
              <Text style={T.h2}>{w.name ?? 'Warehouse'}</Text>
              <Text style={[T.body, { marginTop: 2 }]}>{[w.address, w.city, w.state].filter(Boolean).join(', ')}</Text>
              {w.contactPerson ? <Text style={T.muted}>Contact: {w.contactPerson}</Text> : null}
              <View style={styles.actions}>
                <Pill label="Directions" onPress={() => openMaps(null, null, [w.name, w.address, w.city].filter(Boolean).join(', '))} />
              </View>
            </View>
          ))}
        </Card>

        {/* Drop */}
        <Card>
          <Text style={T.label}>Deliver to</Text>
          {a ? (
            <>
              {a.customerName ? <Text style={[T.h2, { marginTop: 8 }]}>{a.customerName}</Text> : null}
              <Text style={[T.body, { marginTop: 4 }]}>{[a.houseNo, a.floorNo && `Floor ${a.floorNo}`, a.fullAddress].filter(Boolean).join(', ')}</Text>
              {a.landmark ? <Text style={T.muted}>Near {a.landmark}</Text> : null}
              {!o.assignedToMe ? <Text style={[T.muted, { marginTop: 6 }]}>Customer name and phone are shown after you accept.</Text> : null}
              <View style={styles.actions}>
                <Pill label="Navigate" onPress={() => openMaps(a.latitude, a.longitude, a.fullAddress)} />
                {canCall ? <Pill label="📞 Call customer (free)" onPress={() => callEngine.startCall()} /> : null}
              </View>
            </>
          ) : (
            <Text style={[T.body, { marginTop: 6 }]}>No delivery address on this order.</Text>
          )}
        </Card>

        {/* Items */}
        <Card>
          <Text style={T.label}>Items ({o.items.reduce((n, i) => n + Number(i.qty || 0), 0)})</Text>
          {o.items.map((it, i) => (
            <View key={i} style={styles.item}>
              {it.image ? <Image source={{ uri: it.image }} style={styles.img} /> : <View style={styles.img} />}
              <View style={{ flex: 1 }}>
                <Text style={[T.body, { fontWeight: '600' }]} numberOfLines={2}>
                  {it.name ?? 'Item'}
                </Text>
                <Text style={T.muted}>{[it.variantLabel, it.sku].filter(Boolean).join(' · ')}</Text>
              </View>
              <Text style={styles.qty}>×{it.qty}</Text>
            </View>
          ))}
        </Card>

        <Card>
          <Row label="Order status" value={o.status} />
          <Row label="Payment" value={`${o.payment.method ?? '—'} · ${o.payment.status ?? '—'}`} />
        </Card>
        <View style={{ height: 90 }} />
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>{action}</View>
    </Screen>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.pill, pressed && { opacity: 0.7 }]}>
      <Text style={styles.pillTxt}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 36 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center', zIndex: 1, backgroundColor: C.card },
  tick: { color: C.dark, fontSize: 12, fontWeight: '900' },
  line: { position: 'absolute', left: 10, top: 29, width: 2, height: 14, backgroundColor: C.faint },
  cod: { color: C.yellow, fontSize: 28, fontWeight: '900', marginTop: 6 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  pill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: C.tintBorder, backgroundColor: C.yellowDim },
  pillTxt: { color: C.yellow, fontWeight: '800', fontSize: 13 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  img: { width: 44, height: 44, borderRadius: 8, backgroundColor: C.tile },
  qty: { color: C.text, fontWeight: '800', fontSize: 15 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingTop: 12, backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line },
});
