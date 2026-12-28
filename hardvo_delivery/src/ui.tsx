/** Shared UI + a tiny stack navigator for the HARDVO Delivery app (same matte black + yellow theme as the customer app). */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, Platform, Pressable, StatusBar, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from './theme';

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
export type Route =
  | { name: 'Orders' }
  | { name: 'OrderDetail'; id: number }
  | { name: 'Pickup'; id: number; orderNumber: string }
  | { name: 'Confirm'; id: number; orderNumber: string; amountToCollect: number };

type Nav = { route: Route; push: (r: Route) => void; back: () => void; reset: (r: Route) => void; canGoBack: boolean };
const NavCtx = createContext<Nav | null>(null);
export const useNav = () => useContext(NavCtx)!;

export function NavStack({ initial, render }: { initial: Route; render: (r: Route) => React.ReactNode }) {
  const [stack, setStack] = useState<Route[]>([initial]);
  const push = useCallback((r: Route) => setStack(s => [...s, r]), []);
  const back = useCallback(() => setStack(s => (s.length > 1 ? s.slice(0, -1) : s)), []);
  const reset = useCallback((r: Route) => setStack([r]), []);
  const route = stack[stack.length - 1];
  const canGoBack = stack.length > 1;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, [canGoBack, back]);

  return <NavCtx.Provider value={{ route, push, back, reset, canGoBack }}>{render(route)}</NavCtx.Provider>;
}

// ---------------------------------------------------------------------------
// Keyboard height (Android edge-to-edge ignores adjustResize, so pad manually)
// ---------------------------------------------------------------------------
export function useKeyboardHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', e => setH(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setH(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return h;
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------
export function Screen({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }, style]}>
      <StatusBar barStyle="light-content" />
      {children}
    </View>
  );
}

export function Header({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  const nav = useNav();
  return (
    <View style={s.header}>
      {nav.canGoBack ? (
        <Pressable onPress={nav.back} hitSlop={12} style={s.backBtn}>
          <Text style={s.backTxt}>‹</Text>
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={s.hTitle} numberOfLines={1}>
          {title}
        </Text>
        {sub ? <Text style={s.hSub}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Button({
  title,
  onPress,
  loading,
  disabled,
  variant = 'primary',
  style,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'outline' | 'danger';
  style?: ViewStyle;
}) {
  const off = disabled || loading;
  const bg = variant === 'primary' ? C.yellow : 'transparent';
  const fg = variant === 'primary' ? C.dark : variant === 'danger' ? C.red : C.text;
  return (
    <Pressable
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, borderColor: variant === 'primary' ? C.yellow : variant === 'danger' ? C.errBorder : C.border, opacity: off ? 0.5 : pressed ? 0.8 : 1 },
        style,
      ]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnTxt, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle; onPress?: () => void }) {
  if (onPress)
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [s.card, style, pressed && { opacity: 0.85 }]}>
        {children}
      </Pressable>
    );
  return <View style={[s.card, style]}>{children}</View>;
}

export function Badge({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'yellow' | 'green' | 'red' }) {
  const map = {
    neutral: { bg: C.raised, fg: C.textSoft },
    yellow: { bg: C.yellowDim, fg: C.yellow },
    green: { bg: C.okBg, fg: C.green },
    red: { bg: C.errBg, fg: C.red },
  }[tone];
  return (
    <View style={[s.badge, { backgroundColor: map.bg }]}>
      <Text style={[s.badgeTxt, { color: map.fg }]}>{text}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={s.center}>
      <ActivityIndicator color={C.yellow} size="large" />
    </View>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={s.center}>
      <Text style={[T.body, { textAlign: 'center', marginBottom: 16 }]}>{message}</Text>
      {onRetry ? <Button title="Try again" variant="outline" onPress={onRetry} /> : null}
    </View>
  );
}

export function Row({ label, value, valueStyle }: { label: string; value: React.ReactNode; valueStyle?: TextStyle }) {
  return (
    <View style={s.row}>
      <Text style={T.muted}>{label}</Text>
      <Text style={[T.body, { fontWeight: '600' }, valueStyle]}>{value}</Text>
    </View>
  );
}

export const T = StyleSheet.create({
  h1: { color: C.text, fontSize: 30, fontWeight: '800' },
  h2: { color: C.text, fontSize: 18, fontWeight: '700' },
  body: { color: C.textSoft, fontSize: 15 },
  muted: { color: C.muted, fontSize: 13 },
  label: { color: C.dim, fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
});

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line, gap: 10 },
  backBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  backTxt: { color: C.text, fontSize: 26, lineHeight: 28, marginTop: -2 },
  hTitle: { color: C.text, fontSize: 19, fontWeight: '800' },
  hSub: { color: C.muted, fontSize: 12, marginTop: 2 },
  btn: { height: 52, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnTxt: { fontSize: 16, fontWeight: '800' },
  card: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, alignSelf: 'flex-start' },
  badgeTxt: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 },
});
