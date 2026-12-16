import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { AddButton, Btn, Header, isPriceOnRequest, ProductImage, Screen, useBottomInset } from './components';
import { getProduct, PARTNER_TYPES, Product } from './data';
import { Icon } from './icons';
import { Route, RouteName, useNav } from './nav';
import { useStore } from './store';
import { C, rupee } from './theme';

export const pctOff = (price: number, mrp?: number) =>
  mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

export const partnerLabel = (t?: string) =>
  PARTNER_TYPES.find(p => p.id === t)?.name ?? (t ? t.replace(/(^|[-\s])\w/g, m => m.toUpperCase()).replace(/-/g, ' ') : 'Partner');

/* ---------- Pricing (modules 20, 21) ---------- */

/** Shows the price that applies to the signed-in user: customer price or partner price by partner type. */
export function Price({ p, size = 'md', style }: { p: Product; size?: 'sm' | 'md' | 'lg'; style?: StyleProp<ViewStyle> }) {
  const { isPartner, priceOf, user, showPrices, requestMode } = useStore();
  const nav = useNav();
  const price = priceOf(p);
  // Partners compare against the customer price; customers against MRP.
  const ref = isPartner ? (p.customerPrice > price ? p.customerPrice : p.mrp) : p.mrp;
  const off = pctOff(price, ref);
  const fs = size === 'lg' ? 30 : size === 'md' ? 18 : 15;
  // Non-customer roles never see a price — HARDVO prices the request and confirms it.
  if (requestMode) {
    return (
      <View style={style}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="file" size={size === 'lg' ? 18 : 13} color={C.accent} />
          <Text style={{ color: C.accent, fontSize: size === 'lg' ? 16 : 13, fontWeight: '800' }}>Price on confirmation</Text>
        </View>
      </View>
    );
  }
  // Guests never see prices: tap to log in and come back to the same screen.
  if (!showPrices) {
    return (
      <View style={style}>
        <Pressable
          hitSlop={6}
          onPress={() => nav.push('Login', { returnTo: nav.stack, reason: 'Log in to see prices' })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="lock" size={size === 'lg' ? 18 : 13} color={C.accent} />
          <Text style={{ color: C.accent, fontSize: size === 'lg' ? 18 : size === 'md' ? 14 : 13, fontWeight: '800' }}>Login to see price</Text>
        </Pressable>
      </View>
    );
  }
  if (isPriceOnRequest(p)) {
    return (
      <View style={style}>
        <Text style={{ color: C.text, fontSize: fs * 0.8, fontWeight: '800' }}>Price on request</Text>
      </View>
    );
  }
  return (
    <View style={style}>
      {isPartner && (
        <View style={u.partnerTag}>
          <Icon name="shield-check" size={11} color={C.dark} stroke={2.5} />
          <Text style={u.partnerTagText}>{partnerLabel(user.partnerType).toUpperCase()} PRICE</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
        <Text style={{ color: C.text, fontSize: fs, fontWeight: '900' }}>{rupee(price)}</Text>
        {ref && ref > price ? (
          <Text style={{ color: C.dim, fontSize: fs * 0.62, textDecorationLine: 'line-through' }}>{rupee(ref)}</Text>
        ) : null}
        {off > 0 && size !== 'sm' ? (
          <Text style={{ color: C.green, fontSize: fs * 0.62, fontWeight: '800' }}>{off}% off</Text>
        ) : null}
      </View>
    </View>
  );
}

/** Availability only — never the exact quantity (the number stays on the server). */
export function StockBadge({ stock }: { stock: number; compact?: boolean }) {
  const out = stock <= 0;
  const color = out ? C.red : C.green;
  const label = out ? 'Out of stock' : 'In stock';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

/* ---------- Product cards (module 14) ---------- */

export function ProductCard({ p, width, compact }: { p: Product; width: number; compact?: boolean }) {
  const nav = useNav();
  const { wishlist, toggleWish, priceOf, isPartner, showPrices } = useStore();
  const wished = wishlist.includes(p.id);
  const off = showPrices ? pctOff(priceOf(p), isPartner ? p.customerPrice : p.mrp) : 0;
  const imageHeight = compact ? 112 : 150;
  const longActionLabel = isPriceOnRequest(p) || p.hasVariants;
  const open = () => nav.push('ProductDetail', { id: p.id });
  return (
    <View style={[u.card, { width }]}>
      <View style={[u.img, { height: imageHeight, position: 'relative' }]}>
        <Pressable onPress={open} style={StyleSheet.absoluteFill}>
          <ProductImage p={p} style={StyleSheet.absoluteFill} />
          {off > 0 && (
            <View style={u.offTag}>
              <Text style={u.offText}>{off}% OFF</Text>
            </View>
          )}
          {!compact && (
            <Pressable style={u.heart} onPress={() => toggleWish(p.id)} hitSlop={6}>
              <Icon name="heart" size={16} color={wished ? C.red : C.text} fill={wished ? C.red : 'none'} />
            </Pressable>
          )}
        </Pressable>
        <AddButton
          id={p.id}
          imageOverlay
          style={{
            position: 'absolute',
            zIndex: 3,
            right: 6,
            bottom: 6,
            width: compact ? (longActionLabel ? 64 : 52) : (longActionLabel ? 74 : 62),
            minWidth: compact ? (longActionLabel ? 64 : 52) : (longActionLabel ? 74 : 62),
            height: compact ? 26 : 30,
            borderRadius: 8,
            paddingHorizontal: 0,
          }}
        />
      </View>
      <Pressable onPress={open} style={({ pressed }) => pressed && { opacity: 0.85 }}>
        <Text style={u.brand} numberOfLines={1}>{(p.brand || ' ').toUpperCase()}</Text>
        <Text style={u.name} numberOfLines={2}>
          {p.name}
        </Text>
        <Price p={p} size="sm" style={{ marginTop: 6 }} />
        {!compact && !isPriceOnRequest(p) && (
          <View style={{ height: 18, marginTop: 6, justifyContent: 'center' }}>
            {p.stock > 0 ? <StockBadge stock={p.stock} compact /> : null}
          </View>
        )}
      </Pressable>
    </View>
  );
}

export function ProductRail({ items, width = 150 }: { items: Product[]; width?: number }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
      {items.map(p => (
        <ProductCard key={p.id} p={p} width={width} compact />
      ))}
    </ScrollView>
  );
}

export function SectionHead({ title, icon, onSee, sub }: { title: string; icon?: string; sub?: string; onSee?: () => void }) {
  return (
    <View style={u.secHead}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Icon name={icon} size={18} color={C.accent} /> : null}
          <Text style={u.secTitle}>{title}</Text>
        </View>
        {sub ? <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>{sub}</Text> : null}
      </View>
      {onSee ? (
        <Text style={u.seeAll} onPress={onSee}>
          See all
        </Text>
      ) : null}
    </View>
  );
}

/* ---------- Chips, fields, cards ---------- */

export function Chip({ label, on, onPress, icon }: { label: string; on?: boolean; onPress?: () => void; icon?: string }) {
  return (
    <Pressable onPress={onPress} style={[u.chip, on && u.chipOn]}>
      {icon ? <Icon name={icon} size={14} color={on ? C.dark : C.muted} /> : null}
      <Text style={[u.chipText, on && { color: C.dark, fontWeight: '800' }]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, style, ...rest }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={u.fieldLabel}>{label}</Text>
      <TextInput placeholderTextColor={C.dim} {...rest} style={[u.field, style]} />
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[u.box, style]}>{children}</View>;
}

export function Radio({ on }: { on: boolean }) {
  return <View style={[u.radio, on && u.radioOn]}>{on && <View style={u.radioDot} />}</View>;
}

export function Empty({ icon, title, sub, action }: { icon: string; title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <View style={{ alignItems: 'center', padding: 30, marginTop: 30 }}>
      <View style={u.emptyIcon}>
        <Icon name={icon} size={34} color={C.accent} />
      </View>
      <Text style={{ color: C.text, fontSize: 19, fontWeight: '800', marginTop: 16, textAlign: 'center' }}>{title}</Text>
      {sub ? <Text style={{ color: C.muted, fontSize: 14, marginTop: 6, textAlign: 'center', lineHeight: 20 }}>{sub}</Text> : null}
      {action}
    </View>
  );
}

/* ---------- Guest access: login only when the user buys ---------- */

/**
 * Returns `go(next, reason)`: opens `next` if signed in, otherwise sends the user to Login and,
 * after OTP, brings them back to exactly where they were with `next` on top.
 */
export function useRequireLogin() {
  const nav = useNav();
  const { loggedIn } = useStore();
  return (next: Route, reason = 'Log in to continue') =>
    loggedIn ? nav.push(next.name, next.params) : nav.push('Login', { returnTo: [...nav.stack, next], reason });
}

/** Prompt for signed-in-only areas; after login the user lands back on `returnTo` (default: here). */
export function LoginPrompt({ icon, title, sub, returnTo }: { icon: string; title: string; sub: string; returnTo?: Route[] }) {
  const nav = useNav();
  return (
    <Empty
      icon={icon}
      title={title}
      sub={sub}
      action={
        <Btn
          title="Log in with OTP"
          icon="arrow-right"
          style={{ marginTop: 24, alignSelf: 'stretch', paddingHorizontal: 24 }}
          onPress={() => nav.push('Login', { returnTo: returnTo ?? nav.stack, reason: title })}
        />
      }
    />
  );
}

/** Wraps a screen so guests see a login prompt instead; once logged in the real screen renders. */
export function authOnly(
  Comp: React.ComponentType,
  o: { icon: string; title: string; sub: string; tab?: RouteName },
): React.ComponentType {
  return function Gated() {
    const { loggedIn } = useStore();
    const nav = useNav();
    if (loggedIn) {
      return <Comp />;
    }
    return (
      <Screen>
        {nav.stack.length > 1 ? <Header title="" /> : null}
        <View style={{ flex: 1, justifyContent: 'center', paddingBottom: o.tab ? 90 : 0 }}>
          <LoginPrompt icon={o.icon} title={o.title} sub={o.sub} />
        </View>
        {o.tab ? (
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
            <TabBar active={o.tab} />
          </View>
        ) : null}
      </Screen>
    );
  };
}

/* ---------- Bottom sheet ---------- */

export function Sheet({
  visible,
  onClose,
  title,
  children,
  footer,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const bottom = useBottomInset();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={u.scrim} onPress={onClose} />
      <View style={[u.sheet, { paddingBottom: bottom + 16 }]}>
        <View style={u.grab} />
        {title ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Text style={{ color: C.text, fontSize: 20, fontWeight: '800', flex: 1 }}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={u.close}>
              <Icon name="x" size={18} />
            </Pressable>
          </View>
        ) : null}
        <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
        {footer}
      </View>
    </Modal>
  );
}

/* ---------- Bottom tabs ---------- */

const TABS: [string, string, RouteName][] = [
  ['Home', 'home', 'Home'],
  ['Categories', 'grid', 'Categories'],
  // ['3D Store', 'cube', 'Store3D'], // 3D Store disabled — re-enable to show the tab again
  ['Orders', 'package', 'Orders'],
  ['Account', 'user', 'Profile'],
];

export function TabBar({ active }: { active: RouteName }) {
  const nav = useNav();
  const bottom = useBottomInset();
  return (
    <View style={[u.tabBar, { paddingBottom: bottom + 8 }]}>
      {TABS.map(([label, icon, route]) => {
        const on = route === active;
        return (
          <Pressable key={label} style={u.tab} onPress={() => !on && nav.reset(route)}>
            <Icon name={icon} size={22} color={on ? C.accent : C.muted} />
            <Text style={[u.tabText, on && { color: C.accent }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function LineThumbs({ ids }: { ids: string[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {ids.slice(0, 4).map(id => (
        <ProductImage key={id} p={getProduct(id)} style={{ width: 44, height: 44, borderRadius: 10, borderWidth: 1, borderColor: C.border }} />
      ))}
      {ids.length > 4 && (
        <View style={[u.more]}>
          <Text style={{ color: C.text, fontWeight: '800' }}>+{ids.length - 4}</Text>
        </View>
      )}
    </View>
  );
}

export const u = StyleSheet.create({
  partnerTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: C.yellow,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginBottom: 4,
  },
  partnerTagText: { color: C.dark, fontSize: 9, fontWeight: '900', letterSpacing: 0.5 },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 10 },
  img: { borderRadius: 12, overflow: 'hidden' },
  offTag: { position: 'absolute', top: 8, left: 8, backgroundColor: C.yellow, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  offText: { color: C.dark, fontSize: 10, fontWeight: '900' },
  heart: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: C.card2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  soldOut: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.overlaySoft, alignItems: 'center', justifyContent: 'center' },
  brand: { color: C.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1, marginTop: 10 },
  name: { color: C.text, fontSize: 14, fontWeight: '600', marginTop: 3, lineHeight: 19, minHeight: 38 },
  sku: { color: C.dim, fontSize: 11, marginTop: 3 },
  secHead: { flexDirection: 'row', alignItems: 'center', marginTop: 26, marginBottom: 14 },
  secTitle: { color: C.text, fontSize: 20, fontWeight: '800' },
  seeAll: { color: C.accent, fontSize: 15, fontWeight: '700' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card2,
    borderRadius: 22,
    paddingHorizontal: 14,
    height: 38,
  },
  chipOn: { backgroundColor: C.yellow, borderColor: C.yellow },
  chipText: { color: C.text, fontSize: 14, fontWeight: '600' },
  fieldLabel: { color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8 },
  field: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.input,
    color: C.text,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  box: { backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 16 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: C.yellow },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.yellow },
  emptyIcon: { width: 80, height: 80, borderRadius: 40, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center' },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    backgroundColor: C.card,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  grab: { width: 44, height: 5, borderRadius: 3, backgroundColor: C.raised, alignSelf: 'center', marginBottom: 14 },
  close: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.border, alignItems: 'center', justifyContent: 'center' },
  tabBar: { flexDirection: 'row', backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 },
  tab: { flex: 1, alignItems: 'center', gap: 4 },
  tabText: { color: C.muted, fontSize: 11, fontWeight: '600' },
  more: { width: 44, height: 44, borderRadius: 10, backgroundColor: C.border, alignItems: 'center', justifyContent: 'center' },
});
