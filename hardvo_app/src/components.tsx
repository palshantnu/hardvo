import React, { useEffect, useState } from 'react';
import {
  Image,
  Keyboard,
  Platform,
  Linking,
  ImageStyle,
  Pressable,
  StatusBar,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';
import { Art, getProduct, Product, WHATSAPP } from './data';
import { Icon } from './icons';
import { useNav } from './nav';
import { useStore } from './store';
import { C, rupee } from './theme';

export { notify } from './notify';
import { notify } from './notify';

/** Current keyboard height (0 when hidden). */
export function useKeyboardHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, e => setH(e.endCoordinates.height));
    const b = Keyboard.addListener(hideEvt, () => setH(0));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return h;
}

export function Screen({
  children,
  bg = C.bg,
  style,
  noTop,
}: {
  children: React.ReactNode;
  bg?: string;
  style?: StyleProp<ViewStyle>;
  noTop?: boolean;
}) {
  const insets = useSafeAreaInsets();
  // Android runs edge-to-edge, where adjustResize no longer shrinks the window — make room for the keyboard here.
  const kb = useKeyboardHeight();
  return (
    <View
      style={[
        { flex: 1, backgroundColor: bg, paddingTop: noTop ? 0 : insets.top, paddingBottom: Platform.OS === 'android' ? kb : 0 },
        style,
      ]}>
      <StatusBar barStyle={C.statusBar} />
      {children}
    </View>
  );
}

export function useBottomInset() {
  return useSafeAreaInsets().bottom;
}

export function CircleBtn({
  icon,
  onPress,
  filled,
  size = 44,
  color,
}: {
  icon: string;
  onPress?: () => void;
  filled?: boolean;
  size?: number;
  color?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        s.circle,
        { width: size, height: size, borderRadius: size / 2 },
        filled && { backgroundColor: C.card2, borderColor: C.card2 },
        pressed && { opacity: 0.6 },
      ]}>
      <Icon name={icon} size={20} color={color} />
    </Pressable>
  );
}

export function BackBtn() {
  const nav = useNav();
  return <CircleBtn icon="chevron-left" onPress={nav.back} />;
}

export function Header({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={s.header}>
      <BackBtn />
      <View style={{ flex: 1, marginLeft: 14 }}>
        <Text style={s.hTitle}>{title}</Text>
        {subtitle ? <Text style={s.hSub}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Btn({
  title,
  onPress,
  icon,
  leftIcon,
  variant = 'primary',
  style,
  textStyle,
  disabled,
}: {
  title: string;
  onPress?: () => void;
  icon?: string;
  leftIcon?: string;
  variant?: 'primary' | 'outline' | 'ghost';
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  disabled?: boolean;
}) {
  const primary = variant === 'primary';
  const color = primary ? C.dark : variant === 'outline' ? C.text : C.accent;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        s.btn,
        primary
          ? { backgroundColor: C.yellow }
          : { borderWidth: 1, borderColor: C.border },
        (pressed || disabled) && { opacity: disabled ? 0.5 : 0.8 },
        style,
      ]}>
      {leftIcon ? <Icon name={leftIcon} size={20} color={color} /> : null}
      <Text style={[s.btnText, { color }, textStyle]}>{title}</Text>
      {icon ? <Icon name={icon} size={20} color={color} /> : null}
    </Pressable>
  );
}

export function SectionLabel({ children, style }: { children: string; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.label, style]}>{children}</Text>;
}

export function CartBar({ style }: { style?: StyleProp<ViewStyle> }) {
  const nav = useNav();
  const { lines, itemTotal, showPrices } = useStore();
  if (!lines.length) {
    return null;
  }
  return (
    <Pressable
      onPress={() => nav.push('Cart')}
      style={({ pressed }) => [s.cartBar, pressed && { opacity: 0.9 }, style]}>
      <View>
        <Text style={s.cartBarSmall}>
          {lines.length} item{lines.length > 1 ? 's' : ''}
        </Text>
        <Text style={s.cartBarBig}>{showPrices ? rupee(itemTotal) : 'Your cart'}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={s.cartBarCta}>View cart</Text>
        <Icon name="chevron-right" color={C.dark} size={22} />
      </View>
    </Pressable>
  );
}

export function AddButton({ id, style, imageOverlay = false }: { id: string; style?: StyleProp<ViewStyle>; imageOverlay?: boolean }) {
  const { qty, add, remove } = useStore();
  const nav = useNav();
  const q = qty(id);
  const p = getProduct(id);
  const stock = p.stock;
  const buttonStyle = imageOverlay ? s.imageAddBtn : s.addBtn;
  const labelStyle = imageOverlay ? s.imageAddText : null;
  // Price on request (zero price in HARDVO, usually in-store items): enquire instead of adding to cart.
  if (isPriceOnRequest(p)) {
    return (
      <Pressable
        onPress={() => enquire(p)}
        style={({ pressed }) => [buttonStyle, pressed && { opacity: 0.7 }, style]}>
        <Text style={[s.addText, { fontSize: 12 }, labelStyle]}>ENQUIRE</Text>
      </Pressable>
    );
  }
  // Products sold in sizes / variants: pick one on the product page first.
  if (p.hasVariants) {
    return (
      <Pressable
        onPress={() => nav.push('ProductDetail', { id })}
        style={({ pressed }) => [buttonStyle, pressed && { opacity: 0.7 }, style]}>
        <Text style={[s.addText, { fontSize: 12 }, labelStyle]}>OPTIONS</Text>
      </Pressable>
    );
  }
  // Sold out: a disabled button occupying the same fixed slot as ADD (no separate overlay pill).
  if (stock <= 0 && q === 0) {
    return (
      <View style={[buttonStyle, s.soldOutBtn, style]}>
        <Text style={[s.addText, { color: '#9AA0A6', fontSize: imageOverlay ? 10 : 12 }, imageOverlay && { letterSpacing: 0 }]}>SOLD OUT</Text>
      </View>
    );
  }
  if (q > 0) {
    return (
      <View style={[s.stepper, imageOverlay && { paddingHorizontal: 3 }, style]}>
        <Pressable onPress={() => remove(id)} hitSlop={8}>
          <Icon name="minus" color={C.dark} size={18} stroke={2.5} />
        </Pressable>
        <Text style={s.stepperText}>{q}</Text>
        <Pressable
          onPress={() => (q >= stock ? notify(`Only ${stock} in stock`) : add(id))}
          hitSlop={8}
          style={{ opacity: q >= stock ? 0.35 : 1 }}>
          <Icon name="plus" color={C.dark} size={18} stroke={2.5} />
        </Pressable>
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => add(id)}
      style={({ pressed }) => [buttonStyle, pressed && { opacity: 0.7 }, style]}>
      <Text style={[s.addText, labelStyle]}>ADD</Text>
    </Pressable>
  );
}

/** Zero price in the database = "Price on request" (can't be added to cart). */
export const isPriceOnRequest = (p: Product) => !p.partial && !p.hasVariants && !(p.price > 0);

export const enquire = (p: Product) =>
  Linking.openURL(
    `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hi HARDVO, please share the price for ${p.name}${p.sku ? ` (SKU ${p.sku})` : ''}`)}`,
  ).catch(() => notify('WhatsApp not available'));

export function Stepper({ id }: { id: string }) {
  return <AddButton id={id} style={{ width: 128, height: 52, borderRadius: 14 }} />;
}

/* ---------- Product photo (falls back to the illustration) ---------- */

export function ProductImage({
  p,
  style,
  index = 0,
  view = 0,
}: {
  p: Product;
  style?: StyleProp<ViewStyle>;
  /** Which photo when the product has several */
  index?: number;
  view?: number;
}) {
  const uri = p.images[index] ?? (index === 0 ? p.image : null);
  const [failed, setFailed] = useState<string | null>(null);
  if (uri && failed !== uri) {
    return (
      <View style={[{ backgroundColor: '#FFFFFF', overflow: 'hidden' }, style]}>
        <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" onError={() => setFailed(uri)} />
      </View>
    );
  }
  return <ProductArt art={p.art} style={style} view={view} />;
}

/** Category tile image from the CRM, or the illustration. */
export function CategoryImage({ uri, art, style }: { uri?: string | null; art: Art; style?: StyleProp<ViewStyle> }) {
  const [failed, setFailed] = useState(false);
  if (uri && !failed) {
    return (
      <View style={[{ backgroundColor: '#FFFFFF', overflow: 'hidden' }, style]}>
        <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" onError={() => setFailed(true)} />
      </View>
    );
  }
  return <ProductArt art={art} style={style} />;
}

/* ---------- Illustrations ---------- */

export function ProductArt({
  art,
  style,
  view = 0,
}: {
  art: Art;
  style?: StyleProp<ViewStyle>;
  /** 0 = front, 1 = close-up, 2 = side (mirrored) — stands in for multiple product photos */
  view?: number;
}) {
  const t =
    view === 1
      ? 'translate(50 50) scale(1.45) translate(-50 -50)'
      : view === 2
      ? 'translate(50 50) scale(-1 1) translate(-50 -50)'
      : undefined;
  return (
    <View style={[{ backgroundColor: TILE, overflow: 'hidden' }, style]}>
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">
        <G transform={t}>{ART[art]}</G>
      </Svg>
    </View>
  );
}

const pipe = (x: number, y: number, w: number, h: number, k: string) => (
  <G key={k}>
    <Rect x={x} y={y} width={w} height={h} rx={2} fill="#C9CDD2" />
    <Rect x={x + w * 0.15} y={y} width={w * 0.2} height={h} fill="#F2F4F6" opacity={0.7} />
  </G>
);

/** Neutral studio backdrop for product illustrations on the light theme */
const TILE = C.tile;

const ART: Record<Art, React.ReactNode> = {
  extinguisher: (
    <G>
      <Defs>
        <LinearGradient id="red" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#8E0F12" />
          <Stop offset="0.45" stopColor="#E5262B" />
          <Stop offset="1" stopColor="#7A0B0E" />
        </LinearGradient>
      </Defs>
      <Rect width="100" height="100" fill={TILE} />
      <Path d="M44 30 C 20 34, 16 60, 24 92" stroke="#111" strokeWidth="4" fill="none" />
      <Path d="M44 30 C 20 34, 16 60, 24 92" stroke="#2D2D2D" strokeWidth="1" fill="none" />
      <Rect x="40" y="30" width="26" height="64" rx="10" fill="url(#red)" />
      <Rect x="44" y="44" width="18" height="30" rx="1.5" fill="#F2F2F2" />
      <Rect x="46" y="47" width="14" height="3" fill="#1E40AF" />
      <Rect x="46" y="53" width="14" height="1.6" fill="#C81E1E" />
      <Rect x="46" y="57" width="10" height="1.6" fill="#C81E1E" />
      <Rect x="46" y="61" width="14" height="1.6" fill="#999" />
      <Rect x="46" y="65" width="12" height="1.6" fill="#999" />
      <Rect x="48" y="22" width="10" height="9" rx="2" fill="#C9A227" />
      <Path d="M50 22 L 74 12 L 75 15 L 56 23 Z" fill="#D7262B" />
      <Path d="M52 26 L 70 22 L 70 25 L 54 28 Z" fill="#B21E22" />
      <Circle cx="53" cy="20" r="3" fill="#E5E7EB" />
    </G>
  ),
  plumbing: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      {pipe(8, 30, 10, 62, 'a')}
      {pipe(22, 20, 9, 72, 'b')}
      <Rect x="22" y="20" width="9" height="6" fill="#2563EB" />
      {pipe(35, 40, 12, 52, 'c')}
      <Path d="M58 30 h18 a6 6 0 0 1 6 6 v10 h-8 v-8 h-16 z" fill="#D1D5DB" />
      <Rect x="62" y="22" width="8" height="10" rx="2" fill="#9CA3AF" />
      <Rect x="54" y="62" width="20" height="14" rx="3" fill="#E5E7EB" />
      <Rect x="70" y="66" width="18" height="10" rx="3" fill="#F3F4F6" />
      <Rect x="48" y="78" width="14" height="14" rx="3" fill="#E5E7EB" />
      <Circle cx="80" cy="88" r="6" fill="#111" stroke="#9CA3AF" strokeWidth="2" />
    </G>
  ),
  lights: (
    <G>
      <Defs>
        <LinearGradient id="warm" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#1A0A04" />
          <Stop offset="1" stopColor="#5A2A08" />
        </LinearGradient>
      </Defs>
      <Rect width="100" height="100" fill="url(#warm)" />
      <Path d="M0 30 Q 25 55 50 35 T 100 40" stroke="#333" strokeWidth="1" fill="none" />
      <Path d="M0 65 Q 30 85 55 65 T 100 75" stroke="#333" strokeWidth="1" fill="none" />
      {[
        [8, 36, '#F43F5E'], [18, 43, '#22C55E'], [28, 46, '#3B82F6'], [38, 42, '#FACC15'],
        [50, 35, '#A855F7'], [62, 33, '#F97316'], [74, 38, '#22C55E'], [86, 41, '#F43F5E'],
        [10, 70, '#FACC15'], [22, 77, '#3B82F6'], [34, 77, '#F43F5E'], [46, 70, '#22C55E'],
        [58, 65, '#A855F7'], [70, 68, '#FACC15'], [82, 73, '#3B82F6'], [94, 75, '#F97316'],
      ].map(([x, y, c], i) => (
        <G key={i}>
          <Circle cx={x as number} cy={y as number} r={5} fill={c as string} opacity={0.25} />
          <Circle cx={x as number} cy={y as number} r={2.2} fill={c as string} />
        </G>
      ))}
    </G>
  ),
  switch: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      <Rect x="6" y="22" width="40" height="56" rx="3" fill="#F3F4F6" />
      <Circle cx="18" cy="44" r="3" fill="#374151" />
      <Circle cx="34" cy="44" r="3" fill="#374151" />
      <Circle cx="26" cy="58" r="3.5" fill="#374151" />
      <Rect x="50" y="18" width="44" height="64" rx="3" fill="#2B2B2B" />
      {[0, 1].map(r =>
        [0, 1].map(c => (
          <G key={`${r}${c}`}>
            <Rect x={54 + c * 20} y={22 + r * 30} width={16} height={26} rx={2} fill="#3A3A3A" />
            <Circle cx={58 + c * 20} cy={34 + r * 30} r={1.8} fill="#111" />
            <Circle cx={66 + c * 20} cy={34 + r * 30} r={1.8} fill="#111" />
            <Circle cx={62 + c * 20} cy={41 + r * 30} r={2} fill="#111" />
          </G>
        )),
      )}
    </G>
  ),
  kitchen: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      <Path d="M20 20 h22 l6 10 h-22 z" fill="#9CA3AF" />
      <Circle cx="31" cy="28" r="7" fill="#6B7280" />
      <Rect x="10" y="46" width="80" height="8" rx="2" fill="#D1D5DB" transform="rotate(-12 50 50)" />
      <Rect x="14" y="62" width="76" height="6" rx="3" fill="#E5E7EB" transform="rotate(-12 50 65)" />
      <Rect x="18" y="76" width="72" height="5" rx="2.5" fill="#A1A1AA" transform="rotate(-12 50 78)" />
    </G>
  ),
  tools: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      <Rect x="14" y="40" width="8" height="52" rx="2" fill="#D97706" />
      <Rect x="4" y="26" width="28" height="14" rx="2" fill="#374151" />
      <Rect x="40" y="18" width="5" height="40" fill="#9CA3AF" />
      <Rect x="38" y="56" width="9" height="36" rx="3" fill="#F59E0B" />
      <Rect x="54" y="20" width="4" height="36" fill="#9CA3AF" />
      <Rect x="52" y="54" width="8" height="38" rx="3" fill="#EAB308" />
      <Path d="M70 20 l6 30 l6 -30" stroke="#6B7280" strokeWidth="5" fill="none" />
      <Rect x="68" y="50" width="7" height="40" rx="3" fill="#F59E0B" transform="rotate(-8 72 70)" />
      <Rect x="78" y="50" width="7" height="40" rx="3" fill="#111" stroke="#F59E0B" transform="rotate(8 82 70)" />
    </G>
  ),
  paint: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      <Rect x="6" y="40" width="38" height="44" rx="3" fill="#D1D5DB" />
      <Ellipse cx="25" cy="40" rx="19" ry="5" fill="#9CA3AF" />
      <Rect x="30" y="28" width="30" height="34" rx="3" fill="#2563EB" />
      <Ellipse cx="45" cy="28" rx="15" ry="4" fill="#60A5FA" />
      {['#EF4444', '#F97316', '#FACC15', '#22C55E', '#3B82F6', '#A855F7'].map((c, i) => (
        <Rect key={c} x={62 + i * 4} y={20 + i * 2} width="10" height="44" rx="2" fill={c} transform={`rotate(${i * 8 - 10} ${67 + i * 4} 64)`} />
      ))}
      <Polygon points="20,12 34,6 36,10 22,16" fill="#FACC15" />
      <Rect x="26" y="14" width="4" height="22" fill="#78350F" />
    </G>
  ),
  tap: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      <Rect x="14" y="22" width="16" height="40" rx="4" fill="#C9CDD2" />
      <Path d="M30 34 h32 a12 12 0 0 1 12 12 v8 h-10 v-6 a4 4 0 0 0 -4 -4 h-30 z" fill="#E5E7EB" />
      <Rect x="40" y="22" width="14" height="12" rx="3" fill="#9CA3AF" />
      <Rect x="36" y="15" width="34" height="7" rx="3.5" fill="#D1D5DB" />
      <Rect x="66" y="58" width="6" height="26" rx="3" fill="#60A5FA" opacity={0.7} />
      <Ellipse cx="69" cy="88" rx="18" ry="3.5" fill="#1E3A5F" />
      <Rect x="17" y="24" width="4" height="36" fill="#F8FAFC" opacity={0.5} />
    </G>
  ),
  lock: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      <Path d="M34 46 V32 a16 16 0 0 1 32 0 V46" stroke="#C0C4CA" strokeWidth="7" fill="none" />
      <Rect x="22" y="44" width="56" height="44" rx="7" fill="#C9A227" />
      <Rect x="27" y="48" width="8" height="36" rx="3" fill="#F3D772" opacity={0.55} />
      <Circle cx="50" cy="62" r="5.5" fill="#3F2F07" />
      <Rect x="48" y="64" width="4" height="12" rx="1.5" fill="#3F2F07" />
    </G>
  ),
  screws: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      {[
        [16, 14, -30], [44, 22, -10], [72, 12, 20], [22, 54, 15], [56, 56, -25], [80, 52, 5],
      ].map(([x, y, r], i) => (
        <G key={i} transform={`rotate(${r} ${x + 6} ${y + 16})`}>
          <Rect x={x} y={y} width="12" height="4" rx="2" fill="#E5E7EB" />
          <Rect x={x + 4} y={y + 4} width="4" height="24" fill="#9CA3AF" />
          {[8, 13, 18, 23].map(d => (
            <Rect key={d} x={x + 3} y={y + d} width="6" height="1.4" fill="#D1D5DB" />
          ))}
          <Path d={`M${x + 4} ${y + 28} l2 6 l2 -6z`} fill="#9CA3AF" />
        </G>
      ))}
    </G>
  ),
  hinge: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      <Rect x="16" y="22" width="32" height="56" rx="3" fill="#C0C4CA" />
      <Rect x="52" y="22" width="32" height="56" rx="3" fill="#9EA3AA" />
      <Rect x="45" y="18" width="10" height="64" rx="5" fill="#E5E7EB" />
      {[[32, 34], [32, 66], [68, 34], [68, 66]].map(([x, y]) => (
        <Circle key={`${x}${y}`} cx={x} cy={y} r="4" fill="#7C8188" />
      ))}
      <Rect x="19" y="24" width="5" height="52" fill="#F8FAFC" opacity={0.35} />
    </G>
  ),
  mcb: (
    <G>
      <Rect width="100" height="100" fill={TILE} />
      <Rect x="18" y="12" width="64" height="76" rx="4" fill="#F3F4F6" />
      <Rect x="24" y="18" width="52" height="10" rx="2" fill="#B91C1C" />
      <Rect x="18" y="40" width="64" height="22" fill="#E5E7EB" />
      <Rect x="28" y="43" width="14" height="16" rx="2" fill="#1F2937" />
      <Rect x="58" y="43" width="14" height="16" rx="2" fill="#1F2937" />
      <Rect x="28" y="43" width="14" height="7" rx="2" fill="#374151" />
      <Rect x="58" y="43" width="14" height="7" rx="2" fill="#374151" />
      {[32, 68].map(x => (
        <G key={x}>
          <Circle cx={x} cy="76" r="5" fill="#D1D5DB" />
          <Path d={`M${x - 3} 76 h6`} stroke="#6B7280" strokeWidth="1.5" />
        </G>
      ))}
    </G>
  ),
};

const LOGO = require('./assets/hardvo-logo.png');
const LOGO_RATIO = 1000 / 285;

/** Official HARDVO wordmark (transparent PNG). `height` sets the rendered logo height. */
export function Logo({ height = 56, style }: { height?: number; style?: StyleProp<ImageStyle> }) {
  return (
    <Image
      source={LOGO}
      style={[{ height, width: height * LOGO_RATIO, alignSelf: 'center' }, style]}
      resizeMode="contain"
      accessibilityLabel="HARDVO — Hardware delivered fast"
    />
  );
}

export function PromoBanner({ variant, onPress }: { variant: 'home' | 'lights'; onPress?: () => void }) {
  if (variant === 'home') {
    return (
      <Pressable onPress={onPress} style={[s.banner, { height: 150 }]}>
        <View style={{ flex: 1, padding: 14, justifyContent: 'center' }}>
          <Text style={s.bannerKicker}>COMPLETE HARDWARE SOLUTIONS</Text>
          <Text style={s.bannerTitle}>FOR YOUR</Text>
          <Text style={[s.bannerTitle, { color: C.yellow, fontSize: 26 }]}>DREAM HOME</Text>
          <Text style={s.bannerMeta}>Quality Products | Trusted Brands | Better Living</Text>
          <View style={s.shopNow}>
            <Text style={s.shopNowText}>SHOP NOW →</Text>
          </View>
        </View>
        <View style={{ width: '42%' }}>
          <Svg width="100%" height="100%" viewBox="0 0 100 100">
            <Path d="M10 50 L50 15 L90 50" stroke={C.yellow} strokeWidth="7" fill="none" strokeLinejoin="round" />
            <Rect x="44" y="34" width="5" height="5" fill={C.yellow} />
            <Rect x="51" y="34" width="5" height="5" fill={C.yellow} />
            <Rect x="44" y="41" width="5" height="5" fill={C.yellow} />
            <Rect x="51" y="41" width="5" height="5" fill={C.yellow} />
            <Ellipse cx="50" cy="88" rx="46" ry="8" fill="#1F1F1F" />
            <Rect x="14" y="55" width="16" height="22" rx="2" fill="#E5E7EB" />
            <Rect x="33" y="60" width="14" height="24" rx="2" fill="#2563EB" />
            <Rect x="50" y="56" width="12" height="28" rx="2" fill="#F3F4F6" />
            <Rect x="65" y="64" width="12" height="20" rx="2" fill="#EF4444" />
            <Circle cx="84" cy="74" r="9" fill={C.yellow} />
          </Svg>
        </View>
      </Pressable>
    );
  }
  return (
    <Pressable onPress={onPress} style={[s.banner, { height: 86 }]}>
      <ProductArt art="lights" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }]} />
      <View style={{ paddingLeft: '35%', justifyContent: 'center', flex: 1 }}>
        <Text style={[s.bannerKicker, { color: C.yellow }]}>FESTIVE SPECIAL</Text>
        <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '800' }}>Decorative Lights</Text>
        <Text style={{ color: '#ddd', fontSize: 11 }}>Brighten Your Celebrations</Text>
        <View style={[s.shopNow, { marginTop: 5 }]}>
          <Text style={s.shopNowText}>SHOP NOW →</Text>
        </View>
      </View>
      <View style={s.diya}>
        <View style={s.flame} />
        <View style={s.diyaBowl} />
      </View>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  circle: {
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 12,
  },
  hTitle: { color: C.text, fontSize: 24, fontWeight: '800' },
  hSub: { color: C.muted, fontSize: 14, marginTop: 2 },
  btn: {
    height: 56,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  btnText: { fontSize: 17, fontWeight: '800' },
  label: {
    color: C.muted,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  cartBar: {
    backgroundColor: C.yellow,
    borderRadius: 18,
    paddingHorizontal: 20,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 12,
  },
  cartBarSmall: { color: C.dark, fontSize: 13, fontWeight: '700' },
  cartBarBig: { color: C.dark, fontSize: 18, fontWeight: '900' },
  cartBarCta: { color: C.dark, fontSize: 18, fontWeight: '800' },
  addBtn: {
    borderWidth: 1.5,
    borderColor: C.yellow,
    borderRadius: 12,
    height: 40,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { color: C.accent, fontWeight: '800', fontSize: 15 },
  imageAddBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#FF2D72',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
    shadowColor: '#000000',
    shadowOpacity: 0.22,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  imageAddText: { color: '#F20D5B', fontWeight: '900', fontSize: 10, letterSpacing: 0 },
  soldOutBtn: { backgroundColor: '#F1F2F4', borderColor: '#E3E5E8', borderWidth: 1.5 },
  stepper: {
    backgroundColor: C.yellow,
    borderRadius: 12,
    height: 40,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minWidth: 92,
  },
  stepperText: { color: C.dark, fontWeight: '800', fontSize: 16 },
  banner: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: '#070707',
    flexDirection: 'row',
  },
  bannerKicker: { color: '#FFFFFF', fontSize: 8, fontWeight: '800', letterSpacing: 0.8 },
  bannerTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '900', lineHeight: 26 },
  bannerMeta: { color: '#ddd', fontSize: 8, marginTop: 4 },
  shopNow: {
    backgroundColor: C.yellow,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'flex-start',
    marginTop: 10,
  },
  shopNowText: { color: C.dark, fontSize: 9, fontWeight: '900' },
  diya: { position: 'absolute', right: 22, bottom: 14, alignItems: 'center' },
  flame: {
    width: 10,
    height: 20,
    borderRadius: 6,
    backgroundColor: '#FDE68A',
    shadowColor: '#F59E0B',
    shadowOpacity: 1,
    shadowRadius: 10,
    elevation: 8,
  },
  diyaBowl: {
    width: 44,
    height: 16,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    backgroundColor: '#C2410C',
    marginTop: 2,
  },
});
