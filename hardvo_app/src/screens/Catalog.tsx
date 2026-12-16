/** Modules 15–19: Product Details, Variants & Size, Related, Similar, Buy Now */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { AddButton, CartBar, CircleBtn, enquire, isPriceOnRequest, notify, ProductImage, Screen, useBottomInset } from '../components';
import { catName, COUPON, DELIVERY_FEE, FREE_DELIVERY_AT, getProduct, variantsOf } from '../data';
import { fetchProductRaw, fetchRelatedRaw, fetchSimilarRaw, fromDetail, parseKey, recordView, toPage } from '../api/catalog';
import { useAudience, useCachedApi } from '../api/hooks';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useStore } from '../store';
import { C, rupee } from '../theme';
import { partnerLabel, Price, ProductRail, SectionHead, StockBadge, useRequireLogin } from '../ui';

export function ProductDetailScreen() {
  const nav = useNav();
  const { width, height } = useWindowDimensions();
  // Keep the photo to ~34% of the screen height so the price and buy buttons stay in view (issue: image too large).
  const imgH = Math.round(Math.min(width * 0.78, height * 0.34));
  const bottom = useBottomInset();
  const { wishlist, toggleWish, lines, isPartner, user, priceOf, address, loggedIn, showPrices, requestMode, add } = useStore();
  const requireLogin = useRequireLogin();
  const [id, setId] = useState<string>(String(nav.route.params?.id ?? ''));
  const [img, setImg] = useState(0);
  const [tab, setTab] = useState<'desc' | 'specs'>('desc');
  const baseId = parseKey(id).productId;
  // Details with variants, images, specs and the price for this user (modules 15, 16, 20, 21).
  // Saved copy shows instantly; refreshed in the background (separate copies per price type).
  const aud = useAudience();
  const detail = useCachedApi(baseId ? `${aud}:product:${baseId}` : null, () => fetchProductRaw(baseId), fromDetail);
  const related = useCachedApi(baseId ? `${aud}:related:${baseId}` : null, () => fetchRelatedRaw(baseId), toPage);
  const similar = useCachedApi(baseId ? `${aud}:similar:${baseId}` : null, () => fetchSimilarRaw(baseId), toPage);
  // Recently viewed (RecentlyViewedProducts), same as the website.
  useEffect(() => {
    if (baseId) recordView(baseId);
  }, [baseId]);
  const p = getProduct(id);
  const locality = address.line2.match(/\b(?:sector|sec)\s*\d+[a-z]?\b/i)?.[0] ?? address.label;
  const variants = variantsOf(p);
  // A product sold in sizes is bought as one of its variants: pick the first one in stock.
  useEffect(() => {
    if (detail.data && p.hasVariants) {
      const vs = variantsOf(p);
      const first = vs.find(v => v.stock > 0) ?? vs[0];
      if (first) setId(first.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.data, p.hasVariants]);
  const wished = wishlist.includes(p.id);
  const imgs = p.images.length ? p.images.map((_, i) => i) : [0];
  const soldOut = p.stock <= 0;
  const loading = !p.detailLoaded && detail.loading;

  if (!p.detailLoaded && !p.name.length) {
    return null;
  }
  if (detail.error && !p.detailLoaded) {
    return (
      <Screen>
        <View style={{ padding: 16 }}>
          <CircleBtn icon="chevron-left" onPress={nav.back} />
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30 }}>
          <Icon name="alert" size={36} color={C.red} />
          <Text style={{ color: C.text, fontSize: 18, fontWeight: '800', marginTop: 12 }}>Couldn't load this product</Text>
          <Text style={{ color: C.muted, marginTop: 6, textAlign: 'center' }}>{detail.error}</Text>
          <Pressable onPress={detail.reload} style={[st.buy, { marginTop: 20, paddingHorizontal: 24 }]}>
            <Text style={{ color: C.dark, fontWeight: '900' }}>Try again</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  return (
    <Screen noTop>
      <ScrollView contentContainerStyle={{ paddingBottom: lines.length ? 210 : 130 }} showsVerticalScrollIndicator={false}>
        {/* Multiple images */}
        <View>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={e => setImg(Math.round(e.nativeEvent.contentOffset.x / width))}>
            {imgs.map(v => (
              <ProductImage key={`${p.id}-${v}`} p={p} index={v} style={{ width, height: imgH }} />
            ))}
          </ScrollView>
          <View style={st.topBar}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginRight: 8 }}>
              <CircleBtn icon="chevron-left" filled onPress={nav.back} />
              <View style={st.locationChip}>
                <Icon name="pin" size={14} color={C.accent} />
                <Text numberOfLines={1} style={st.locationText}>{address.id ? `8 min · ${locality}` : 'Set location at checkout'}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <CircleBtn icon="heart" filled onPress={() => toggleWish(p.id)} />
              <View>
                <CircleBtn icon="cart" filled onPress={() => nav.push('Cart')} />
                {lines.length > 0 && (
                  <View style={st.badge}>
                    <Text style={st.badgeText}>{lines.length}</Text>
                  </View>
                )}
              </View>
            </View>
          </View>
          {wished && (
            <View style={st.wishTag}>
              <Icon name="heart" size={12} color={C.red} fill={C.red} />
              <Text style={{ color: C.text, fontSize: 12, fontWeight: '700' }}>In wishlist</Text>
            </View>
          )}
          <View style={st.imgDots}>
            {imgs.map(i => (
              <View key={i} style={[st.dot, i === img && st.dotOn]} />
            ))}
          </View>
        </View>

        <View style={st.body}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={st.brand}>{p.brand.toUpperCase()}</Text>
            {p.reviews > 0 ? (
              <View style={st.rating}>
                <Icon name="star" size={13} color={C.dark} fill={C.dark} />
                <Text style={{ color: C.dark, fontWeight: '800', fontSize: 13 }}>{p.rating}</Text>
                <Text style={{ color: '#4A3A10', fontSize: 12 }}>({p.reviews})</Text>
              </View>
            ) : loading ? (
              <ActivityIndicator size="small" color={C.accent} />
            ) : null}
          </View>
          <Text style={st.name}>{p.name}</Text>
          <Text style={st.sku}>
            {p.sku ? `SKU ${p.sku}` : ''}
            {p.category ? ` · ${catName(p.category)}` : ''}
          </Text>

          {/* 20 / 21 · Applicable price */}
          <View style={st.priceBox}>
            <Price p={p} size="lg" />
            <Text style={{ color: C.muted, fontSize: 12, marginTop: 6 }}>
              {requestMode
                ? 'HARDVO will share your price and confirm after you place the request'
                : !showPrices
                ? 'Log in with your mobile number to see prices, offers and partner rates'
                : isPriceOnRequest(p)
                ? 'Available at the HARDVO store — ask us for the latest price'
                : 'Inclusive of all taxes · GST invoice available'}
            </Text>
            {!showPrices ? null : isPartner && p.customerPrice > priceOf(p) ? (
              <Text style={st.saveLine}>
                You save {rupee(p.customerPrice - priceOf(p))} vs customer price as a {partnerLabel(user.partnerType)} partner
              </Text>
            ) : !isPartner && p.mrp ? (
              <Text style={st.saveLine}>
                You save {rupee(p.mrp - p.price)}
                {COUPON.pct ? ` · extra ${Math.round(COUPON.pct * 100)}% off with ${COUPON.code}` : ''}
              </Text>
            ) : null}
            {!isPriceOnRequest(p) && (
              <View style={{ marginTop: 10 }}>
                <StockBadge stock={p.stock} />
              </View>
            )}
            {!loggedIn && (
              <Text style={{ color: C.muted, fontSize: 13, marginTop: 10 }}>
                Trade partner or part of an AOA / RWA?{' '}
                <Text
                  style={{ color: C.accent, fontWeight: '700' }}
                  onPress={() => nav.push('Login', { returnTo: nav.stack, reason: 'Log in to see your price' })}>
                  Log in for partner price
                </Text>
              </Text>
            )}
          </View>

          {/* 16 · Variants & size */}
          {variants.length >= 1 && (
            <View style={{ marginTop: 22 }}>
              <Text style={st.label}>
                {variants.length > 1 ? `${variants.length} VARIANTS AVAILABLE` : 'VARIANT'} · <Text style={{ color: C.text }}>{p.variant}</Text>
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
                {variants.map(v => {
                  const on = v.id === p.id;
                  return (
                    <Pressable
                      key={v.id}
                      onPress={() => {
                        setId(v.id);
                        setImg(0);
                      }}
                      style={[st.variant, on && st.variantOn, v.stock <= 0 && { opacity: 0.5 }]}>
                      <Text style={{ color: on ? C.accent : C.text, fontSize: 16, fontWeight: '800' }}>{v.variant}</Text>
                      {showPrices ? <Text style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>{rupee(priceOf(v))}</Text> : null}
                      {v.stock <= 0 && <Text style={{ color: C.red, fontSize: 10, fontWeight: '700' }}>Sold out</Text>}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          {/* Delivery info */}
          <View style={st.delivery}>
            {[
              ['zap', 'Delivery in 8 minutes', address.id ? 'Fast local delivery' : 'Set your delivery address at checkout'],
              ['truck', `Free delivery above ₹${p.freeDeliveryAt ?? FREE_DELIVERY_AT}`, `${rupee(p.deliveryFee ?? DELIVERY_FEE)} delivery fee on smaller orders`],
              ['rotate-ccw', '7-day easy returns', 'Unused items in original packing'],
              ['shield-check', '100% genuine product', 'Sourced from authorised distributors'],
            ].map(([icon, t, sub], i) => (
              <View key={t} style={[st.dRow, i > 0 && { borderTopWidth: 1, borderTopColor: C.line }]}>
                <Icon name={icon} size={20} color={C.accent} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>{t}</Text>
                  <Text style={{ color: C.muted, fontSize: 13, marginTop: 1 }}>{sub}</Text>
                </View>
              </View>
            ))}
          </View>

          {/* Description & specifications */}
          <View style={st.tabs}>
            {(['desc', 'specs'] as const).map(t => (
              <Pressable key={t} style={[st.tab, tab === t && st.tabOn]} onPress={() => setTab(t)}>
                <Text style={[st.tabText, tab === t && { color: C.dark }]}>{t === 'desc' ? 'Description' : 'Specifications'}</Text>
              </Pressable>
            ))}
          </View>
          {tab === 'desc' ? (
            <Text style={st.desc}>{p.desc || (loading ? 'Loading…' : 'No description available for this product yet.')}</Text>
          ) : (
            <View style={st.specs}>
              {[['Brand', p.brand], ['SKU', p.sku], ...p.specs.filter(([k]) => !['brand', 'sku'].includes(k.toLowerCase()))]
                .filter(([, v]) => v)
                .map(([k, v], i) => (
                <View key={k} style={[st.specRow, i % 2 === 0 && { backgroundColor: C.card2 }]}>
                  <Text style={{ color: C.muted, fontSize: 14, width: '42%' }}>{k}</Text>
                  <Text style={{ color: C.text, fontSize: 14, fontWeight: '600', flex: 1 }}>{v}</Text>
                </View>
              ))}
            </View>
          )}

          {/* 17 · Related */}
          {(related.data?.items.length ?? 0) > 0 && (
            <>
              <SectionHead title="Related products" sub={p.category ? `More from ${catName(p.category)}` : 'From the same category'} />
              <ProductRail items={related.data!.items} />
            </>
          )}
          {/* 18 · Similar */}
          {(similar.data?.items.length ?? 0) > 0 && (
            <>
              <SectionHead title="Similar products" sub="Same brand or type" />
              <ProductRail items={similar.data!.items} />
            </>
          )}
        </View>
      </ScrollView>

      {/* Cart popup — same "View cart" bar as listing / search, shown once something is in the cart. */}
      <View pointerEvents="box-none" style={[st.cartPopup, { bottom: bottom + 12 + 54 + 12 + 10 }]}>
        <CartBar />
      </View>

      {/* 19 · Add to cart + Buy now */}
      <View style={[st.footer, { paddingBottom: bottom + 12 }]}>
        {p.hasVariants ? (
          <View style={[st.buy, { backgroundColor: C.border, flex: 1 }]}>
            <ActivityIndicator color={C.text} />
          </View>
        ) : isPriceOnRequest(p) ? (
          <Pressable style={[st.buy, { flex: 1 }]} onPress={() => enquire(p)}>
            <Icon name="chat" size={18} color={C.dark} />
            <Text style={{ color: C.dark, fontWeight: '900', fontSize: 16 }}>Enquire on WhatsApp</Text>
          </Pressable>
        ) : soldOut ? (
          <Pressable style={[st.buy, { backgroundColor: C.border, flex: 1 }]} onPress={() => notify("We'll notify you when it's back")}>
            <Icon name="bell" size={18} color={C.text} />
            <Text style={{ color: C.text, fontWeight: '800', fontSize: 16 }}>Notify me when available</Text>
          </Pressable>
        ) : (
          <>
            <AddButton id={p.id} style={{ flex: 1, height: 54, borderRadius: 16 }} />
            <Pressable
              style={[st.buy, { flex: 1.3 }]}
              onPress={() =>
                requestMode
                  ? (add(p.id), nav.push('Cart'))
                  : requireLogin({ name: 'Checkout', params: { buyNow: p.id } }, 'Log in to buy this product')
              }>
              <Icon name={requestMode ? 'file' : 'zap'} size={18} color={C.dark} />
              <Text style={{ color: C.dark, fontWeight: '900', fontSize: 16 }}>{requestMode ? 'Request now' : 'Buy now'}</Text>
            </Pressable>
          </>
        )}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  topBar: { position: 'absolute', top: 48, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  locationChip: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: C.overlay, borderRadius: 12, paddingHorizontal: 9, paddingVertical: 7 },
  locationText: { color: C.text, fontSize: 12, fontWeight: '700', flexShrink: 1 },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: C.yellow,
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: C.dark, fontSize: 10, fontWeight: '900' },
  wishTag: {
    position: 'absolute',
    left: 16,
    bottom: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.overlay,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  imgDots: { position: 'absolute', bottom: 30, alignSelf: 'center', flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.18)' },
  dotOn: { width: 18, backgroundColor: C.yellow },
  body: {
    marginTop: -18,
    backgroundColor: C.bg,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 18,
  },
  brand: { color: C.accent, fontSize: 12, fontWeight: '900', letterSpacing: 1.5 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.yellow, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  name: { color: C.text, fontSize: 24, fontWeight: '800', marginTop: 8, lineHeight: 30 },
  sku: { color: C.dim, fontSize: 13, marginTop: 6 },
  priceBox: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 16, marginTop: 16 },
  saveLine: { color: C.green, fontSize: 13, fontWeight: '700', marginTop: 8 },
  label: { color: C.muted, fontSize: 12, fontWeight: '800', letterSpacing: 1.5 },
  variant: {
    minWidth: 82,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card2,
  },
  variantOn: { borderColor: C.yellow, borderWidth: 1.5, backgroundColor: C.yellowDim },
  delivery: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, paddingHorizontal: 16, marginTop: 22 },
  dRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  tabs: { flexDirection: 'row', backgroundColor: C.card2, borderRadius: 14, padding: 4, marginTop: 22, borderWidth: 1, borderColor: C.border },
  tab: { flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: C.yellow },
  tabText: { color: C.muted, fontWeight: '800', fontSize: 14 },
  desc: { color: C.textSoft, fontSize: 15, lineHeight: 23, marginTop: 14 },
  specs: { borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: C.border, marginTop: 14 },
  specRow: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 12 },
  cartPopup: { position: 'absolute', left: 0, right: 0 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: C.bg,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  buy: {
    height: 54,
    borderRadius: 16,
    backgroundColor: C.yellow,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
