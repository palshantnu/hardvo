import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { BackBtn, Btn, Header, notify, ProductImage, Screen, SectionLabel, useBottomInset } from '../components';
import { COUPON, getProduct, ORDER_STAGES, STAGE_SUB, WHATSAPP } from '../data';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { Bill, Line as CartLine, Order, Quote, useStore } from '../store';
import { ApiError, errorMessage } from '../api/client';
import { useApi, useAudience, useCachedApi } from '../api/hooks';
import { fetchHomeRaw, mapHome, offerLabel } from '../api/catalog';
import { GeoAddress, LocationError, locateMe, mapImageUrl } from '../api/geo';
import { C, rupee } from '../theme';
import { Card, Chip, Empty, Field, LineThumbs, partnerLabel, pctOff, ProductRail, Radio, SectionHead, TabBar, useRequireLogin } from '../ui';
import { callAvailable, callEngine } from '../call';

const openWhatsApp = (text = 'Hi HARDVO, I need help with my order') =>
  Linking.openURL(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`).catch(() =>
    notify('WhatsApp not available'),
  );

const methodName = (id: string) =>
  ({ upi: 'UPI', card: 'Card', net: 'Net banking', netbanking: 'Net banking', wallet: 'Wallet', online: 'Online payment', cod: 'Cash on delivery' } as Record<string, string>)[id] ?? id;

/** Online payment needs the Razorpay SDK in the app; until it's added only Cash on Delivery is offered. */
const ONLINE_PAYMENT_IN_APP = false;

const addrLine = (a: { line1: string; line2: string; pincode: string }) =>
  [[a.line1, a.line2].filter(Boolean).join(', '), a.pincode].filter(Boolean).join(' – ');

const problemText = (problem: string) =>
  ({
    OUT_OF_STOCK: 'out of stock',
    INSUFFICIENT_STOCK: 'requested quantity is unavailable; reduce the quantity',
    PRODUCT_UNAVAILABLE: 'no longer available',
    VARIANT_UNAVAILABLE: 'this size is no longer available',
    VARIANT_REQUIRED: 'choose a size',
    NO_PRICE: 'not for sale right now',
  } as Record<string, string>)[problem] ?? 'unavailable';

/* ---------- Bill breakdown (36, 39) ---------- */

function BillCard({ b, title = 'BILL DETAILS' }: { b: Bill; title?: string }) {
  const { isPartner, user } = useStore();
  return (
    <Card style={{ padding: 20, marginTop: 14 }}>
      <SectionLabel>{title}</SectionLabel>
      <Row label={`Products (${b.units} unit${b.units === 1 ? '' : 's'}) · MRP`} value={rupee(b.mrpTotal)} />
      {b.productDiscount > 0 && (
        <Row
          label={isPartner ? `${partnerLabel(user.partnerType)} partner discount` : 'Product discount'}
          value={`−${rupee(b.productDiscount)}`}
          color={C.green}
        />
      )}
      {b.coupon > 0 && <Row label={`Coupon (${b.couponCode ?? COUPON.code})`} value={`−${rupee(b.coupon)}`} color={C.green} />}
      <Row
        label="Delivery charges"
        value={b.delivery ? rupee(b.delivery) : 'FREE'}
        color={b.delivery ? undefined : C.green}
      />
      {b.tip ? <Row label="Delivery tip" value={rupee(b.tip)} /> : null}
      <Row label="GST (included in price)" value={rupee(b.gst)} muted />
      <View style={st.divider} />
      <View style={st.row}>
        <Text style={st.payLabel}>Final amount</Text>
        <Text style={st.payLabel}>{rupee(b.toPay)}</Text>
      </View>
      {b.productDiscount + b.coupon > 0 && (
        <View style={st.saveBanner}>
          <Icon name="tag" size={16} color={C.green} />
          <Text style={{ color: C.green, fontWeight: '700' }}>You save {rupee(b.productDiscount + b.coupon)} on this order</Text>
        </View>
      )}
    </Card>
  );
}

function Row({ label, value, color, muted }: { label: string; value: string; color?: string; muted?: boolean }) {
  return (
    <View style={st.row}>
      <Text style={[st.rowLabel, muted && { color: C.dim, fontSize: 14 }]}>{label}</Text>
      <Text style={[st.rowValue, color ? { color } : null, muted && { color: C.dim, fontSize: 14 }]}>{value}</Text>
    </View>
  );
}

/** Lines whose quantity can't be fulfilled from current stock (35). */
const stockIssues = (lines: CartLine[]) => lines.filter(l => !!l.problem || getProduct(l.id).stock <= 0 || getProduct(l.id).hasVariants);

/* ---------- Coupon box — same flow as the website cart ---------- */

function CouponBox({ itemTotal, discount }: { itemTotal: number; discount: number }) {
  const { couponCode, applyCoupon, couponError, couponOffer, offers, loggedIn } = useStore();
  const [showCoupons, setShowCoupons] = useState(false);
  const [text, setText] = useState(couponCode ?? '');
  useEffect(() => setText(couponCode ?? ''), [couponCode]);
  const min = Number(couponOffer?.minOrderAmount ?? 0);
  const short = couponCode && couponOffer && min > itemTotal ? Math.ceil(min - itemTotal) : 0;
  const applied = !!couponCode && !short && !couponError && (discount > 0 || !loggedIn);
  const unknown = !!couponCode && !couponOffer && !loggedIn;

  return (
    <Card style={{ padding: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="gift" size={20} color={C.accent} />
        <Text style={{ color: C.text, fontSize: 18, fontWeight: '800', flex: 1 }}>Coupons & offers</Text>
        <Pressable hitSlop={10} onPress={() => setShowCoupons(true)}>
          <Text style={{ color: C.accent, fontWeight: '800', fontSize: 14 }}>View all ›</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={offers[0]?.code ?? 'Coupon code'}
          placeholderTextColor={C.dim}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={() => applyCoupon(text)}
          style={st.couponInput}
        />
        {couponCode ? (
          <Pressable style={[st.couponBtn, { backgroundColor: C.border }]} onPress={() => applyCoupon(null)}>
            <Text style={{ color: C.text, fontWeight: '800' }}>Remove</Text>
          </Pressable>
        ) : (
          <Pressable style={st.couponBtn} onPress={() => (text.trim() ? applyCoupon(text) : notify('Enter a coupon code'))}>
            <Text style={{ color: C.dark, fontWeight: '800' }}>Apply</Text>
          </Pressable>
        )}
      </View>

      {short > 0 ? (
        <View style={st.unlock}>
          <Text style={{ color: '#9A3412', fontSize: 14, fontWeight: '600' }}>
            🛒 Add <Text style={{ fontWeight: '900' }}>{rupee(short)}</Text> more to unlock coupon <Text style={{ fontWeight: '900' }}>{couponCode}</Text>
          </Text>
          <View style={st.unlockTrack}>
            <View style={[st.unlockFill, { width: `${Math.min(100, (itemTotal / min) * 100)}%` }]} />
          </View>
          <Text style={{ color: C.text, fontSize: 15, fontWeight: '800', marginTop: 10 }}>⚡ Almost there!</Text>
          <Text style={{ color: C.muted, fontSize: 13, marginTop: 4 }}>
            Add {rupee(short)} more to use coupon {couponCode}
          </Text>
        </View>
      ) : couponError || unknown ? (
        <View style={[st.unlock, { borderColor: C.red }]}>
          <Text style={{ color: C.red, fontSize: 14, fontWeight: '700' }}>{couponError ?? 'Log in to apply this coupon'}</Text>
        </View>
      ) : applied ? (
        <View style={[st.unlock, { borderColor: C.green, backgroundColor: 'rgba(34,197,94,0.08)' }]}>
          <Text style={{ color: C.green, fontSize: 14, fontWeight: '800' }}>
            ✓ {couponCode} applied{discount > 0 ? ` · you save ${rupee(discount)}` : ''}
          </Text>
        </View>
      ) : null}

      {/* One-tap coupons, like Zepto / Blinkit: no need to open Offers and copy a code. */}
      <OfferChips onPick={code => applyCoupon(code)} active={couponCode} />

      <AvailableCouponsModal
        visible={showCoupons}
        onClose={() => setShowCoupons(false)}
        activeCode={couponCode}
        onApply={code => {
          setShowCoupons(false);
          applyCoupon(code);
        }}
      />
    </Card>
  );
}

/** Public coupons as tappable cards. */
function OfferChips({ onPick, active }: { onPick: (code: string) => void; active?: string | null }) {
  const { offers } = useStore();
  if (!offers.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14, marginHorizontal: -18 }} contentContainerStyle={{ paddingHorizontal: 18, gap: 10 }}>
      {offers.slice(0, 8).map(o => {
        const on = !!active && active.toLowerCase() === o.code.toLowerCase();
        return (
          <Pressable key={o.id} onPress={() => onPick(o.code)} style={[st.offerChip, on && { borderColor: C.green, backgroundColor: 'rgba(34,197,94,0.08)' }]}>
            <Text style={{ color: on ? C.green : C.red, fontWeight: '900', fontSize: 15 }}>{offerLabel(o).toUpperCase()}</Text>
            <Text style={{ color: C.text, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
              {o.minOrderAmount ? `On orders above ${rupee(Number(o.minOrderAmount))}` : o.name || 'On your order'}
            </Text>
            <View style={st.offerCode}>
              <Text style={{ color: C.dark, fontWeight: '900', fontSize: 12, letterSpacing: 1 }}>{o.code.toUpperCase()}</Text>
              <Text style={{ color: on ? C.green : C.accent, fontWeight: '800', fontSize: 12 }}>{on ? 'APPLIED' : 'APPLY'}</Text>
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Website-style "Available Coupons" popup — the live Coupons table, tap APPLY to use one. */
function AvailableCouponsModal({
  visible,
  onClose,
  activeCode,
  onApply,
}: {
  visible: boolean;
  onClose: () => void;
  activeCode?: string | null;
  onApply: (code: string) => void;
}) {
  const { offers } = useStore();
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={cm.backdrop} onPress={onClose}>
        {/* Inner press catcher so taps inside the sheet don't close it. */}
        <Pressable style={cm.sheet} onPress={() => undefined}>
          <View style={cm.header}>
            <Text style={cm.headerTitle}>🎁  Available Coupons</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Icon name="x" size={22} color="#FFFFFF" />
            </Pressable>
          </View>
          <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ padding: 16, gap: 14 }} showsVerticalScrollIndicator={false}>
            {offers.length === 0 ? (
              <Text style={cm.empty}>No coupons right now — check back soon.</Text>
            ) : (
              offers.map(o => {
                const isPct = /perc|%/i.test(o.discountType);
                const on = !!activeCode && activeCode.toLowerCase() === o.code.toLowerCase();
                return (
                  <View key={o.id} style={cm.card}>
                    <View style={{ flex: 1, gap: 7 }}>
                      <View style={cm.codeChip}>
                        <Text style={cm.codeChipText}>{o.code}</Text>
                      </View>
                      <Text style={cm.cardTitle}>{o.name || offerLabel(o)}</Text>
                      {o.minOrderAmount ? <Text style={cm.cardMin}>Min Order ₹ {Number(o.minOrderAmount).toFixed(2)}</Text> : null}
                      <Text style={cm.cardPct}>
                        {isPct ? `Percentage : ${Number(o.discountValue).toFixed(2)}` : `Flat : ₹ ${Number(o.discountValue).toFixed(2)}`}
                        {o.maxDiscount ? `  ·  up to ₹${Number(o.maxDiscount)}` : ''}
                      </Text>
                    </View>
                    <Pressable style={[cm.applyBtn, on && cm.appliedBtn]} onPress={() => onApply(o.code)}>
                      <Text style={cm.applyText}>{on ? 'APPLIED' : 'APPLY'}</Text>
                    </Pressable>
                  </View>
                );
              })
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const cm = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 520, alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: 20, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#234B55', paddingHorizontal: 18, paddingVertical: 16 },
  headerTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  empty: { color: '#6B7280', fontSize: 15, textAlign: 'center', paddingVertical: 24 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#D5D5D5', borderRadius: 16, padding: 16, backgroundColor: '#FFFFFF' },
  codeChip: { alignSelf: 'flex-start', backgroundColor: '#FDECD3', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 },
  codeChipText: { color: '#E8821E', fontWeight: '800', fontSize: 15 },
  cardTitle: { color: '#1A1A1A', fontWeight: '800', fontSize: 17 },
  cardMin: { color: '#6B7280', fontSize: 14 },
  cardPct: { color: '#16A34A', fontWeight: '800', fontSize: 14 },
  applyBtn: { backgroundColor: '#EC8B2F', borderRadius: 22, paddingHorizontal: 26, paddingVertical: 12 },
  appliedBtn: { backgroundColor: '#16A34A' },
  applyText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15, letterSpacing: 0.5 },
});

/** Guests don't see prices, but they can see which coupons they'll get after logging in. */
function GuestOffers() {
  const nav = useNav();
  const { offers, couponCode, applyCoupon } = useStore();
  // Back to this same cart after OTP (not a second Cart on top of it).
  const login = (reason: string) => nav.push('Login', { returnTo: nav.stack, reason });
  return (
    <Card style={{ padding: 18 }}>
      <Pressable onPress={() => login('Log in to see prices')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Icon name="lock" size={22} color={C.accent} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>Log in to see prices</Text>
          <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>Your cart is saved. Verify your mobile number to see prices, offers and the total.</Text>
        </View>
      </Pressable>
      <Btn title="Log in with OTP" icon="arrow-right" style={{ marginTop: 14 }} onPress={() => login('Log in to see prices')} />
      {offers.length > 0 && (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 }}>
            <Icon name="gift" size={18} color={C.accent} />
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '800', flex: 1 }}>Coupons & offers</Text>
          </View>
          <Text style={{ color: C.muted, fontSize: 13, marginTop: 4 }}>Tap one — it is applied as soon as you log in.</Text>
          <OfferChips
            active={couponCode}
            onPick={code => {
              applyCoupon(code);
              login('Log in to apply this coupon');
            }}
          />
        </>
      )}
    </Card>
  );
}

/**
 * "Before you pay" suggestions: deals and popular items from OTHER categories than what's in the cart,
 * taken from the home page data (already saved on the phone, so it shows instantly).
 */
function CartSuggestions() {
  const { lines, showPrices } = useStore();
  const aud = useAudience();
  const home = useCachedApi(`${aud}:home`, fetchHomeRaw, mapHome);
  const inCart = new Set(lines.map(l => l.id));
  const inCartBase = new Set(lines.map(l => l.id.split('-')[0]));
  const cartCats = new Set(lines.map(l => getProduct(l.id).category).filter(Boolean));
  const seen = new Set<string>();
  const pool = [...(home.data?.topSelling ?? []), ...(home.data?.featured ?? []), ...(home.data?.sections ?? []).flatMap(s => s.items)].filter(p => {
    if (seen.has(p.id) || inCart.has(p.id) || inCartBase.has(p.id.split('-')[0]) || p.stock <= 0) return false;
    seen.add(p.id);
    return true;
  });
  const otherCats = pool.filter(p => !cartCats.has(p.category));
  const deals = (showPrices ? [...otherCats].filter(p => pctOff(p.price, p.mrp) > 0).sort((a, b) => pctOff(b.price, b.mrp) - pctOff(a.price, a.mrp)) : []).slice(0, 12);
  const dealIds = new Set(deals.map(p => p.id));
  const more = (otherCats.length >= 4 ? otherCats : pool).filter(p => !dealIds.has(p.id)).slice(0, 12);
  if (!deals.length && !more.length) return null;
  return (
    <View>
      {deals.length > 0 && (
        <>
          <SectionHead title="Top deals for you" icon="tag" sub="Add before you pay — biggest discounts first" />
          <ProductRail items={deals} />
        </>
      )}
      {more.length > 0 && (
        <>
          <SectionHead title="You might also need" icon="zap" sub="Popular picks from other categories" />
          <ProductRail items={more} />
        </>
      )}
    </View>
  );
}

/* ---------- 32–36 · Cart ---------- */

export function CartScreen() {
  const nav = useNav();
  const { lines, bill, couponCode, add, remove, removeLine, setQty, isPartner, user, priceOf, loggedIn, refreshCart, showPrices, requestMode, placeRequest } = useStore();
  // Latest prices / stock from the server whenever the cart opens.
  useEffect(() => {
    if (loggedIn) refreshCart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const bottom = useBottomInset();
  const requireLogin = useRequireLogin();
  const issues = stockIssues(lines);
  const [requesting, setRequesting] = useState(false);
  const submitRequest = async () => {
    if (requesting) return;
    setRequesting(true);
    try {
      await placeRequest();
      notify('Request placed — HARDVO will confirm your price shortly.');
      nav.reset('Orders');
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      setRequesting(false);
    }
  };

  if (!lines.length) {
    return (
      <Screen>
        <Header title="Your cart" subtitle="No items yet" />
        <Empty
          icon="cart"
          title="Your cart is empty"
          sub="Add pipes, switches, tools and more — delivered in 8 minutes."
          action={<Btn title="Start shopping" style={{ marginTop: 24, alignSelf: 'stretch' }} onPress={() => nav.reset('Home')} />}
        />
      </Screen>
    );
  }

  const cartTotal = Math.max(0, bill.itemTotal - bill.coupon);

  return (
    <Screen>
      <Header title="Your cart" subtitle={`${bill.count} items · ${bill.units} units`} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {issues.length > 0 && (
          <View style={st.issueBanner}>
            <Icon name="alert" size={20} color={C.red} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontWeight: '800', fontSize: 15 }}>
                {issues.length} item{issues.length > 1 ? 's need' : ' needs'} attention
              </Text>
              <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>Stock changed since you added them. Update to continue.</Text>
            </View>
          </View>
        )}


        {/* Login / coupons first, like Zepto: reachable without scrolling past a long cart. */}
        <View style={{ marginBottom: 14 }}>
        {requestMode ? (
          <Card style={{ padding: 20 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Icon name="file" size={22} color={C.accent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>Place a request</Text>
                <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>HARDVO will review your items, set your price and confirm the order. You'll see it in Orders as "Placed order".</Text>
              </View>
            </View>
          </Card>
        ) : !showPrices ? (
          <GuestOffers />
        ) : isPartner ? (
          <View style={[st.coupon, { marginTop: 0 }]}>
            <Icon name="shield-check" size={24} color={C.accent} />
            <View style={{ flex: 1, marginLeft: 14 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{partnerLabel(user.partnerType)} pricing applied</Text>
              <Text style={{ color: C.yellowSoft, fontSize: 14, marginTop: 2 }}>Net partner rates from HARDVO · coupons not applicable</Text>
            </View>
          </View>
        ) : (
          <CouponBox itemTotal={bill.itemTotal} discount={bill.coupon} />
        )}
        </View>

        <Card style={{ padding: 0 }}>
          {lines.map((l, i) => {
            const p = getProduct(l.id);
            const out = l.problem === 'OUT_OF_STOCK' || p.stock <= 0;
            const short = l.problem === 'INSUFFICIENT_STOCK';
            const unavailable = l.problem === 'PRODUCT_UNAVAILABLE' || l.problem === 'VARIANT_UNAVAILABLE' || l.problem === 'NO_PRICE';
            const attention = !!l.problem || out;
            return (
              <View key={l.id} style={[st.line, i > 0 && st.lineBorder]}>
                <View style={{ flexDirection: 'row' }}>
                  <Pressable onPress={() => nav.push('ProductDetail', { id: p.id })}>
                    <ProductImage p={p} style={[st.thumb, out && { opacity: 0.4 }]} />
                  </Pressable>
                  <View style={{ flex: 1, marginHorizontal: 12 }}>
                    <Text style={st.lineBrand}>{p.brand.toUpperCase()}</Text>
                    <Text style={st.lineName} numberOfLines={2}>
                      {p.name}
                    </Text>
                    <Text style={st.lineEach}>
                      {showPrices ? `${rupee(priceOf(p))} each` : requestMode ? 'Price on confirmation' : 'Log in to see price'}
                      {p.variant ? ` · ${p.variant}` : ''}
                    </Text>
                  </View>
                  {/* 34 · Remove product */}
                  <Pressable hitSlop={10} onPress={() => removeLine(l.id)} style={st.trash}>
                    <Icon name="trash" size={18} color={C.muted} />
                  </Pressable>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 }}>
                  {/* 33 · Change quantity */}
                  <View style={st.qtyBox}>
                    <Pressable onPress={() => remove(l.id)} hitSlop={8} style={st.qtyBtn}>
                      <Icon name={l.qty === 1 ? 'trash' : 'minus'} size={16} color={C.accent} />
                    </Pressable>
                    <Text style={{ color: C.text, fontWeight: '800', fontSize: 16, minWidth: 26, textAlign: 'center' }}>{l.qty}</Text>
                    <Pressable
                      onPress={() => (out ? notify('This item is out of stock') : add(l.id))}
                      hitSlop={8}
                      style={[st.qtyBtn, out && { opacity: 0.3 }]}>
                      <Icon name="plus" size={16} color={C.accent} />
                    </Pressable>
                  </View>
                  {showPrices ? <Text style={st.lineTotal}>{rupee(priceOf(p) * l.qty)}</Text> : null}
                </View>
                {attention && (
                  <View style={st.lineIssue}>
                    <Icon name="alert" size={15} color={C.red} />
                    <Text style={{ color: C.red, fontSize: 13, flex: 1 }}>
                      {out ? 'Out of stock' : short ? 'This quantity is unavailable. Reduce it to continue.' : unavailable ? 'This item is unavailable.' : 'Please review this item.'}
                    </Text>
                    <Text
                      style={{ color: C.accent, fontWeight: '800', fontSize: 13 }}
                      onPress={() => (out || unavailable ? removeLine(l.id) : setQty(l.id, Math.max(0, l.qty - 1)))}>
                      {out || unavailable ? 'Remove' : 'Reduce quantity'}
                    </Text>
                  </View>
                )}
              </View>
            );
          })}
        </Card>

        <Pressable style={st.addMore} onPress={() => nav.reset('Home')}>
          <Icon name="plus" size={16} color={C.accent} />
          <Text style={{ color: C.accent, fontWeight: '700' }}>Add more items</Text>
        </Pressable>


        {/* 36 · Cart total — same as the website: subtotal, coupon, total. Delivery is added at checkout. */}
        {showPrices && (
        <Card style={{ padding: 20, marginTop: 14 }}>
          <Row label="Subtotal" value={rupee(bill.itemTotal)} />
          {bill.coupon > 0 && <Row label={`Coupon (${couponCode ?? COUPON.code})`} value={`−${rupee(bill.coupon)}`} color={C.green} />}
          <View style={st.divider} />
          <View style={st.row}>
            <Text style={st.payLabel}>Total</Text>
            <Text style={[st.payLabel, { color: C.accent }]}>{rupee(cartTotal)}</Text>
          </View>
          {bill.productDiscount > 0 && (
            <Text style={{ color: C.green, fontSize: 13, fontWeight: '700', marginTop: 8 }}>
              You save {rupee(bill.productDiscount + bill.coupon)} vs MRP
            </Text>
          )}
          <Text style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>Prices include GST. Delivery charges, if any, are added at checkout.</Text>
        </Card>
        )}

        <CartSuggestions />

        <Text style={st.chat}>
          Prefer to chat?{' '}
          <Text style={st.chatLink} onPress={() => openWhatsApp('Hi HARDVO, I want to place an order')}>
            Order on WhatsApp
          </Text>
        </Text>
      </ScrollView>

      <View style={[st.footer, { paddingBottom: bottom + 16 }]}>
        {showPrices ? (
          <View style={{ marginRight: 18 }}>
            <Text style={{ color: C.muted, fontSize: 14 }}>Total</Text>
            <Text style={{ color: C.text, fontSize: 24, fontWeight: '900' }}>{rupee(cartTotal)}</Text>
          </View>
        ) : null}
        <Btn
          title={
            issues.length
              ? 'Fix stock issues'
              : requestMode
              ? requesting
                ? 'Placing request…'
                : 'Place request'
              : showPrices
              ? 'Proceed to checkout'
              : 'Log in to see total'
          }
          icon={requesting ? undefined : 'arrow-right'}
          style={[{ flex: 1 }, issues.length > 0 && { backgroundColor: C.raised }]}
          textStyle={issues.length ? { color: C.muted } : undefined}
          onPress={() =>
            issues.length
              ? notify('Update the highlighted items first')
              : requestMode
              ? submitRequest()
              : requireLogin({ name: 'Checkout' }, 'Log in to place your order')
          }
        />
      </View>
    </Screen>
  );
}

/* ---------- 37–39 · Checkout ---------- */

function useCheckoutLines(): { lines: CartLine[]; buyNow?: string; setQ?: (n: number) => void } {
  const nav = useNav();
  const { lines } = useStore();
  const buyNow: string | undefined = nav.route.params?.buyNow;
  const [q, setQ] = useState<number>(nav.route.params?.qty ?? 1);
  return buyNow ? { lines: [{ id: buyNow, qty: q }], buyNow, setQ } : { lines };
}

/** Server price summary for the cart or a Buy Now item (module 39 / 40). Falls back to the local estimate while loading. */
function useQuote(lines: CartLine[], buyNow?: string) {
  const { quote, billFor, couponCode, addressId } = useStore();
  // Re-quote when the coupon CODE changes (not just on/off), so switching coupons at checkout updates the total.
  const q = useApi<Quote>(() => quote(buyNow ? { id: buyNow, qty: lines[0]?.qty ?? 1 } : undefined), [
    buyNow,
    buyNow ? lines[0]?.qty : lines.map(l => `${l.id}:${l.qty}`).join(','),
    couponCode,
    addressId,
  ]);
  return { bill: q.data?.bill ?? billFor(lines), quote: q.data, loading: q.loading, error: q.error, reload: q.reload };
}

export function CheckoutScreen() {
  const nav = useNav();
  const { address, contact, setContact, priceOf, addresses, refreshAddresses, isPartner, requestMode } = useStore();
  const { lines, buyNow, setQ } = useCheckoutLines();
  const [name, setName] = useState(contact.name);
  const [phone, setPhone] = useState(contact.phone);
  const bottom = useBottomInset();
  const { bill: b, quote: qt, loading } = useQuote(lines, buyNow);
  const problems = qt?.problems ?? [];
  useEffect(() => {
    refreshAddresses().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const next = () => {
    if (!address.id) {
      notify('Add a delivery address first');
      nav.push('Addresses', { select: true });
      return;
    }
    if (problems.length) {
      notify('Some items are unavailable. Update your cart to continue.');
      return;
    }
    if (name.trim().length < 2 || phone.replace(/\D/g, '').length !== 10) {
      notify('Enter a contact name and 10-digit phone number');
      return;
    }
    setContact({ name: name.trim(), phone: phone.replace(/\D/g, '') });
    nav.push('Payment', { buyNow, qty: lines[0]?.qty });
  };

  return (
    <Screen>
      <Header title="Checkout" subtitle={buyNow ? 'Buy now · 1 product' : `${b.count} items`} />
      <Steps at={1} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
        {/* 37 · Delivery address */}
        <SectionLabel style={{ marginBottom: 10 }}>DELIVERY ADDRESS</SectionLabel>
        {address.id ? (
          <Card style={st.addrCard}>
            <View style={st.pinBox}>
              <Icon name="pin" size={22} color={C.accent} />
            </View>
            <View style={{ flex: 1, marginLeft: 14 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>{address.label}</Text>
                <View style={st.etaPill}>
                  <Icon name="zap" size={11} color={C.dark} />
                  <Text style={{ color: C.dark, fontSize: 11, fontWeight: '800' }}>8 min</Text>
                </View>
              </View>
              <Text style={{ color: C.muted, fontSize: 14, marginTop: 3 }} numberOfLines={2}>
                {addrLine(address)}
              </Text>
            </View>
            <Text style={{ color: C.accent, fontWeight: '700', fontSize: 15 }} onPress={() => nav.push('Addresses', { select: true })}>
              Change
            </Text>
          </Card>
        ) : (
          <Pressable style={[st.addrCard, st.addAddr]} onPress={() => nav.push('Addresses', { select: true })}>
            <Icon name="plus" size={20} color={C.accent} />
            <Text style={{ color: C.accent, fontWeight: '800', fontSize: 15, flex: 1, marginLeft: 10 }}>
              {addresses.length ? 'Choose a delivery address' : 'Add a delivery address'}
            </Text>
            <Icon name="chevron-right" size={18} color={C.accent} />
          </Pressable>
        )}

        {/* 38 · Contact details */}
        <SectionLabel style={{ marginTop: 24 }}>CONTACT FOR THIS ORDER</SectionLabel>
        <Field label="FULL NAME" value={name} onChangeText={setName} placeholder="Who will receive it?" />
        <Field
          label="PHONE NUMBER"
          value={phone}
          onChangeText={t => setPhone(t.replace(/\D/g, '').slice(0, 10))}
          keyboardType="number-pad"
          placeholder="10-digit mobile"
        />
        <Text style={{ color: C.dim, fontSize: 12, marginTop: 8 }}>The rider will call this number and ask for the delivery OTP.</Text>

        {/* Items */}
        <SectionLabel style={{ marginTop: 24, marginBottom: 10 }}>ITEMS</SectionLabel>
        <Card>
          {buyNow ? (
            (() => {
              const p = getProduct(buyNow);
              return (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <ProductImage p={p} style={st.thumb} />
                  <View style={{ flex: 1, marginHorizontal: 12 }}>
                    <Text style={st.lineName} numberOfLines={2}>
                      {p.name}
                    </Text>
                    <Text style={st.lineEach}>
                      {rupee(priceOf(p))} each{p.variant ? ` · ${p.variant}` : ''}
                    </Text>
                  </View>
                  <View style={st.qtyBox}>
                    <Pressable style={st.qtyBtn} onPress={() => setQ!(Math.max(1, lines[0].qty - 1))}>
                      <Icon name="minus" size={16} color={C.accent} />
                    </Pressable>
                    <Text style={{ color: C.text, fontWeight: '800', fontSize: 16, minWidth: 22, textAlign: 'center' }}>{lines[0].qty}</Text>
                    <Pressable style={st.qtyBtn} onPress={() => (p.stock <= 0 ? notify('This item is out of stock') : setQ!(lines[0].qty + 1))}>
                      <Icon name="plus" size={16} color={C.accent} />
                    </Pressable>
                  </View>
                </View>
              );
            })()
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <LineThumbs ids={lines.map(l => l.id)} />
              <Text style={{ color: C.accent, fontWeight: '700' }} onPress={nav.back}>
                Edit
              </Text>
            </View>
          )}
        </Card>

        {problems.length > 0 && (
          <Card style={{ marginTop: 14, borderColor: C.red }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>Some items need attention</Text>
            {problems.map(pr => (
              <Text key={`${pr.productId}-${pr.variantId}`} style={{ color: C.muted, marginTop: 6 }}>
                • {pr.name}: {problemText(pr.problem)}
              </Text>
            ))}
          </Card>
        )}

        {/* Coupon — apply right here before paying (same flow as the cart). Partners get net rates, so no coupon. */}
        {!isPartner && !requestMode && (
          <>
            <SectionLabel style={{ marginTop: 24, marginBottom: 10 }}>HAVE A COUPON?</SectionLabel>
            <CouponBox itemTotal={b.itemTotal} discount={b.coupon} />
          </>
        )}

        {/* 39 · Price summary */}
        <BillCard b={b} title={loading ? 'PRICE SUMMARY · UPDATING…' : 'PRICE SUMMARY'} />
      </ScrollView>
      <View style={[st.footer, { paddingBottom: bottom + 14 }]}>
        <View style={{ marginRight: 18 }}>
          <Text style={{ color: C.muted, fontSize: 14 }}>Final amount</Text>
          <Text style={{ color: C.text, fontSize: 24, fontWeight: '900' }}>{rupee(b.toPay)}</Text>
        </View>
        <Btn title={address.id ? 'Continue to pay' : 'Add address'} icon="arrow-right" style={{ flex: 1 }} onPress={next} />
      </View>
    </Screen>
  );
}

function Steps({ at }: { at: number }) {
  return (
    <View style={st.steps}>
      {['Cart', 'Address', 'Payment'].map((s, i) => (
        <React.Fragment key={s}>
          {i > 0 && <View style={[st.stepLine, i <= at && { backgroundColor: C.yellow }]} />}
          <View style={{ alignItems: 'center' }}>
            <View style={[st.stepDot, i <= at && { backgroundColor: C.yellow, borderColor: C.yellow }]}>
              {i < at ? <Icon name="check" size={12} color={C.dark} stroke={3} /> : <Text style={{ color: i === at ? C.dark : C.muted, fontWeight: '900', fontSize: 11 }}>{i + 1}</Text>}
            </View>
            <Text style={{ color: i <= at ? C.text : C.dim, fontSize: 11, marginTop: 4, fontWeight: '700' }}>{s}</Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}

/* ---------- Address book (37) ---------- */

export function AddressesScreen() {
  const nav = useNav();
  const { addresses, addressId, setAddressId, addAddress, contact, user, refreshAddresses, pinned, address } = useStore();
  const select = !!nav.route.params?.select;
  const bottom = useBottomInset();
  // From the map, or the detected / pinned location when no saved address is selected.
  const prefill: GeoAddress | undefined = nav.route.params?.prefill ?? (!address.id ? pinned ?? undefined : undefined);
  // `manual`: opened from "Type address manually" → straight to an empty form.
  const [adding, setAdding] = useState(!!prefill || !!nav.route.params?.manual);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const blank = {
    label: 'Home',
    line1: '',
    line2: '',
    landmark: '',
    pincode: '',
    name: contact.name || user.name || '',
    phone: contact.phone || user.phone || '',
    latitude: null as number | null,
    longitude: null as number | null,
  };
  /** Map / GPS result → form fields. The exact point is saved so the rider can navigate to it. */
  const fromGeo = (g: GeoAddress) => {
    const area = g.area ?? g.formattedAddress ?? '';
    const line2 = g.name && !area.toLowerCase().includes(g.name.toLowerCase()) ? `${g.name}, ${area}` : area;
    return { ...blank, line1: g.house ?? '', line2, pincode: g.pincode ?? '', latitude: g.latitude, longitude: g.longitude };
  };
  const [f, setF] = useState(prefill ? fromGeo(prefill) : blank);
  useEffect(() => {
    refreshAddresses().catch(e => notify(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!addresses.length) setAdding(true);
  }, [addresses.length]);

  const locate = async () => {
    setLocating(true);
    try {
      const g = await locateMe();
      setF({ ...fromGeo(g), label: f.label, name: f.name, phone: f.phone });
      setAdding(true);
    } catch (e) {
      notify(e instanceof LocationError ? e.message : errorMessage(e));
    } finally {
      setLocating(false);
    }
  };

  return (
    <Screen>
      <Header title={select ? 'Select address' : 'Saved addresses'} subtitle={`${addresses.length} saved`} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        <Pressable style={st.locBtn} onPress={locating ? undefined : locate}>
          {locating ? <ActivityIndicator size="small" color={C.accent} /> : <Icon name="locate" size={20} color={C.accent} />}
          <Text style={{ color: C.accent, fontWeight: '800', fontSize: 15, flex: 1 }}>{locating ? 'Finding your location…' : 'Use my current location'}</Text>
          <Icon name="chevron-right" size={18} color={C.accent} />
        </Pressable>
        <Pressable style={[st.locBtn, { marginTop: -4 }]} onPress={() => nav.push('Location')}>
          <Icon name="search" size={20} color={C.accent} />
          <Text style={{ color: C.accent, fontWeight: '800', fontSize: 15, flex: 1 }}>Search on map</Text>
          <Icon name="chevron-right" size={18} color={C.accent} />
        </Pressable>
        {addresses.map(a => {
          const on = a.id === addressId;
          return (
            <Pressable
              key={a.id}
              style={[st.addrRow, on && { borderColor: C.yellow }]}
              onPress={() => {
                setAddressId(a.id);
                if (select) {
                  nav.back();
                }
              }}>
              <Radio on={on} />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon name={a.label === 'Home' ? 'home' : a.label === 'Work' ? 'briefcase' : 'building'} size={16} color={C.text} />
                  <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>{a.label}</Text>
                  {a.isDefault ? <Text style={{ color: C.dim, fontSize: 12 }}>· Default</Text> : null}
                </View>
                <Text style={{ color: C.muted, fontSize: 14, marginTop: 4, lineHeight: 20 }}>
                  {[a.name, addrLine(a)].filter(Boolean).join(' · ')}
                </Text>
                <Text style={{ color: C.dim, fontSize: 13, marginTop: 2 }}>+91 {a.phone}</Text>
              </View>
            </Pressable>
          );
        })}

        {adding ? (
          <Card style={{ marginTop: 6 }}>
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>New address</Text>
            {f.latitude != null && f.longitude != null ? (
              <View style={st.formMap}>
                <Image source={{ uri: mapImageUrl(f.latitude, f.longitude, 400, 150, 17) }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                <View style={st.formPin}>
                  <Icon name="pin" size={32} color={C.accent} fill={C.yellowDim} />
                </View>
                <Text style={st.formMapNote}>Pinned location · the rider navigates here</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              {['Home', 'Work', 'Other'].map(l => (
                <Chip key={l} label={l} on={f.label === l} onPress={() => setF({ ...f, label: l })} />
              ))}
            </View>
            <Field label="RECEIVER'S NAME" value={f.name} onChangeText={t => setF({ ...f, name: t })} placeholder="Full name" />
            <Field
              label="RECEIVER'S PHONE"
              value={f.phone}
              onChangeText={t => setF({ ...f, phone: t.replace(/\D/g, '').slice(0, 10) })}
              keyboardType="number-pad"
              placeholder="10-digit mobile"
            />
            <Field label="HOUSE / FLAT / FLOOR" value={f.line1} onChangeText={t => setF({ ...f, line1: t })} placeholder="e.g. B-204, Tower 3" />
            <Field label="AREA / SECTOR / SOCIETY" value={f.line2} onChangeText={t => setF({ ...f, line2: t })} placeholder="e.g. Gaur City 1, Sector 4, Greater Noida West" />
            <Field label="LANDMARK (OPTIONAL)" value={f.landmark} onChangeText={t => setF({ ...f, landmark: t })} placeholder="e.g. Near Ek Murti" />
            <Field
              label="PINCODE"
              value={f.pincode}
              onChangeText={t => setF({ ...f, pincode: t.replace(/\D/g, '').slice(0, 6) })}
              keyboardType="number-pad"
              placeholder="201301"
            />
            <Btn
              title={saving ? 'Saving…' : 'Save address'}
              style={{ marginTop: 18, opacity: saving ? 0.7 : 1 }}
              onPress={async () => {
                if (saving) return;
                if (f.name.trim().length < 2 || f.phone.length !== 10 || !f.line1.trim() || f.line2.trim().length < 5 || f.pincode.length !== 6) {
                  notify('Fill in name, 10-digit phone, house, area and a 6-digit pincode');
                  return;
                }
                setSaving(true);
                try {
                  await addAddress({ ...f, name: f.name.trim(), line1: f.line1.trim(), line2: f.line2.trim(), landmark: f.landmark.trim(), isDefault: !addresses.length });
                  setAdding(false);
                  setF(blank);
                  if (select) {
                    nav.back();
                  }
                } catch (e) {
                  notify(errorMessage(e));
                } finally {
                  setSaving(false);
                }
              }}
            />
          </Card>
        ) : null}
      </ScrollView>
      {!adding && (
        <View style={[st.footer, { paddingBottom: bottom + 14 }]}>
          <Btn title="Add new address" leftIcon="plus" variant="outline" style={{ flex: 1 }} onPress={() => setAdding(true)} />
        </View>
      )}
    </Screen>
  );
}

/* ---------- 40 · Price & stock verification, 41 · Gateway, 42 · Payment verification ---------- */

const METHODS = [
  { id: 'upi', label: 'UPI', sub: 'Google Pay, PhonePe, Paytm, BHIM', icon: 'UPI' },
  { id: 'card', label: 'Credit / debit card', sub: 'Visa, Mastercard, RuPay', icon: 'card' },
  { id: 'net', label: 'Net banking', sub: 'All major Indian banks', icon: 'bank' },
  { id: 'cod', label: 'Cash on delivery', sub: 'Pay by cash or UPI at your door', icon: 'cash' },
];

export function PaymentScreen() {
  const nav = useNav();
  const { payMethod, setPayMethod, placeOrder, lines: cartLines, paymentMethods } = useStore();
  const buyNow: string | undefined = nav.route.params?.buyNow;
  const lines: CartLine[] = buyNow ? [{ id: buyNow, qty: nav.route.params?.qty ?? 1 }] : cartLines;
  const bottom = useBottomInset();
  // 40 · The server re-checks prices and stock; the amount shown is what will be charged.
  const { bill: b, quote: qt, loading: verifying, error: verifyError, reload } = useQuote(lines, buyNow);
  const [phase, setPhase] = useState<'verify' | 'gateway' | 'processing'>('verify');
  const [checks, setChecks] = useState(0);
  const issues = qt?.problems ?? [];
  const online = ONLINE_PAYMENT_IN_APP && paymentMethods.includes('ONLINE');
  const methods = METHODS.filter(m => m.id === 'cod' || online);

  useEffect(() => {
    if (!online && payMethod !== 'cod') setPayMethod('cod');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  // Step through the checks as the server answers.
  useEffect(() => {
    if (phase !== 'verify' || verifying || !qt || issues.length) {
      return;
    }
    if (checks >= 3) {
      const t = setTimeout(() => setPhase('gateway'), 400);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setChecks(c => c + 1), 300);
    return () => clearTimeout(t);
  }, [phase, checks, verifying, qt, issues.length]);

  const pay = async () => {
    setPhase('processing');
    try {
      await placeOrder(lines, !buyNow, b.toPay);
      nav.reset('Success');
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'PRICE_CHANGED' || e.status === 409)) {
        notify(e.message);
        setChecks(0);
        setPhase('verify');
        reload();
        return;
      }
      nav.replace('PaymentFailed', { buyNow, qty: lines[0]?.qty, amount: b.toPay, method: payMethod, reason: errorMessage(e) });
    }
  };

  if (phase === 'verify') {
    const steps = ['Checking latest prices', 'Confirming stock at dark store', 'Applying offers & delivery charges'];
    return (
      <Screen>
        <Header title="Verifying order" />
        <Steps at={2} />
        <View style={{ padding: 22, flex: 1 }}>
          <Text style={{ color: C.muted, fontSize: 15, lineHeight: 22 }}>
            We re-check prices and stock with HARDVO before you pay, so the amount you pay is final.
          </Text>
          <View style={{ gap: 12, marginTop: 24 }}>
            {steps.map((s, i) => {
              const done = i < checks;
              const failed = (issues.length > 0 && i === 1) || (!!verifyError && i === 0);
              return (
                <View key={s} style={[st.checkRow, failed && { borderColor: C.red }]}>
                  {failed ? (
                    <Icon name="x-circle" size={22} color={C.red} />
                  ) : done ? (
                    <Icon name="check-circle" size={22} color={C.green} />
                  ) : i === checks ? (
                    <ActivityIndicator color={C.accent} />
                  ) : (
                    <Icon name="clock" size={22} color={C.dim} />
                  )}
                  <Text style={{ color: done || i === checks ? C.text : C.dim, fontSize: 16, flex: 1 }}>{s}</Text>
                </View>
              );
            })}
          </View>
          {issues.length > 0 && (
            <Card style={{ marginTop: 22, borderColor: C.red }}>
              <Text style={{ color: C.text, fontSize: 17, fontWeight: '800' }}>Stock changed</Text>
              {issues.map(pr => (
                <Text key={`${pr.productId}-${pr.variantId}`} style={{ color: C.muted, marginTop: 6 }}>
                  • {pr.name}: {problemText(pr.problem)}
                  {pr.requested ? `, you asked for ${pr.requested}` : ''}
                </Text>
              ))}
              <Btn title="Update cart" style={{ marginTop: 16 }} onPress={() => nav.reset('Cart')} />
            </Card>
          )}
          {verifyError && (
            <Card style={{ marginTop: 22, borderColor: C.red }}>
              <Text style={{ color: C.text, fontSize: 17, fontWeight: '800' }}>Couldn't verify your order</Text>
              <Text style={{ color: C.muted, marginTop: 6 }}>{verifyError}</Text>
              <Btn title="Try again" style={{ marginTop: 16 }} onPress={reload} />
            </Card>
          )}
          {checks >= 3 && (
            <View style={[st.saveBanner, { marginTop: 22, justifyContent: 'center' }]}>
              <Icon name="shield-check" size={18} color={C.green} />
              <Text style={{ color: C.green, fontWeight: '800' }}>Verified · final amount {rupee(b.toPay)}</Text>
            </View>
          )}
        </View>
      </Screen>
    );
  }

  if (phase === 'processing') {
    return (
      <Screen bg={C.black}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
          <View style={st.procRing}>
            <ActivityIndicator size="large" color={C.accent} />
          </View>
          <Text style={{ color: C.text, fontSize: 24, fontWeight: '900', marginTop: 26 }}>Verifying payment</Text>
          <Text style={{ color: C.muted, fontSize: 15, marginTop: 8, textAlign: 'center', lineHeight: 22 }}>
            {payMethod === 'cod'
              ? 'Confirming your cash-on-delivery order…'
              : `Confirming ${rupee(b.toPay)} with your bank. Please don't press back or close the app.`}
          </Text>
          <View style={[st.saveBanner, { marginTop: 30, backgroundColor: C.card }]}>
            <Icon name="lock" size={16} color={C.accent} />
            <Text style={{ color: C.muted, fontSize: 13 }}>256-bit encrypted · verified by HARDVO server</Text>
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Payment" subtitle="HARDVO Secure Pay" />
      <Steps at={2} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
        <View style={st.summary}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.dark, fontSize: 15, fontWeight: '700' }}>
              {b.count} item{b.count > 1 ? 's' : ''} · price & stock verified
            </Text>
            <Text style={{ color: '#3A2A00', fontSize: 13, marginTop: 2 }}>Incl. GST {rupee(b.gst)} · delivery {b.delivery ? rupee(b.delivery) : 'free'}</Text>
          </View>
          <Text style={{ color: C.dark, fontSize: 26, fontWeight: '900' }}>{rupee(b.toPay)}</Text>
        </View>

        <SectionLabel style={{ marginTop: 24, marginBottom: 12 }}>PAY WITH</SectionLabel>
        {!online && (
          <Text style={{ color: C.muted, fontSize: 13, marginBottom: 12 }}>
            Online payment (UPI / card / net banking) is coming soon. Pay by cash or UPI at your door.
          </Text>
        )}
        {methods.map(m => {
          const on = payMethod === m.id;
          return (
            <Pressable key={m.id} onPress={() => setPayMethod(m.id)} style={[st.method, on && st.methodOn]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={st.mIcon}>
                  {m.icon === 'UPI' ? (
                    <Text style={{ color: C.text, fontWeight: '900', fontSize: 13 }}>UPI</Text>
                  ) : (
                    <Icon name={m.icon} size={20} color={C.text} />
                  )}
                </View>
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{m.label}</Text>
                  <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>{m.sub}</Text>
                </View>
                <Radio on={on} />
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={[st.footer, { flexDirection: 'column', alignItems: 'stretch', paddingBottom: bottom + 12 }]}>
        <Btn title={payMethod === 'cod' ? `Place order · ${rupee(b.toPay)}` : `Pay ${rupee(b.toPay)} securely`} leftIcon="lock" onPress={pay} />
        <Text style={{ color: C.dim, fontSize: 12, textAlign: 'center', marginTop: 10 }}>
          Payment verified by HARDVO before the order is confirmed
        </Text>
      </View>
    </Screen>
  );
}

/* ---------- 43 · Payment failure handling ---------- */

export function PaymentFailedScreen() {
  const nav = useNav();
  const { setPayMethod } = useStore();
  const bottom = useBottomInset();
  const params = nav.route.params ?? {};
  const amount = params.amount ?? 0;
  return (
    <Screen bg={C.black}>
      <ScrollView contentContainerStyle={{ padding: 22 }}>
        <View style={[st.ring1, { borderColor: C.errBorder }]}>
          <View style={[st.ring2, { borderColor: C.errBorder }]}>
            <View style={[st.check, { backgroundColor: C.red }]}>
              <Icon name="x" size={34} color={C.dark} stroke={3} />
            </View>
          </View>
        </View>
        <Text style={[st.successLabel, { color: C.red }]}>PAYMENT FAILED</Text>
        <Text style={st.successAmt}>{rupee(amount)}</Text>
        <Text style={{ color: C.muted, textAlign: 'center', fontSize: 15, marginTop: 6, lineHeight: 22 }}>
          {params.reason ?? `Your ${methodName(params.method ?? 'cod')} order could not be placed.`} No order was placed.
        </Text>
        <Card style={{ marginTop: 26, backgroundColor: C.card }}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Icon name="info" size={20} color={C.accent} />
            <Text style={{ color: C.muted, fontSize: 14, flex: 1, lineHeight: 20 }}>
              If any amount was debited, it will be refunded automatically to the source within 5–7 working days. Your
              cart is saved — you can try again.
            </Text>
          </View>
        </Card>
        <Card style={{ marginTop: 12, backgroundColor: C.card }}>
          <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2 }}>COMMON REASONS</Text>
          {['Weak internet connection', 'An item went out of stock', 'Delivery address not serviceable'].map(r => (
            <Text key={r} style={{ color: C.text, fontSize: 14, marginTop: 8 }}>
              • {r}
            </Text>
          ))}
        </Card>
      </ScrollView>
      <View style={{ padding: 22, paddingBottom: bottom + 18, gap: 10 }}>
        <Btn title="Retry payment" leftIcon="refresh" onPress={() => nav.replace('Payment', { ...params, retry: true })} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Btn
            title="Pay on delivery"
            variant="outline"
            style={{ flex: 1 }}
            textStyle={{ fontSize: 15 }}
            onPress={() => {
              setPayMethod('cod');
              nav.replace('Payment', { ...params, retry: true });
            }}
          />
          <Btn title="Get help" leftIcon="chat" variant="outline" style={{ flex: 1 }} textStyle={{ fontSize: 15 }} onPress={() => openWhatsApp('Hi HARDVO, my payment failed')} />
        </View>
      </View>
    </Screen>
  );
}

/* ---------- 44 · Order confirmation ---------- */

export function SuccessScreen() {
  const nav = useNav();
  const { lastOrder, orders } = useStore();
  const bottom = useBottomInset();
  const o = lastOrder ?? orders[0];
  if (!o) {
    return (
      <Screen>
        <Empty icon="package" title="Order placed" action={<Btn title="Go to my orders" style={{ marginTop: 24 }} onPress={() => nav.reset('Orders')} />} />
      </Screen>
    );
  }
  const online = o.method !== 'cod';

  return (
    <Screen bg={C.black}>
      <ScrollView contentContainerStyle={{ padding: 22 }}>
        <View style={st.ring1}>
          <View style={st.ring2}>
            <View style={st.check}>
              <Icon name="check" size={34} color={C.dark} stroke={3} />
            </View>
          </View>
        </View>
        <Text style={st.successLabel}>ORDER CONFIRMED</Text>
        <Text style={st.successAmt}>{rupee(o.total)}</Text>
        <Text style={{ color: C.muted, textAlign: 'center', fontSize: 15, marginTop: 6 }}>
          {online && o.payment === 'Paid' ? `Paid via ${methodName(o.method)} · payment verified` : 'Pay on delivery · cash or UPI'}
        </Text>

        <View style={st.orderIdBox}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2 }}>ORDER ID</Text>
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '900', letterSpacing: 0.5, marginTop: 2 }} selectable numberOfLines={1} adjustsFontSizeToFit>
              #{o.number}
            </Text>
          </View>
          <Icon name="file-text" size={20} color={C.accent} />
        </View>

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
          <View style={st.stat}>
            <Text style={st.statLabel}>Arriving in</Text>
            <Text style={st.statVal}>8 min</Text>
            <Text style={st.statSub}>{o.address ? `to ${o.address.label}, ${o.address.line2.split(',')[0]}` : 'to your address'}</Text>
          </View>
          <View style={st.stat}>
            <Text style={st.statLabel}>You saved</Text>
            <Text style={[st.statVal, { color: C.green }]}>{rupee(o.saved)}</Text>
            <Text style={st.statSub}>on {o.lines.length} item{o.lines.length > 1 ? 's' : ''}</Text>
          </View>
        </View>

      </ScrollView>
      <View style={{ padding: 22, paddingBottom: bottom + 18, gap: 12 }}>
        <Btn title="Track order" onPress={() => nav.push('Tracking', { id: o.id })} />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Btn title="Order details" variant="outline" style={{ flex: 1 }} textStyle={{ fontSize: 15 }} onPress={() => nav.push('OrderDetails', { id: o.id })} />
          <Btn title="Keep shopping" variant="outline" style={{ flex: 1 }} textStyle={{ fontSize: 15 }} onPress={() => nav.reset('Home')} />
        </View>
      </View>
    </Screen>
  );
}

/* ---------- 45 · My Orders ---------- */

const statusOf = (o: Order) =>
  o.isRequest
    ? /reject/i.test(o.status ?? '')
      ? { label: 'Rejected', color: C.red }
      : /cancel/i.test(o.status ?? '')
      ? { label: 'Cancelled', color: C.red }
      : { label: 'Placed order', color: C.accent }
    : o.stage < 0
    ? { label: 'Cancelled', color: C.red }
    : /return/i.test(o.status ?? '')
    ? { label: o.status, color: C.muted }
    : o.stage === 4
    ? { label: 'Delivered', color: C.green }
    : /^pending$/i.test(o.status ?? '')
    ? { label: o.payment === 'Payment pending' || o.payment === 'Payment failed' ? o.payment : 'Pending', color: C.accent }
    : { label: ORDER_STAGES[o.stage], color: C.accent };

export function OrdersScreen() {
  const nav = useNav();
  const { orders, refreshOrders, ordersLoading } = useStore();
  const [f, setF] = useState<'all' | 'active' | 'delivered' | 'cancelled'>('all');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    refreshOrders()
      .then(() => setError(null))
      .catch(e => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const list = orders.filter(o =>
    f === 'all' ? true : f === 'active' ? o.stage >= 0 && o.stage < 4 : f === 'delivered' ? o.stage === 4 : o.stage < 0,
  );
  return (
    <Screen>
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <Text style={{ color: C.text, fontSize: 24, fontWeight: '800' }}>My orders</Text>
        <Text style={{ color: C.muted, fontSize: 14, marginTop: 2 }}>{ordersLoading && !orders.length ? 'Loading…' : `${orders.length} orders`}</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingVertical: 14 }}>
        {(['all', 'active', 'delivered', 'cancelled'] as const).map(k => (
          <Chip key={k} label={k[0].toUpperCase() + k.slice(1)} on={f === k} onPress={() => setF(k)} />
        ))}
      </ScrollView>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 120 }}>
        {ordersLoading && !orders.length ? <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} /> : null}
        {error && !orders.length ? (
          <Empty icon="alert" title="Couldn't load your orders" sub={error} action={<Btn title="Try again" style={{ marginTop: 20 }} onPress={() => refreshOrders().then(() => setError(null)).catch(e => setError(errorMessage(e)))} />} />
        ) : null}
        {!list.length && !ordersLoading && !error && <Empty icon="package" title="No orders here" sub="Orders you place will show up here." />}
        {list.map(o => {
          const s = statusOf(o);
          const active = o.stage >= 0 && o.stage < 4;
          return (
            <Pressable key={o.id} style={st.orderCard} onPress={() => nav.push('OrderDetails', { id: o.id })}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }} numberOfLines={1}>#{o.number}</Text>
                  <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>{o.date}</Text>
                </View>
                <View style={[st.statusPill, { borderColor: s.color }]}>
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: s.color }} />
                  <Text style={{ color: s.color, fontSize: 12, fontWeight: '800' }}>{s.label}</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}>
                <LineThumbs ids={o.lines.map(l => l.id)} />
                <View style={{ alignItems: 'flex-end' }}>
                  {o.isRequest ? (
                    <Text style={{ color: C.accent, fontSize: 13, fontWeight: '800' }}>Price on confirmation</Text>
                  ) : (
                    <>
                      <Text style={{ color: C.text, fontSize: 18, fontWeight: '900' }}>{rupee(o.total)}</Text>
                      <Text style={{ color: o.payment === 'Paid' ? C.green : C.muted, fontSize: 12, fontWeight: '700' }}>{o.payment}</Text>
                    </>
                  )}
                </View>
              </View>
              {active && !o.isRequest && (
                <>
                  <View style={{ flexDirection: 'row', gap: 4, marginTop: 14 }}>
                    {ORDER_STAGES.map((_, i) => (
                      <View key={i} style={[st.seg, i <= o.stage && { backgroundColor: C.yellow }]} />
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                    <Btn title="Track order" leftIcon="navigation" style={{ flex: 1, height: 44 }} textStyle={{ fontSize: 15 }} onPress={() => nav.push('Tracking', { id: o.id })} />
                  </View>
                </>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
        <TabBar active="Orders" />
      </View>
    </Screen>
  );
}

/* ---------- 46 · Order Details ---------- */

/** Loads an order's full details (and refreshes it every `pollMs` while it's active). */
function useOrder(id: string | undefined, pollMs = 0) {
  const { orders, loadOrder } = useStore();
  const cached = orders.find(x => x.id === id);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const load = () =>
      loadOrder(id)
        .then(() => alive && setError(null))
        .catch(e => alive && setError(errorMessage(e)));
    load();
    const t = pollMs ? setInterval(load, pollMs) : undefined;
    return () => {
      alive = false;
      if (t) clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, pollMs]);
  return { o: cached, error };
}

function OrderMissing({ error }: { error: string | null }) {
  return (
    <Screen>
      <Header title="Order" />
      {error ? <Empty icon="alert" title="Couldn't load this order" sub={error} /> : <ActivityIndicator color={C.accent} style={{ marginTop: 60 }} />}
    </Screen>
  );
}

export function OrderDetailsScreen() {
  const nav = useNav();
  const { add, cancelOrder } = useStore();
  const bottom = useBottomInset();
  const { o, error } = useOrder(nav.route.params?.id);
  const [cancelling, setCancelling] = useState(false);
  if (!o) {
    return <OrderMissing error={error} />;
  }
  const s = statusOf(o);
  const d = o.detail;
  const active = o.stage >= 0 && o.stage < 4;
  const itemTotal = d?.bill.itemTotal ?? o.lines.reduce((a, l) => a + l.price * l.qty, 0);
  const discount = (d?.bill.productDiscount ?? 0) + (d?.bill.couponDiscount ?? 0);
  return (
    <Screen>
      <Header title={`Order #${o.number}`} subtitle={o.date} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
        <Card style={{ borderColor: s.color }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.2 }}>ORDER STATUS</Text>
              <Text style={{ color: s.color, fontSize: 22, fontWeight: '900', marginTop: 4 }}>{s.label}</Text>
              <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>
                {o.stage < 0 ? 'This order was cancelled' : /return/i.test(o.status) ? 'Return processed by HARDVO' : STAGE_SUB[o.stage]}
              </Text>
            </View>
            {active && !o.isRequest && <Btn title="Track" style={{ height: 44, paddingHorizontal: 18 }} textStyle={{ fontSize: 15 }} onPress={() => nav.push('Tracking', { id: o.id })} />}
          </View>
          <View style={{ height: 1, backgroundColor: C.border, marginVertical: 14 }} />
          <View style={{ flexDirection: 'row' }}>
            {[
              ['PAYMENT', o.payment, o.payment === 'Paid' ? C.green : C.text],
              ['DELIVERY', d?.deliveryStatus || (o.stage === 4 ? 'Delivered' : o.stage < 0 ? '—' : 'Not dispatched'), C.text],
            ].map(([k, v, c]) => (
              <View key={k} style={{ flex: 1 }}>
                <Text style={{ color: C.dim, fontSize: 11, fontWeight: '700', letterSpacing: 1.2 }}>{k}</Text>
                <Text style={{ color: c, fontSize: 15, fontWeight: '800', marginTop: 4 }}>{v}</Text>
              </View>
            ))}
          </View>
          {d?.deliveryOtp ? (
            <View style={[st.otp, { marginTop: 14 }]}>
              <Text style={{ color: C.muted, fontSize: 14, flex: 1 }}>Delivery OTP — share with the rider</Text>
              <Text style={{ color: C.accent, fontSize: 24, fontWeight: '900', letterSpacing: 4 }}>{d.deliveryOtp}</Text>
            </View>
          ) : null}
        </Card>

        <SectionLabel style={{ marginTop: 24, marginBottom: 10 }}>{`ITEMS (${o.lines.length})`}</SectionLabel>
        <Card style={{ padding: 0 }}>
          {o.lines.map((l, i) => {
            const p = getProduct(l.id);
            return (
              <Pressable key={`${l.id}-${i}`} style={[st.dLine, i > 0 && st.lineBorder]} onPress={() => nav.push('ProductDetail', { id: p.id })}>
                <ProductImage p={p} style={st.thumb} />
                <View style={{ flex: 1, marginHorizontal: 12 }}>
                  <Text style={st.lineName} numberOfLines={2}>
                    {p.name}
                  </Text>
                  <Text style={st.lineEach}>
                    {o.isRequest ? `Qty ${l.qty}` : `${l.qty} × ${rupee(l.price)}`}
                    {p.variant ? ` · ${p.variant}` : ''}
                  </Text>
                </View>
                {o.isRequest ? null : <Text style={st.lineTotal}>{rupee(l.qty * l.price)}</Text>}
              </Pressable>
            );
          })}
        </Card>

        {o.isRequest ? (
          <Card style={{ marginTop: 14, padding: 20, flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Icon name="file" size={22} color={C.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>Price on confirmation</Text>
              <Text style={{ color: C.muted, fontSize: 13, marginTop: 2 }}>HARDVO will review this request, set your prices and confirm the order. You'll be notified once it's confirmed.</Text>
            </View>
          </Card>
        ) : (
        <Card style={{ marginTop: 14, padding: 20 }}>
          <SectionLabel>PAYMENT SUMMARY</SectionLabel>
          <Row label="Item total" value={rupee(itemTotal)} />
          {discount > 0 && <Row label={d?.bill.couponCode ? `Discounts & coupon (${d.bill.couponCode})` : 'Discounts'} value={`−${rupee(discount)}`} color={C.green} />}
          <Row label="Delivery" value={d ? (d.bill.deliveryCharge ? rupee(d.bill.deliveryCharge) : 'FREE') : '—'} />
          {d?.bill.deliveryTip ? <Row label="Delivery tip" value={rupee(d.bill.deliveryTip)} /> : null}
          {d?.bill.gstIncluded ? <Row label="GST (included)" value={rupee(Math.round(d.bill.gstIncluded))} muted /> : null}
          <View style={st.divider} />
          <View style={st.row}>
            <Text style={st.payLabel}>Total</Text>
            <Text style={st.payLabel}>{rupee(o.total)}</Text>
          </View>
          <Text style={{ color: C.muted, fontSize: 13, marginTop: 10 }}>
            {methodName(o.method)} · {o.payment}
            {d?.amountDue ? ` · ${rupee(d.amountDue)} due` : ''}
          </Text>
        </Card>
        )}

        {o.address ? (
          <Card style={{ marginTop: 14, flexDirection: 'row' }}>
            <Icon name="pin" size={20} color={C.accent} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ color: C.text, fontSize: 15, fontWeight: '800' }}>
                {o.stage === 4 ? 'Delivered to' : 'Delivering to'} {o.address.label}
              </Text>
              <Text style={{ color: C.muted, fontSize: 14, marginTop: 3, lineHeight: 20 }}>{[o.address.name, addrLine(o.address)].filter(Boolean).join(' · ')}</Text>
              {o.address.phone ? <Text style={{ color: C.dim, fontSize: 13, marginTop: 2 }}>+91 {o.address.phone}</Text> : null}
            </View>
          </Card>
        ) : null}

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          {d?.canCancel ? (
            <Btn
              title={cancelling ? 'Cancelling…' : 'Cancel order'}
              leftIcon="x"
              variant="outline"
              style={{ flex: 1 }}
              textStyle={{ fontSize: 15 }}
              onPress={() => {
                if (cancelling) return;
                setCancelling(true);
                cancelOrder(o.id, 'Cancelled from app')
                  .then(() => notify('Order cancelled'))
                  .catch(e => notify(errorMessage(e)))
                  .finally(() => setCancelling(false));
              }}
            />
          ) : (
            <Btn
              title="Invoice"
              leftIcon="file-text"
              variant="outline"
              style={{ flex: 1 }}
              textStyle={{ fontSize: 15 }}
              onPress={() => openWhatsApp(`Hi HARDVO, please share the GST invoice for order #${o.number}`)}
            />
          )}
          <Btn title="Help" leftIcon="chat" variant="outline" style={{ flex: 1 }} textStyle={{ fontSize: 15 }} onPress={() => openWhatsApp(`Hi HARDVO, I need help with order #${o.number}`)} />
        </View>
      </ScrollView>
      <View style={[st.footer, { paddingBottom: bottom + 14 }]}>
        <Btn
          title="Reorder all items"
          leftIcon="refresh"
          style={{ flex: 1 }}
          onPress={() => {
            o.lines.forEach(l => getProduct(l.id).stock > 0 && add(l.id));
            nav.push('Cart');
          }}
        />
      </View>
    </Screen>
  );
}

/* ---------- 47 · Order Status Tracking ---------- */

export function TrackingScreen() {
  const nav = useNav();
  const { orders } = useStore();
  const id: string | undefined = nav.route.params?.id ?? orders.find(x => x.stage >= 0 && x.stage < 4)?.id ?? orders[0]?.id;
  const cached = orders.find(x => x.id === id);
  const active = !!cached && cached.stage >= 0 && cached.stage < 4;
  // Live status: refresh every 30 s while the order is on its way.
  const { o, error } = useOrder(id, active ? 30_000 : 0);
  const { width } = useWindowDimensions();
  const bottom = useBottomInset();
  if (!o) {
    return <OrderMissing error={error ?? (id ? null : 'You have no orders to track yet.')} />;
  }
  const delivered = o.stage === 4;
  const cancelled = o.stage < 0;
  const stage = cancelled ? 0 : o.stage;
  const onWay = o.stage === 3;
  // Rider position on the illustrative map follows the real stage (no live GPS feed yet).
  const t = delivered ? 1 : onWay ? 0.5 : 0;

  const pts = [
    [40, 145],
    [40, 100],
    [115, 100],
    [115, 22],
  ];
  const segs = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  const total = segs.reduce((a, b) => a + b, 0);
  let d = t * total;
  let rider = pts[0];
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i]) {
      const f = d / segs[i];
      rider = [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
      break;
    }
    d -= segs[i];
    rider = pts[i + 1];
  }
  const fmtTime = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
  const times = ORDER_STAGES.map((_, i) => fmtTime(o.detail?.stageTimes[i]));
  const otp = o.detail?.deliveryOtp;

  // In-app rider calling unlocks once the parcel is picked up (and until it's delivered/cancelled).
  const pickedUp = !!o.detail?.pickedUp || onWay;
  const canCall = callAvailable && pickedUp && !delivered && !cancelled;
  useEffect(() => {
    if (!canCall || o.id == null) return;
    const oid = Number(o.id);
    callEngine.arm(oid, 'HARDVO rider');
    return () => callEngine.disarm(oid);
  }, [canCall, o.id]);

  return (
    <Screen noTop>
      <View style={{ height: Math.min(330, width * 0.85), backgroundColor: C.map }}>
        <Svg width="100%" height="100%" viewBox="0 0 180 170" preserveAspectRatio="xMidYMid slice">
          {[20, 60, 100, 140].map(y => (
            <Line key={'h' + y} x1="0" y1={y} x2="180" y2={y} stroke={C.road} strokeWidth="4" />
          ))}
          {[30, 80, 115, 160].map(x => (
            <Line key={'v' + x} x1={x} y1="0" x2={x} y2="170" stroke={C.road} strokeWidth="4" />
          ))}
          <Line x1="0" y1="140" x2="70" y2="80" stroke={C.road} strokeWidth="4" />
          <Path d="M40 145 V100 H115 V22" stroke={C.yellow} strokeWidth="3.5" fill="none" strokeLinejoin="round" opacity={onWay || delivered ? 1 : 0.3} />
          <Circle cx="40" cy="145" r="7" fill={C.card} stroke={C.yellow} strokeWidth="3" />
          <Circle cx="115" cy="22" r="9" fill={C.yellow} />
          <Path d="M111 24 v-3 l4 -3 4 3 v3 z" fill={C.dark} />
          {(onWay || delivered) && (
            <>
              <Circle cx={rider[0]} cy={rider[1]} r="10" fill={C.dark} />
              <Circle cx={rider[0] - 4} cy={rider[1] + 2} r="2" fill="none" stroke={C.yellow} strokeWidth="1.2" />
              <Circle cx={rider[0] + 4} cy={rider[1] + 2} r="2" fill="none" stroke={C.yellow} strokeWidth="1.2" />
              <Path d={`M${rider[0] - 2} ${rider[1] + 2} h4 l-1 -5 h2`} stroke={C.yellow} strokeWidth="1.2" fill="none" />
            </>
          )}
        </Svg>
        <View style={{ position: 'absolute', top: 48, left: 18 }}>
          <BackBtn />
        </View>
        <View style={st.storeTag}>
          <Icon name="store" size={12} color={C.accent} />
          <Text style={{ color: C.text, fontSize: 11, fontWeight: '700' }}>HARDVO dark store</Text>
        </View>
      </View>

      <ScrollView style={st.trackSheet} contentContainerStyle={{ padding: 20, paddingBottom: bottom + 20 }}>
        <Text style={st.ofd}>{cancelled ? 'CANCELLED' : ORDER_STAGES[stage].toUpperCase()}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <Text style={[st.arriving, { flex: 1 }]} numberOfLines={1} adjustsFontSizeToFit>
            {cancelled ? 'Order cancelled' : delivered ? 'Delivered!' : onWay ? 'On the way to you' : 'Preparing your order'}
          </Text>
        </View>
        <Text style={{ color: C.muted, fontSize: 13, marginTop: 4 }}>#{o.number}</Text>

        {otp && !delivered && (
          <View style={st.otp}>
            <Text style={{ color: C.muted, fontSize: 14, flex: 1 }}>Share this OTP with the rider at delivery</Text>
            <Text style={{ color: C.accent, fontSize: 24, fontWeight: '900', letterSpacing: 4 }}>{otp}</Text>
          </View>
        )}

        {/* Vertical timeline */}
        {!cancelled && (
          <Card style={{ marginTop: 16, paddingVertical: 8 }}>
            {ORDER_STAGES.map((label, i) => {
              const done = i <= stage;
              const current = i === stage && !delivered;
              return (
                <View key={label} style={{ flexDirection: 'row' }}>
                  <View style={{ alignItems: 'center', width: 26 }}>
                    <View style={[st.tDot, done && { backgroundColor: C.yellow, borderColor: C.yellow }, current && st.tDotNow]}>
                      {done && !current ? <Icon name="check" size={11} color={C.dark} stroke={3.5} /> : null}
                    </View>
                    {i < ORDER_STAGES.length - 1 && <View style={[st.tLine, i < stage && { backgroundColor: C.yellow }]} />}
                  </View>
                  <View style={{ flex: 1, marginLeft: 12, paddingBottom: 16, paddingTop: 1 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ color: done ? C.text : C.dim, fontSize: 16, fontWeight: current ? '900' : '700' }}>{label}</Text>
                      <Text style={{ color: done ? C.muted : C.dim, fontSize: 12 }}>{done ? times[i] : ''}</Text>
                    </View>
                    <Text style={{ color: done ? C.muted : C.faint, fontSize: 13, marginTop: 2 }}>{STAGE_SUB[i]}</Text>
                  </View>
                </View>
              );
            })}
          </Card>
        )}

        {(onWay || pickedUp) && (
          <Card style={st.rider}>
            <View style={st.riderAvatar}>
              <Icon name="scooter" size={22} color={C.accent} />
            </View>
            <View style={{ flex: 1, marginLeft: 14 }}>
              <Text style={{ color: C.text, fontSize: 17, fontWeight: '700' }}>Your HARDVO rider</Text>
              <Text style={{ color: C.muted, fontSize: 14 }}>
                {canCall ? 'Call your rider free over the internet' : 'Call HARDVO support to reach your rider'}
              </Text>
            </View>
            <Pressable style={st.call} onPress={() => (canCall ? callEngine.startCall() : Linking.openURL(`tel:+${WHATSAPP}`))}>
              <Icon name="phone" size={22} color={C.dark} />
            </Pressable>
          </Card>
        )}

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
          <Btn title="Help" leftIcon="chat" variant="outline" style={{ flex: 1 }} textStyle={{ fontSize: 15 }} onPress={() => openWhatsApp(`Hi HARDVO, I need help with order #${o.number}`)} />
          <Btn title="Order details" leftIcon="file-text" variant="outline" style={{ flex: 1.4 }} textStyle={{ fontSize: 15 }} onPress={() => nav.push('OrderDetails', { id: o.id })} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const st = StyleSheet.create({
  line: { padding: 14 },
  dLine: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  lineBorder: { borderTopWidth: 1, borderTopColor: C.border },
  thumb: { width: 60, height: 60, borderRadius: 12 },
  lineBrand: { color: C.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  lineName: { color: C.text, fontSize: 15, fontWeight: '600', marginTop: 2 },
  lineEach: { color: C.muted, fontSize: 13, marginTop: 4 },
  lineTotal: { color: C.text, fontSize: 17, fontWeight: '800' },
  trash: { width: 34, height: 34, borderRadius: 10, backgroundColor: C.border, alignItems: 'center', justifyContent: 'center' },
  qtyBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: C.yellow, borderRadius: 12, height: 38 },
  qtyBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  lineIssue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.errBg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 12,
  },
  issueBanner: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: C.errBg,
    borderWidth: 1,
    borderColor: C.errBorder,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
  },
  freeBar: { backgroundColor: C.card2, borderWidth: 1, borderColor: C.border, borderRadius: 16, padding: 14, marginBottom: 14 },
  freeTrack: { height: 6, borderRadius: 3, backgroundColor: C.border, marginTop: 10, overflow: 'hidden' },
  freeFill: { height: 6, backgroundColor: C.yellow },
  addMore: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  coupon: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.tint,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.tintStrong,
    borderRadius: 18,
    padding: 16,
  },
  remove: { color: C.muted, fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  rowLabel: { color: C.textSoft, fontSize: 15, flex: 1, marginRight: 10 },
  rowValue: { color: C.textSoft, fontSize: 15 },
  divider: { height: 1, backgroundColor: C.border, marginTop: 16 },
  payLabel: { color: C.text, fontSize: 21, fontWeight: '800', marginTop: 4 },
  saveBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.okBg,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 14,
  },
  chat: { color: C.muted, textAlign: 'center', marginTop: 22, fontSize: 15 },
  chatLink: { color: C.accent, fontWeight: '700', textDecorationLine: 'underline' },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingHorizontal: 16,
    paddingTop: 14,
    backgroundColor: C.bg,
  },
  steps: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', paddingHorizontal: 40, paddingBottom: 6 },
  stepDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' },
  stepLine: { flex: 1, height: 2, backgroundColor: C.border, marginTop: 10, marginHorizontal: 6 },
  couponInput: { flex: 1, height: 48, borderRadius: 24, borderWidth: 1, borderColor: C.border, backgroundColor: C.input, color: C.text, paddingHorizontal: 18, fontSize: 16 },
  offerChip: { width: 170, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: C.yellow, backgroundColor: C.yellowDim, padding: 12 },
  offerCode: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, backgroundColor: '#FFFFFF', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  couponBtn: { height: 48, borderRadius: 24, backgroundColor: C.yellow, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  unlock: { marginTop: 14, borderRadius: 14, borderWidth: 1, borderColor: '#F5C88A', backgroundColor: 'rgba(253,186,116,0.10)', padding: 14 },
  unlockTrack: { height: 8, borderRadius: 4, backgroundColor: 'rgba(253,186,116,0.35)', marginTop: 10, overflow: 'hidden' },
  unlockFill: { height: 8, borderRadius: 4, backgroundColor: '#2E8B57' },
  offersBtn: { marginTop: 14, height: 50, borderRadius: 14, backgroundColor: '#1F3B47', alignItems: 'center', justifyContent: 'center' },
  addAddr: { borderWidth: 1, borderStyle: 'dashed', borderColor: C.yellow, borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center' },
  addrCard: { flexDirection: 'row', alignItems: 'center' },
  pinBox: { width: 48, height: 48, borderRadius: 12, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center' },
  etaPill: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: C.yellow, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  locBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.tint,
    borderWidth: 1,
    borderColor: C.tintBorder,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  formMap: { height: 120, borderRadius: 14, overflow: 'hidden', marginTop: 14, backgroundColor: C.map, borderWidth: 1, borderColor: C.border },
  formPin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -16, marginTop: -32 },
  formMapNote: { position: 'absolute', left: 8, bottom: 8, color: C.text, fontSize: 11, fontWeight: '700', backgroundColor: C.overlaySoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, overflow: 'hidden' },
  addrRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 16 },
  procRing: { width: 110, height: 110, borderRadius: 55, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  summary: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.yellow, borderRadius: 20, padding: 16 },
  method: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 12 },
  methodOn: { borderColor: C.yellow, borderWidth: 1.5 },
  mIcon: { width: 50, height: 38, borderRadius: 8, backgroundColor: C.border, alignItems: 'center', justifyContent: 'center' },
  input: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.input,
    color: C.text,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  ring1: {
    alignSelf: 'center',
    width: 150,
    height: 150,
    borderRadius: 75,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 30,
  },
  ring2: {
    width: 124,
    height: 124,
    borderRadius: 62,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { width: 80, height: 80, borderRadius: 40, backgroundColor: C.yellow, alignItems: 'center', justifyContent: 'center' },
  successLabel: { color: C.muted, textAlign: 'center', letterSpacing: 2.5, fontWeight: '700', marginTop: 18 },
  successAmt: { color: C.text, textAlign: 'center', fontSize: 48, fontWeight: '900', marginTop: 8 },
  orderIdBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: C.card,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.tintStrong,
    padding: 18,
    marginTop: 26,
  },
  cashback: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.tintBorder,
    padding: 16,
    marginTop: 12,
  },
  gift: { width: 50, height: 50, borderRadius: 14, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center' },
  stat: { flex: 1, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 16 },
  statLabel: { color: C.muted, fontSize: 14 },
  statVal: { color: C.text, fontSize: 24, fontWeight: '900', marginTop: 6 },
  statSub: { color: C.muted, fontSize: 13, marginTop: 4 },
  orderCard: { backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 12 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: C.border },
  storeTag: {
    position: 'absolute',
    left: 18,
    bottom: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.overlay,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  trackSheet: { flex: 1, marginTop: -24, backgroundColor: C.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  ofd: { color: C.accent, fontWeight: '800', letterSpacing: 2, fontSize: 13 },
  arriving: { color: C.text, fontSize: 30, fontWeight: '900', marginTop: 4 },
  otp: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.tint,
    borderWidth: 1,
    borderColor: C.tintBorder,
    borderRadius: 16,
    padding: 14,
    marginTop: 14,
    gap: 12,
  },
  tDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.faint, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  tDotNow: { backgroundColor: C.dark, borderWidth: 5, borderColor: C.yellow },
  tLine: { width: 2, flex: 1, backgroundColor: C.border, marginVertical: 2 },
  rider: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  riderAvatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center' },
  call: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.yellow, alignItems: 'center', justifyContent: 'center' },
});
