/** Shared filter + sort for Product Listing and Text Search (modules 14, 23, 24). Filtering and sorting run on the server. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Btn } from './components';
import { BRANDS, CATEGORIES, Product } from './data';
import { fetchProductsRaw, loadCategories, toPage, type ListQuery } from './api/catalog';
import { useAudience } from './api/hooks';
import { saveResponse, useAppSelector } from './redux/store';
import { errorMessage } from './api/client';
import { Icon } from './icons';
import { useStore } from './store';
import { C } from './theme';
import { Chip, Empty, ProductCard, Sheet, pctOff } from './ui';
import { PriceRangeInput, priceLabel } from './priceRange';

export const SORTS = [
  { id: 'relevance', name: 'Relevance', api: 'relevance' },
  { id: 'popular', name: 'Popularity', api: 'popular' },
  { id: 'low', name: 'Price: low to high', api: 'price_asc' },
  { id: 'high', name: 'Price: high to low', api: 'price_desc' },
  { id: 'newest', name: 'Newest first', api: 'newest' },
  { id: 'rating', name: 'Customer rating', api: 'rating' },
] as const;
type SortId = (typeof SORTS)[number]['id'];

/** cats / brands hold category and brand ids (strings). One category at a time (server filter). min / max: price range in ₹, null = no limit. */
export type Filters = { cats: string[]; brands: string[]; min: number | null; max: number | null; inStock: boolean };
export const NO_FILTERS: Filters = { cats: [], brands: [], min: null, max: null, inStock: false };
const hasPrice = (f: Filters) => f.min != null || f.max != null;
const priceBounds = (f: Filters) => (f.min != null && f.max != null && f.min > f.max ? { min: f.max, max: f.min } : { min: f.min, max: f.max });

export function useBrowse(initialCat?: string, initialBrand?: string, initialSort?: SortId) {
  const { priceOf, isPartner } = useStore();
  const [sort, setSort] = useState<SortId>(initialSort ?? 'relevance');
  const [filters, setFilters] = useState<Filters>({
    ...NO_FILTERS,
    cats: initialCat ? [initialCat] : [],
    brands: initialBrand ? [initialBrand] : [],
  });
  /** Server query for the current sort + filters. */
  const query = (): ListQuery => {
    return {
      categoryId: filters.cats[0],
      brandIds: filters.brands,
      // Typed boxes can be the wrong way round (min 500, max 100): swap them.
      minPrice: priceBounds(filters).min ?? undefined,
      maxPrice: priceBounds(filters).max ?? undefined,
      inStock: filters.inStock || undefined,
      sort: SORTS.find(x => x.id === sort)!.api,
    };
  };
  /** Client-side version, for small local lists (wishlist). */
  const apply = (items: Product[]) => {
    const r = items.filter(
      p =>
        (!filters.cats.length || filters.cats.includes(p.category)) &&
        (!filters.brands.length || (p.brandId && filters.brands.includes(p.brandId))) &&
        (!filters.inStock || p.stock > 0) &&
        (priceBounds(filters).min == null || priceOf(p) >= priceBounds(filters).min!) &&
        (priceBounds(filters).max == null || priceOf(p) <= priceBounds(filters).max!),
    );
    const off = (p: Product) => pctOff(priceOf(p), isPartner ? p.customerPrice : p.mrp);
    const by: Partial<Record<SortId, (a: Product, b: Product) => number>> = {
      popular: (a, b) => b.reviews - a.reviews || off(b) - off(a),
      low: (a, b) => priceOf(a) - priceOf(b),
      high: (a, b) => priceOf(b) - priceOf(a),
      rating: (a, b) => b.rating - a.rating,
    };
    const f = by[sort];
    return f ? [...r].sort(f) : r;
  };
  const count = filters.cats.length + filters.brands.length + (hasPrice(filters) ? 1 : 0) + (filters.inStock ? 1 : 0);
  return { sort, setSort, filters, setFilters, apply, query, count };
}

/**
 * Paged product list from the server. `enabled: false` skips loading (e.g. empty search box).
 * Page 1 is kept in the Redux cache: a list opened before shows instantly and refreshes in the background.
 */
export function useProductList(base: ListQuery, b: ReturnType<typeof useBrowse>, enabled = true) {
  const aud = useAudience();
  const q = { ...b.query(), ...base, ...(base.categoryId ? {} : { categoryId: b.query().categoryId }) };
  const cacheKey = enabled ? `${aud}:list:${JSON.stringify(q)}` : null;
  const firstRaw = useAppSelector(s => (cacheKey ? s.cache.entries[cacheKey]?.raw : undefined));
  const first = useMemo(() => (firstRaw === undefined ? null : toPage(firstRaw)), [firstRaw]);
  const [more, setMore] = useState<Product[]>([]); // pages 2+
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState<'first' | 'more' | null>(null);
  const [error, setError] = useState<string | undefined>();
  const req = useRef(0);
  /** Set synchronously, so fast scroll events can't start the same page twice before React re-renders. */
  const busy = useRef(false);

  const load = (pg: number) => {
    if (!cacheKey) return;
    const id = ++req.current;
    busy.current = true;
    setLoading(pg === 1 ? 'first' : 'more');
    setError(undefined);
    fetchProductsRaw({ ...q, page: pg, pageSize: 20 })
      .then(raw => {
        if (id !== req.current) return;
        if (pg === 1) {
          saveResponse(cacheKey, raw);
          setMore([]);
        } else {
          const r = toPage(raw);
          setMore(prev => [...prev, ...r.items.filter(x => !prev.some(p => p.id === x.id))]);
        }
        setPage(pg);
      })
      .catch(e => id === req.current && setError(errorMessage(e)))
      .finally(() => {
        if (id !== req.current) return;
        busy.current = false;
        setLoading(null);
      });
  };

  useEffect(() => {
    setMore([]);
    setPage(1);
    load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  const items = useMemo(() => {
    const head = first?.items ?? [];
    return [...head, ...more.filter(x => !head.some(p => p.id === x.id))];
  }, [first, more]);
  const total = first?.total ?? 0;
  return {
    items,
    total,
    /** Spinner only when there is nothing saved to show, or while "Load more" runs. */
    loading: (loading === 'first' && !first) || loading === 'more',
    error: first ? undefined : error,
    hasMore: items.length < total,
    more: () => {
      if (!busy.current && !error && items.length < total) load(page + 1);
    },
    reload: () => load(1),
  };
}

/**
 * ScrollView onScroll handler that loads the next page when the user is ~1.5 screens from the bottom,
 * so lists keep growing without tapping "Load more". Use with scrollEventThrottle={200}.
 */
export const onScrollEnd =
  (list: { hasMore: boolean; more: () => void }) =>
  (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (list.hasMore && contentOffset.y + layoutMeasurement.height >= contentSize.height - layoutMeasurement.height * 1.5) list.more();
  };

type B = ReturnType<typeof useBrowse>;

export function FilterSortBar({ b, hideCats }: { b: B; hideCats?: boolean }) {
  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const { showPrices } = useStore();
  const sortName = SORTS.find(x => x.id === b.sort)!.name;
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.bar}>
        <Pressable style={[st.btn, b.sort !== 'relevance' && st.btnOn]} onPress={() => setSortOpen(true)}>
          <Icon name="sort" size={15} color={b.sort !== 'relevance' ? C.accent : C.muted} />
          <Text style={[st.btnText, b.sort !== 'relevance' && { color: C.accent }]}>
            {b.sort === 'relevance' ? 'Sort' : sortName}
          </Text>
        </Pressable>
        <Pressable style={[st.btn, b.count > 0 && st.btnOn]} onPress={() => setFilterOpen(true)}>
          <Icon name="sliders" size={15} color={b.count ? C.accent : C.muted} />
          <Text style={[st.btnText, b.count > 0 && { color: C.accent }]}>Filters{b.count ? ` · ${b.count}` : ''}</Text>
        </Pressable>
        {showPrices && hasPrice(b.filters) ? (
          <Pressable style={[st.btn, st.btnOn]} onPress={() => b.setFilters(f => ({ ...f, min: null, max: null }))}>
            <Text style={[st.btnText, { color: C.accent }]}>{priceLabel(priceBounds(b.filters))}</Text>
            <Icon name="x" size={14} color={C.accent} />
          </Pressable>
        ) : null}
        <Pressable
          style={[st.btn, b.filters.inStock && st.btnOn]}
          onPress={() => b.setFilters(f => ({ ...f, inStock: !f.inStock }))}>
          <Text style={[st.btnText, b.filters.inStock && { color: C.accent }]}>In stock</Text>
        </Pressable>
        {quickBrands().map(br => {
          const on = b.filters.brands.includes(br.id);
          return (
            <Pressable
              key={br.id}
              style={[st.btn, on && st.btnOn]}
              onPress={() =>
                b.setFilters(f => ({ ...f, brands: on ? f.brands.filter(x => x !== br.id) : [...f.brands, br.id] }))
              }>
              <Text style={[st.btnText, on && { color: C.accent }]}>{br.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Sheet visible={sortOpen} onClose={() => setSortOpen(false)} title="Sort by">
        {/* Guests don't see prices, so no price sort either. */}
        {SORTS.filter(o => showPrices || (o.id !== 'low' && o.id !== 'high')).map(o => {
          const on = o.id === b.sort;
          return (
            <Pressable
              key={o.id}
              style={st.sortRow}
              onPress={() => {
                b.setSort(o.id);
                setSortOpen(false);
              }}>
              <Text style={{ color: on ? C.accent : C.text, fontSize: 16, fontWeight: on ? '800' : '500', flex: 1 }}>{o.name}</Text>
              {on && <Icon name="check" size={20} color={C.accent} />}
            </Pressable>
          );
        })}
      </Sheet>

      <FilterSheet b={b} visible={filterOpen} onClose={() => setFilterOpen(false)} hideCats={hideCats} />
    </>
  );
}

/** A few well-known brands as one-tap chips (when they exist in the catalogue). */
const PINNED_BRANDS = ['havells', 'jaquar', 'supreme', 'anchor', 'hpl', 'hettich'];
const quickBrands = () => {
  const pinned = PINNED_BRANDS.map(n => BRANDS.find(b => b.name.toLowerCase() === n)).filter(Boolean) as { id: string; name: string }[];
  return (pinned.length >= 3 ? pinned : BRANDS).slice(0, 4);
};

function FilterSheet({ b, visible, onClose, hideCats }: { b: B; visible: boolean; onClose: () => void; hideCats?: boolean }) {
  const [draft, setDraft] = useState<Filters>(b.filters);
  const { showPrices } = useStore();
  useEffect(() => {
    if (visible) {
      setDraft(b.filters);
      loadCategories().catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const toggle = (k: 'cats' | 'brands', v: string) =>
    setDraft(d =>
      k === 'cats'
        ? { ...d, cats: d.cats.includes(v) ? [] : [v] } // one category at a time
        : { ...d, brands: d.brands.includes(v) ? d.brands.filter(x => x !== v) : [...d.brands, v] },
    );
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Filters"
      footer={
        <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
          <Btn title="Clear all" variant="outline" style={{ flex: 1 }} onPress={() => setDraft(NO_FILTERS)} />
          <Btn
            title="Apply"
            style={{ flex: 1.4 }}
            onPress={() => {
              b.setFilters(draft);
              onClose();
            }}
          />
        </View>
      }>
      {!hideCats && (
        <>
          <Text style={st.group}>CATEGORY</Text>
          <View style={st.wrap}>
            {CATEGORIES.map(c => (
              <Chip key={c.id} label={c.name} on={draft.cats.includes(c.id)} onPress={() => toggle('cats', c.id)} />
            ))}
          </View>
        </>
      )}
      <Text style={st.group}>BRAND</Text>
      <View style={st.wrap}>
        {BRANDS.map(br => (
          <Chip key={br.id} label={br.name} on={draft.brands.includes(br.id)} onPress={() => toggle('brands', br.id)} />
        ))}
      </View>
      {showPrices ? (
        <>
          <Text style={st.group}>PRICE RANGE</Text>
          <PriceRangeInput value={{ min: draft.min, max: draft.max }} onChange={r => setDraft(d => ({ ...d, ...r }))} />
        </>
      ) : null}
      <Text style={st.group}>AVAILABILITY</Text>
      <Pressable style={st.toggleRow} onPress={() => setDraft(d => ({ ...d, inStock: !d.inStock }))}>
        <Text style={{ color: C.text, fontSize: 16, flex: 1 }}>Show in-stock items only</Text>
        <View style={[st.switch, draft.inStock && { backgroundColor: C.yellow }]}>
          <View style={[st.knob, draft.inStock && { alignSelf: 'flex-end', backgroundColor: C.dark }]} />
        </View>
      </Pressable>
    </Sheet>
  );
}

export function ProductGrid({
  items,
  emptyText,
  loading,
  error,
  hasMore,
  onMore,
  onRetry,
}: {
  items: Product[];
  emptyText?: string;
  loading?: boolean;
  error?: string;
  hasMore?: boolean;
  onMore?: () => void;
  onRetry?: () => void;
}) {
  const { width } = useWindowDimensions();
  const cardW = Math.floor((width - 32 - 12) / 2);
  if (!items.length) {
    if (loading) return <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />;
    if (error)
      return <Empty icon="alert" title="Couldn't load products" sub={error} action={onRetry ? <Btn title="Try again" style={{ marginTop: 20 }} onPress={onRetry} /> : undefined} />;
    return <Empty icon="search" title="No products found" sub={emptyText ?? 'Try removing a filter or searching for something else.'} />;
  }
  return (
    <>
      <View style={st.grid}>
        {items.map(p => (
          <ProductCard key={p.id} p={p} width={cardW} />
        ))}
      </View>
      {/* More pages load by themselves while scrolling (see onScrollEnd); the button is only a fallback. */}
      {hasMore && onMore ? (
        loading ? (
          <ActivityIndicator color={C.accent} style={{ marginTop: 18 }} />
        ) : (
          <Btn title="Load more" variant="outline" style={{ marginHorizontal: 16, marginTop: 18 }} onPress={onMore} />
        )
      ) : null}
    </>
  );
}

const st = StyleSheet.create({
  bar: { paddingHorizontal: 16, gap: 8, paddingVertical: 12 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 38,
  },
  btnOn: { borderColor: C.yellow, backgroundColor: C.yellowDim },
  btnText: { color: C.muted, fontSize: 14, fontWeight: '600' },
  sortRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: C.border },
  group: { color: C.muted, fontSize: 12, fontWeight: '800', letterSpacing: 1.5, marginTop: 18, marginBottom: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: C.border },
  switch: { width: 48, height: 28, borderRadius: 14, backgroundColor: C.border, padding: 3, justifyContent: 'center' },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.dim },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16 },
});
