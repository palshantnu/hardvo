import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { FilterSortBar, onScrollEnd, ProductGrid, useBrowse, useProductList } from '../browse';
import { CartBar, CategoryImage, CircleBtn, Logo, PromoBanner, Screen } from '../components';
import { BRANDS, CATEGORIES, catName, getProduct } from '../data';
import { brandName, fetchHomeRaw, hasProduct, fetchProductRaw, fetchRecentRaw, fromDetail, loadCategories, mapHome, mapRecent, offerLabel, type Banner, type HomeSection } from '../api/catalog';
import { useApi, useAudience, useCachedApi } from '../api/hooks';
import { cached, saveResponse } from '../redux/store';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { useStore } from '../store';
import { C } from '../theme';
import { Chip, partnerLabel, ProductRail, SectionHead, TabBar } from '../ui';
import { IsoStore } from './Store3D';
import Svg, { Defs, Ellipse, RadialGradient, Rect, Stop } from 'react-native-svg';


/* ---------- Modules 5–12: Home — same layout as hardvo.com ---------- */

/** Website-style section heading: bold lead words + accent words, with "View all". */
function HomeHead({ title, highlight, onSee }: { title: string; highlight: string; onSee?: () => void }) {
  return (
    <View style={st.hHead}>
      <View style={st.hDot}>
        <View style={st.hDotIn} />
      </View>
      <Text style={st.hTitle} numberOfLines={2}>
        <Text style={{ fontWeight: '900' }}>{title.toUpperCase()} </Text>
        <Text style={{ color: C.accent, fontWeight: '700' }}>{highlight.toUpperCase()}</Text>
      </Text>
      {onSee ? (
        <Pressable onPress={onSee} style={st.viewAll} hitSlop={6}>
          <Text style={st.viewAllText}>View all</Text>
          <Icon name="arrow-right" size={14} color={C.dark} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function HomeScreen() {
  const nav = useNav();
  const { lines, address, isPartner, user, loggedIn, offers } = useStore();
  const [slide, setSlide] = useState(0);
  // Banners, sections, brands and categories from the database / website (modules 6–11).
  // Shown from the saved copy instantly, refreshed in the background; separate copies per price type.
  const aud = useAudience();
  const home = useCachedApi(`${aud}:home`, fetchHomeRaw, mapHome);
  const recent = useCachedApi(`me:recent:${aud}`, fetchRecentRaw, mapRecent);
  useEffect(() => {
    loadCategories().catch(() => undefined);
  }, []);
  const banners = home.data?.banners ?? [];
  const sections = home.data?.sections ?? [];
  const topSelling = home.data?.topSelling ?? [];
  const brands = (home.data?.brands ?? []).filter(b => b.logo).slice(0, 16);
  const { width } = useWindowDimensions();
  const pad = 16;
  const tile = Math.floor((width - pad * 2 - 30) / 4);
  const bannerW = width - pad * 2;
  const bannerH = Math.round((bannerW * 250) / 450); // website banners are 450×250
  const offer = offers[0];

  /** Each banner opens what it advertises. "All products" only when the banner itself says nothing more specific. */
  const openBanner = (b: Banner) => {
    const l = b.link;
    if (l?.type === 'category' && l.categoryId) nav.push('ProductList', { category: String(l.categoryId) });
    else if (l?.type === 'subcategory' && l.subCategoryId) nav.push('ProductList', { subCategory: String(l.subCategoryId), title: l.title ?? b.title });
    else if (l?.type === 'brand' && l.brandId) nav.push('ProductList', { brand: String(l.brandId) });
    else if (l?.type === 'product' && l.productId) nav.push('ProductDetail', { id: String(l.productId) });
    else if (l?.type === 'product' && l.slug) nav.push('Search', { q: l.slug.replace(/-/g, ' ') });
    else if (l?.type === 'search' && l.q) nav.push('Search', { q: l.q });
    else if (l?.type === 'offers') nav.push('Offers');
    else if (b.title?.trim() && b.title.trim().length >= 3 && !/^test/i.test(b.title.trim())) nav.push('Search', { q: b.title.trim() });
    else nav.push('ProductList', {});
  };
  const openSection = (s: HomeSection) =>
    s.subCategoryId
      ? nav.push('ProductList', { subCategory: String(s.subCategoryId), title: `${s.title} ${s.highlight}` })
      : nav.push('ProductList', { category: String(s.categoryId), sort: s.key === 'plumbing-essentials' ? 'low' : undefined });

  const section = (key: string) => {
    const s = sections.find(x => x.key === key);
    if (!s || !s.items.length) return null;
    return (
      <View key={key}>
        <HomeHead title={s.title} highlight={s.highlight} onSee={() => openSection(s)} />
        <ProductRail items={s.items} />
      </View>
    );
  };

  return (
    <Screen>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: 190 }}>
        <Logo height={30} style={{ alignSelf: 'flex-start', marginTop: 10 }} />
        {/* 5 · Delivery location */}
        <View style={st.topRow}>
          <Pressable style={{ flex: 1 }} onPress={() => nav.push('Location')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="zap" size={22} color={C.accent} />
              <Text style={st.delivery}>
                Delivery in <Text style={{ color: C.accent }}>8 min</Text>
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
              <Text style={st.addr} numberOfLines={1}>
                <Text style={{ color: C.text, fontWeight: '700' }}>{address.label}</Text>
                {address.line2 ? ` · ${address.line2}` : ''}
              </Text>
              <Icon name="chevron-down" size={14} color={C.muted} />
            </View>
          </Pressable>
          {!loggedIn && (
            <Pressable style={st.loginPill} onPress={() => nav.push('Login', { returnTo: nav.stack })}>
              <Text style={{ color: C.dark, fontWeight: '800', fontSize: 14 }}>Log in</Text>
            </Pressable>
          )}
          <View>
            <CircleBtn icon="cart" filled onPress={() => nav.push('Cart')} />
            {lines.length > 0 && (
              <View style={st.badge}>
                <Text style={st.badgeText}>{lines.length}</Text>
              </View>
            )}
          </View>
        </View>

        {isPartner && (
          <Pressable style={st.partnerStrip} onPress={() => nav.push('PartnerInfo')}>
            <Icon name="shield-check" size={18} color={C.dark} />
            <Text style={{ color: C.dark, fontWeight: '800', flex: 1 }}>{partnerLabel(user.partnerType)} partner pricing is active</Text>
            <Icon name="chevron-right" size={18} color={C.dark} />
          </Pressable>
        )}

        {/* Search entry (22) */}
        <View style={st.search}>
          <Pressable style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }} onPress={() => nav.push('Search')}>
            <Icon name="search" size={20} color={C.muted} />
            <Text style={{ color: C.dim, fontSize: 15 }}>Search "Washbasins", "Taps", "Jet Spray"…</Text>
          </Pressable>
        </View>

        {/* 7 · Shop by category */}
        <SectionHead title="Shop by category" sub="Everything you need for home improvement" onSee={() => nav.reset('Categories')} />
        <View style={st.catGrid}>
          {CATEGORIES.slice(0, 8).map(c => (
            <Pressable key={c.id} style={{ width: tile }} onPress={() => nav.push('ProductList', { category: c.id })}>
              <View style={[st.catTile, { height: tile }]}>
                <CategoryImage uri={c.image} art={c.art} style={StyleSheet.absoluteFill} />
              </View>
              <Text style={st.catName} numberOfLines={2}>
                {c.name}
              </Text>
              <Text style={{ color: C.dim, fontSize: 11, textAlign: 'center' }}>{c.count} products</Text>
            </Pressable>
          ))}
        </View>

        {/* Top Selling — real best-sellers from completed orders (last 30 days) */}
        {topSelling.length > 0 && (
          <View>
            <HomeHead title="Top" highlight="Selling products" />
            <ProductRail items={topSelling} />
          </View>
        )}

        {/* Lights & Decor */}
        {section('lights-decor')}

        {/* 11 · Coupon strip (Coupons table) */}
        {offer ? (
          <Pressable style={st.couponStrip} onPress={() => nav.push('Offers')}>
            <Icon name="gift" size={20} color={C.accent} />
            <Text style={{ color: C.text, fontSize: 13, flex: 1 }}>
              <Text style={{ color: C.red, fontWeight: '900' }}>EXTRA {offerLabel(offer).toUpperCase()}! </Text>
              Get discount with code{' '}
            </Text>
            <View style={st.codePill}>
              <Text style={{ color: '#fff', fontWeight: '900', fontSize: 12 }}>{offer.code.toUpperCase()}</Text>
            </View>
          </Pressable>
        ) : null}

        {/* 12 · 3D Store shortcut — disabled (set the flag to true to re-enable) */}
        {false && (
        <Pressable style={st.store3d} onPress={() => nav.reset('Store3D')}>
          <View style={{ flex: 1, padding: 18 }}>
            <View style={st.newPill}>
              <Text style={{ color: C.dark, fontSize: 10, fontWeight: '900' }}>NEW</Text>
            </View>
            <Text style={{ color: C.text, fontSize: 20, fontWeight: '900', marginTop: 8 }}>Walk the{'\n'}HARDVO 3D Store</Text>
            <Text style={{ color: C.muted, fontSize: 13, marginTop: 6 }}>Browse aisles like you're in the shop</Text>
            <View style={[st.enter]}>
              <Icon name="cube" size={16} color={C.dark} />
              <Text style={{ color: C.dark, fontWeight: '800' }}>Enter store</Text>
            </View>
          </View>
          <View style={st.store3dArt}>
            <IsoStore mini />
          </View>
        </Pressable>
        )}

        {/* 8–10 · Product sections, in the website's order */}
        {section('emergency')}
        {section('plumbing')}
        {section('electrical')}

        {/* Shop by brand */}
        {brands.length > 0 && (
          <>
            <SectionHead title="Shop by brand" onSee={() => nav.reset('Categories')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -pad }} contentContainerStyle={{ paddingHorizontal: pad, gap: 12 }}>
              {brands.map(b => (
                <Pressable key={b.id} style={{ width: 96, alignItems: 'center' }} onPress={() => nav.push('ProductList', { brand: String(b.id) })}>
                  <View style={st.brandTile}>
                    <Image source={{ uri: b.logo! }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
                  </View>
                  <Text style={st.brandName} numberOfLines={1}>
                    {b.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        )}

        {/* 6 · Banners — shown after Shop by brand */}
        {banners.length > 0 ? (
          <>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              style={{ marginTop: 16, marginHorizontal: -pad }}
              onMomentumScrollEnd={e => setSlide(Math.round(e.nativeEvent.contentOffset.x / width))}>
              {banners.map(bn => (
                <View key={bn.id} style={{ width, paddingHorizontal: pad }}>
                  <Pressable style={[st.crmBanner, { height: bannerH }]} onPress={() => openBanner(bn)} accessibilityLabel={bn.title}>
                    <Image source={{ uri: bn.image }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
            <View style={st.dots}>
              {banners.map((bn, i) => (
                <View key={bn.id} style={[st.dot, i === slide && st.dotActive]} />
              ))}
            </View>
          </>
        ) : (
          <View style={{ marginTop: 16 }}>
            <PromoBanner variant="home" onPress={() => nav.push('ProductList', {})} />
          </View>
        )}
        {home.loading && !home.data ? <ActivityIndicator color={C.accent} style={{ marginTop: 20 }} /> : null}
        {home.error && !home.data ? (
          <Pressable style={st.errorBox} onPress={home.reload}>
            <Icon name="alert" size={18} color={C.red} />
            <Text style={{ color: C.text, flex: 1 }}>{home.error}</Text>
            <Text style={{ color: C.accent, fontWeight: '800' }}>Retry</Text>
          </Pressable>
        ) : null}

        {/* Recently viewed (RecentlyViewedProducts) */}
        {(recent.data?.length ?? 0) > 0 && (
          <>
            <HomeHead title="Recently" highlight="Viewed products" />
            <ProductRail items={recent.data!} />
          </>
        )}

        {section('plumbing-essentials')}

        <Pressable style={st.emergency} onPress={() => nav.push('ProductList', { category: '14' })}>
          <View style={st.emIcon}>
            <Icon name="wrench" size={20} color={C.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={st.emTitle}>Emergency services also available</Text>
            <Text style={st.emSub}>Leak, short-circuit, broken lock? Parts delivered fast.</Text>
          </View>
          <Icon name="chevron-right" size={20} color={C.accent} />
        </Pressable>
      </ScrollView>

      <View style={st.bottomWrap}>
        <CartBar style={{ marginBottom: 10 }} />
        <TabBar active="Home" />
      </View>
    </Screen>
  );
}

/* ---------- Module 13: Category Listing ---------- */

export function CategoriesScreen() {
  const nav = useNav();
  const { width } = useWindowDimensions();
  const tile = Math.floor((width - 32 - 24) / 3);
  const cats = useApi(() => loadCategories(true), []);
  return (
    <Screen>
      <View style={st.listHeader}>
        <View style={{ flex: 1 }}>
          <Text style={st.listTitle}>Categories</Text>
          <Text style={st.listSub}>{cats.loading && !CATEGORIES.length ? 'Loading…' : `${CATEGORIES.length} categories · updated from HARDVO`}</Text>
        </View>
        <CircleBtn icon="search" filled onPress={() => nav.push('Search')} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
        {cats.loading && !CATEGORIES.length ? <ActivityIndicator color={C.accent} style={{ marginTop: 30 }} /> : null}
        {cats.error && !CATEGORIES.length ? (
          <Pressable style={st.errorBox} onPress={cats.reload}>
            <Icon name="alert" size={18} color={C.red} />
            <Text style={{ color: C.text, flex: 1 }}>{cats.error}</Text>
            <Text style={{ color: C.accent, fontWeight: '800' }}>Retry</Text>
          </Pressable>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, rowGap: 18 }}>
          {CATEGORIES.map(c => (
            <Pressable key={c.id} style={({ pressed }) => [{ width: tile }, pressed && { transform: [{ scale: 0.96 }] }]} onPress={() => nav.push('ProductList', { category: c.id })}>
              {/* Raised "3D" tile: soft top light, drop shadow, and the 3D icon floating on a floor shadow when the CRM has one. */}
              <View style={[st.cat3d, { height: tile }]}>
                <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
                  <Defs>
                    <RadialGradient id={`g${c.id}`} cx="50%" cy="25%" r="85%">
                      <Stop offset="0" stopColor="#FFFFFF" />
                      <Stop offset="1" stopColor="#FFF3C4" />
                    </RadialGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100" height="100" fill={`url(#g${c.id})`} />
                  <Ellipse cx="50" cy="88" rx="30" ry="5" fill="#000" opacity={0.08} />
                </Svg>
                {c.icon3d ? (
                  <Image source={{ uri: c.icon3d }} style={{ position: 'absolute', left: '14%', top: '8%', width: '72%', height: '76%' }} resizeMode="contain" />
                ) : (
                  <View style={st.cat3dPhoto}>
                    <CategoryImage uri={c.image} art={c.art} style={StyleSheet.absoluteFill} />
                  </View>
                )}
                <View style={st.catIcon}>
                  <Icon name={c.icon} size={13} color={C.dark} />
                </View>
              </View>
              <Text style={[st.catName, { fontSize: 14, fontWeight: '700' }]} numberOfLines={2}>
                {c.name}
              </Text>
              <Text style={{ color: C.dim, fontSize: 12, textAlign: 'center' }}>{c.count} items</Text>
            </Pressable>
          ))}
        </View>

        <SectionHead title="Shop by brand" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {BRANDS.map(b => (
            <Chip key={b.id} label={b.name} onPress={() => nav.push('ProductList', { brand: b.id })} />
          ))}
        </View>
      </ScrollView>
      <View style={st.bottomWrap}>
        <TabBar active="Categories" />
      </View>
    </Screen>
  );
}

/* ---------- Module 14: Product Listing ---------- */

export function ProductListScreen() {
  const nav = useNav();
  const { wishlist } = useStore();
  const params = nav.route.params ?? {};
  const [cat, setCat] = useState<string>(params.category ?? 'all');
  const b = useBrowse(undefined, params.brand, params.sort);
  const tag: string | undefined = params.tag;
  const subCategory: string | undefined = params.subCategory;

  // Server list for categories / brands / home sections (module 14).
  const list = useProductList(
    {
      categoryId: cat !== 'all' ? cat : undefined,
      subCategoryId: subCategory,
      featured: tag === 'featured' || undefined,
      trending: tag === 'popular' || undefined,
      newArrival: tag === 'recommended' || undefined,
    },
    b,
    !params.wishlist,
  );
  // Wishlist is kept on the device; make sure each saved product is loaded.
  const aud = useAudience();
  const wish = useApi(
    () =>
      Promise.all(
        params.wishlist
          ? wishlist.map(id => {
              const pid = id.split('-')[0];
              return fetchProductRaw(pid)
                .then(raw => {
                  saveResponse(`${aud}:product:${pid}`, raw);
                  return fromDetail(raw);
                })
                .catch(() => null);
            })
          : [],
      ),
    [params.wishlist ? wishlist.join(',') : ''],
  );
  // Saved product details → show the wishlist instantly while it refreshes.
  useMemo(() => {
    if (!params.wishlist) return;
    for (const id of wishlist) {
      const pid = id.split('-')[0];
      const raw = cached(`${aud}:product:${pid}`);
      if (raw && !hasProduct(id)) fromDetail(raw);
    }
  }, [params.wishlist, wishlist, aud]);
  const items = params.wishlist ? b.apply(wishlist.map(getProduct).filter(p => !p.partial)) : list.items;
  const count = params.wishlist ? items.length : list.total;

  const title = params.title
    ? String(params.title)
    : params.wishlist
    ? 'Wishlist'
    : tag
    ? `${tag[0].toUpperCase()}${tag.slice(1)} products`
    : params.brand
    ? brandName(params.brand) || 'Brand'
    : catName(cat);

  return (
    <Screen>
      <View style={st.listHeader}>
        <CircleBtn icon="chevron-left" onPress={nav.back} />
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={st.listTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={st.listSub}>{list.loading && !count ? 'Loading…' : `${count} products · delivered in 8 min`}</Text>
        </View>
        <CircleBtn icon="search" filled onPress={() => nav.push('Search')} />
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: 120 }}
        stickyHeaderIndices={[1]}
        scrollEventThrottle={200}
        onScroll={params.wishlist ? undefined : onScrollEnd(list)}>
        {!params.wishlist && !params.tag && !params.brand && !subCategory ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.pills}>
            {[{ id: 'all', name: 'All' }, ...CATEGORIES].map(t => (
              <Chip key={t.id} label={t.name} on={t.id === cat} onPress={() => setCat(t.id)} />
            ))}
          </ScrollView>
        ) : (
          <View />
        )}
        <View style={{ backgroundColor: C.bg }}>
          <FilterSortBar b={b} hideCats />
        </View>
        <ProductGrid
          items={items}
          loading={params.wishlist ? wish.loading && !items.length : list.loading}
          error={params.wishlist ? undefined : list.error}
          hasMore={!params.wishlist && list.hasMore}
          onMore={list.more}
          onRetry={list.reload}
          emptyText={params.wishlist ? 'Tap ♡ on any product to save it here.' : undefined}
        />
      </ScrollView>
      <View style={[st.bottomWrap, { paddingBottom: 24 }]}>
        <CartBar />
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  delivery: { color: C.text, fontSize: 22, fontWeight: '800' },
  addr: { color: C.muted, fontSize: 13, flexShrink: 1 },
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
    borderWidth: 2,
    borderColor: C.bg,
  },
  badgeText: { color: C.dark, fontSize: 10, fontWeight: '900' },
  loginPill: { backgroundColor: C.yellow, borderRadius: 20, paddingHorizontal: 16, height: 40, justifyContent: 'center', marginRight: 10 },
  partnerStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: C.yellow,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 14,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 16,
    height: 56,
    paddingLeft: 16,
    paddingRight: 6,
    marginTop: 14,
    gap: 10,
  },
  banner2: {
    height: 150,
    borderRadius: 16,
    backgroundColor: C.yellow,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
  },
  b2Kicker: { color: C.dark, fontSize: 11, fontWeight: '900', letterSpacing: 1.5 },
  b2Title: { color: C.dark, fontSize: 28, fontWeight: '900', lineHeight: 32, marginTop: 4 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.faint },
  dotActive: { width: 20, backgroundColor: C.yellow },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, rowGap: 14 },
  catTile: { borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: C.border },
  catIcon: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: C.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catName: { color: C.text, fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 6 },
  cat3d: {
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#FFF8DC',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
    borderBottomWidth: 4,
    borderBottomColor: 'rgba(0,0,0,0.10)',
    elevation: 5,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  cat3dPhoto: {
    position: 'absolute',
    left: '12%',
    top: '10%',
    width: '76%',
    height: '70%',
    borderRadius: 14,
    overflow: 'hidden',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
    backgroundColor: '#FFFFFF',
  },
  store3d: {
    flexDirection: 'row',
    marginTop: 22,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.tintBorder,
    backgroundColor: C.tint,
    overflow: 'hidden',
    alignItems: 'center',
  },
  // Explicit height: an SVG sized in % inside an auto-height parent expands unboundedly on iOS.
  store3dArt: { width: '44%', height: 170 },
  newPill: { alignSelf: 'flex-start', backgroundColor: C.yellow, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  enter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: C.yellow,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 12,
  },
  offer: { width: 150, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14 },
  emergency: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 16,
    padding: 16,
    marginTop: 22,
  },
  emIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.yellowDim, alignItems: 'center', justifyContent: 'center' },
  emTitle: { color: C.text, fontSize: 16, fontWeight: '700' },
  emSub: { color: C.muted, fontSize: 13, marginTop: 2 },
  bottomWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  crmBanner: { borderRadius: 16, overflow: 'hidden', backgroundColor: C.card },
  hHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 28, marginBottom: 14 },
  hDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.yellow, alignItems: 'center', justifyContent: 'center' },
  hDotIn: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.yellow },
  hTitle: { color: C.text, fontSize: 16, flex: 1, letterSpacing: 0.3 },
  viewAll: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.yellow, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  viewAllText: { color: C.dark, fontWeight: '800', fontSize: 13 },
  couponStrip: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22, padding: 12, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: C.yellow, backgroundColor: C.yellowDim },
  codePill: { backgroundColor: C.red, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  brandTile: { width: 96, height: 64, borderRadius: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.border, padding: 8 },
  brandName: { color: C.text, fontSize: 12, fontWeight: '600', marginTop: 6 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 12 },
  listHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 16 },
  listTitle: { color: C.text, fontSize: 24, fontWeight: '800' },
  listSub: { color: C.muted, fontSize: 14, marginTop: 2 },
  pills: { paddingHorizontal: 16, gap: 8, paddingTop: 16 },
});
