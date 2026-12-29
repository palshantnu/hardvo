/**
 * Catalog data from the backend, mapped onto the app's `Product` / `Category` shapes and kept in a cache
 * so existing components can keep calling getProduct(id) synchronously.
 *
 * Product keys: "147" = product 147, "147-12" = variant 12 of product 147 (variants share group "147").
 * Prices come from the server already resolved for the signed-in user (customer or partner price), so the
 * cache is cleared whenever the session changes.
 */
import type { Art, Category, Product } from '../data';
import { api, getDeviceId } from './client';
import { cached, saveResponse } from '../redux/store';

// ---------------------------------------------------------------------------
// Cache + change notifications
// ---------------------------------------------------------------------------
const products = new Map<string, Product>();
const listeners = new Set<() => void>();
let version = 0;
let pending = false;

function emit() {
  if (pending) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    version++;
    listeners.forEach(fn => fn());
  }, 0);
}
export const subscribeCatalog = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const catalogVersion = () => version;

/** Drop cached prices (login / logout changes which price applies). */
export function clearProductCache() {
  products.clear();
  emit();
}

export const productKey = (productId: number, variantId?: number | null) => (variantId ? `${productId}-${variantId}` : String(productId));
export const parseKey = (key: string) => {
  const [p, v] = key.split('-').map(Number);
  return { productId: p, variantId: Number.isFinite(v) && v > 0 ? v : null };
};

const placeholder = (id: string): Product => {
  const { productId, variantId } = parseKey(id);
  return {
    id, productId, variantId, name: 'Loading…', brand: '', sku: '', subtitle: '', category: '', art: 'tools', images: [],
    price: 0, customerPrice: 0, stock: Infinity, rating: 0, reviews: 0, tags: [], desc: '', specs: [], partial: true,
  };
};

export const getProduct = (id: string): Product => products.get(id) ?? placeholder(id);
export const hasProduct = (id: string) => products.has(id) && !products.get(id)!.partial;
export const variantsOf = (p: Product): Product[] =>
  p.group ? [...products.values()].filter(x => x.group === p.group && x.variantId !== null) : [];

function upsert(p: Product) {
  const old = products.get(p.id);
  // Keep detail-only fields when a lighter payload (card / cart line) arrives later.
  products.set(p.id, old && !p.detailLoaded ? { ...old, ...p, desc: old.desc || p.desc, specs: old.specs.length ? old.specs : p.specs, images: p.images.length > old.images.length ? p.images : old.images, category: p.category || old.category, group: p.group ?? old.group, detailLoaded: old.detailLoaded } : p);
}

// ---------------------------------------------------------------------------
// Illustration fallback when a product has no photo
// ---------------------------------------------------------------------------
const ART_RULES: [RegExp, Art][] = [
  [/extinguish|fire|safety/i, 'extinguisher'],
  [/tap|faucet|mixer|shower|basin|sink|bath|seat cover|health faucet|jet spray/i, 'tap'],
  [/pipe|cpvc|pvc|elbow|socket.*(pipe|cpvc)|plumb|valve|siphon|connector|nipple|tee|bend/i, 'plumbing'],
  [/mcb|rccb|db box|distribution/i, 'mcb'],
  [/switch|socket|plug|wire|cable|board|electric|regulator|holder/i, 'switch'],
  [/light|bulb|led|lamp|batten|tube/i, 'lights'],
  [/kitchen|channel|drawer|basket|tandem|modular/i, 'kitchen'],
  [/lock|padlock|latch|mortise/i, 'lock'],
  [/screw|nail|bolt|anchor|fastener|rawl|plug/i, 'screws'],
  [/hinge|handle|door|window|stopper|tower/i, 'hinge'],
  [/paint|brush|roller|putty|primer|wall/i, 'paint'],
];
export const artFor = (...texts: (string | null | undefined)[]): Art => {
  const t = texts.filter(Boolean).join(' ');
  return ART_RULES.find(([re]) => re.test(t))?.[1] ?? 'tools';
};

// ---------------------------------------------------------------------------
// Categories & brands (mutated in place so `import { CATEGORIES }` stays live)
// ---------------------------------------------------------------------------
export const CATEGORIES: Category[] = [];
export const BRANDS: { id: string; name: string }[] = [];

const FA_ICON: [RegExp, string][] = [
  [/faucet|droplet|water|bath|shower/i, 'droplet'],
  [/bolt|plug|lightbulb|electric/i, 'zap'],
  [/hammer|tool|screwdriver/i, 'hammer'],
  [/wrench|gear|cog/i, 'wrench'],
  [/kitchen|utensil|blender|sink/i, 'drawer'],
  [/door|key|lock/i, 'lock'],
  [/fire|shield|helmet|first-aid|kit/i, 'shield-check'],
  [/paint|brush|roller|palette/i, 'roller'],
];
const iconFor = (fa: string | null, name: string) => FA_ICON.find(([re]) => re.test(fa ?? '') || re.test(name))?.[1] ?? 'grid';

export const catName = (id: string) => CATEGORIES.find(c => c.id === id)?.name ?? 'All products';
export const brandName = (id: string) => BRANDS.find(b => b.id === id)?.name ?? '';

type CategoriesRaw = { cats: any[]; brands: any[] };

/** Fill CATEGORIES / BRANDS from the API lists. */
function applyCategories(raw: CategoriesRaw) {
  CATEGORIES.splice(
    0,
    CATEGORIES.length,
    ...raw.cats.map(c => ({
      id: String(c.id),
      name: c.shortName || c.name,
      fullName: c.name,
      slug: c.slug ?? undefined,
      art: artFor(c.name),
      icon: iconFor(c.icon, c.name),
      count: c.productCount ?? 0,
      image: c.image ?? null,
      // The CRM icon field holds a Font Awesome class today; an image URL there is used as the 3D icon.
      icon3d: /^https?:\/\/\S+\.(png|webp|gif|jpe?g)(\?\S*)?$/i.test(String(c.icon ?? '').trim()) ? String(c.icon).trim() : null,
    })),
  );
  BRANDS.splice(0, BRANDS.length, ...raw.brands.map(b => ({ id: String(b.id), name: b.name })));
  emit();
}

/** Show the categories saved on the device right away (called once the Redux cache is loaded). */
export function restoreCategories() {
  const raw = cached<CategoriesRaw>('categories');
  if (raw && !CATEGORIES.length) applyCategories(raw);
}

let catsLoaded: Promise<void> | null = null;
/** Refreshes categories + brands from the server (saved in the Redux cache). */
export function loadCategories(force = false) {
  if (catsLoaded && !force) return catsLoaded;
  catsLoaded = (async () => {
    const [cats, brands] = await Promise.all([api<{ items: any[] }>('/categories'), api<{ items: any[] }>('/brands')]);
    const raw: CategoriesRaw = { cats: cats.items, brands: brands.items };
    if (saveResponse('categories', raw) || !CATEGORIES.length) applyCategories(raw);
  })().catch(e => {
    catsLoaded = null;
    throw e;
  });
  return catsLoaded;
}

// ---------------------------------------------------------------------------
// API → Product mapping
// ---------------------------------------------------------------------------
const num = (v: unknown, d = 0) => (v === null || v === undefined || Number.isNaN(Number(v)) ? d : Number(v));
const stockOf = (s: unknown) => (s === null || s === undefined ? Infinity : Number(s));
/**
 * Availability for a Product. The API now sends only `inStock` (boolean) — the exact quantity stays on the
 * server — so stock becomes Infinity (available) or 0 (out). Older payloads with a numeric `stock` still work.
 */
const avail = (o: any): number =>
  o && o.inStock !== undefined && o.inStock !== null ? (o.inStock ? Infinity : 0) : stockOf(o?.stock);

export function fromCard(c: any): Product {
  const price = num(c.price);
  const p: Product = {
    id: String(c.id),
    productId: c.id,
    variantId: null,
    name: c.name ?? 'Product',
    brand: c.brand?.name ?? '',
    brandId: c.brand?.id ? String(c.brand.id) : undefined,
    sku: c.sku ?? '',
    subtitle: '',
    category: '',
    art: artFor(c.name),
    image: c.image ?? null,
    images: c.image ? [c.image] : [],
    price,
    customerPrice: num(c.customerPrice, price),
    partnerPrice: c.partnerPrice ?? null,
    mrp: c.mrp && Number(c.mrp) > price ? Number(c.mrp) : undefined,
    stock: avail(c),
    rating: num(c.rating),
    reviews: num(c.reviews),
    tags: c.tags ?? [],
    hasVariants: !!c.hasVariants,
    group: c.hasVariants ? String(c.id) : undefined,
    desc: '',
    specs: [],
  };
  upsert(p);
  return products.get(p.id)!;
}

/** Product details: stores the product and one entry per variant. Returns the base product. */
export function fromDetail(d: any): Product {
  const price = num(d.price);
  const images: string[] = (d.images ?? []).map((i: any) => i.url).filter(Boolean);
  const desc = d.description || d.shortDescription || '';
  const specs: [string, string][] = d.specs ?? [];
  const category = d.categories?.[0] ? String(d.categories[0].id) : '';
  const hasVariants = (d.variants ?? []).length > 0;
  const base: Product = {
    id: String(d.id),
    productId: d.id,
    variantId: null,
    name: d.name,
    brand: d.brand?.name ?? '',
    brandId: d.brand?.id ? String(d.brand.id) : undefined,
    sku: d.sku ?? '',
    subtitle: d.shortDescription ? String(d.shortDescription).split('\n')[0].slice(0, 80) : '',
    category,
    art: artFor(d.name, d.categories?.[0]?.name),
    image: images[0] ?? null,
    images,
    price,
    customerPrice: num(d.customerPrice, price),
    partnerPrice: d.partnerPrice ?? null,
    mrp: d.mrp && Number(d.mrp) > price ? Number(d.mrp) : undefined,
    stock: avail(d),
    rating: num(d.rating?.average),
    reviews: num(d.rating?.count),
    tags: [],
    hasVariants,
    group: hasVariants ? String(d.id) : undefined,
    desc,
    specs,
    reviewList: d.reviews ?? [],
    wholesale: d.wholesalePricing ?? [],
    deliveryFee: d.delivery?.fee === undefined ? undefined : num(d.delivery.fee),
    freeDeliveryAt: d.delivery?.freeAbove === undefined ? undefined : num(d.delivery.freeAbove),
    detailLoaded: true,
  };
  upsert(base);
  for (const v of d.variants ?? []) {
    const vp = num(v.price);
    upsert({
      ...base,
      id: productKey(d.id, v.id),
      variantId: v.id,
      variant: v.label || v.size || v.value || v.color || `Option ${v.id}`,
      sku: v.sku || base.sku,
      image: v.images?.[0] ?? base.image,
      images: v.images?.length ? [...v.images, ...images] : images,
      price: vp,
      customerPrice: num(v.customerPrice, vp),
      partnerPrice: v.partnerPrice ?? null,
      mrp: v.mrp && Number(v.mrp) > vp ? Number(v.mrp) : undefined,
      stock: avail(v),
      hasVariants: false,
      group: String(d.id),
    });
  }
  emit();
  return products.get(base.id)!;
}

/** Cart / checkout line from the server (already priced for this user). */
export function fromLine(l: any): Product {
  const key = productKey(l.productId, l.variantId);
  const price = num(l.price);
  const existing = products.get(key);
  const p: Product = {
    ...(existing ?? placeholder(key)),
    id: key,
    productId: l.productId,
    variantId: l.variantId ?? null,
    name: l.name ?? existing?.name ?? 'Product',
    brand: l.brand ?? existing?.brand ?? '',
    sku: l.sku ?? existing?.sku ?? '',
    variant: l.variantLabel ?? existing?.variant,
    art: existing?.art ?? artFor(l.name),
    image: l.image ?? existing?.image ?? null,
    images: existing?.images?.length ? existing.images : l.image ? [l.image] : [],
    price,
    customerPrice: num(l.customerPrice, price),
    partnerPrice: l.partnerPrice ?? null,
    mrp: l.mrp && Number(l.mrp) > price ? Number(l.mrp) : undefined,
    stock: avail(l),
    partial: false,
  };
  upsert(p);
  return products.get(key)!;
}

/** Order line: only fills the cache when the product isn't known yet (old orders keep their own price). */
export function fromOrderLine(l: any) {
  const key = productKey(l.productId, l.variantId);
  if (!products.has(key)) {
    products.set(key, { ...placeholder(key), name: l.name ?? 'Product', art: artFor(l.name), image: l.image ?? null, images: l.image ? [l.image] : [], price: num(l.price), customerPrice: num(l.price), variant: l.variantLabel ?? undefined });
  }
  return key;
}

export const emitCatalog = emit;

// ---------------------------------------------------------------------------
// Fetchers
// ---------------------------------------------------------------------------
export type ListQuery = {
  q?: string;
  categoryId?: string;
  subCategoryId?: string;
  brandIds?: string[];
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  featured?: boolean;
  trending?: boolean;
  newArrival?: boolean;
  sort?: 'relevance' | 'price_asc' | 'price_desc' | 'newest' | 'name_asc' | 'popular' | 'rating';
  page?: number;
  pageSize?: number;
};
export type ProductPage = { items: Product[]; total: number; page: number; pageSize: number };

export const toPage = (r: any): ProductPage => {
  const items = (r.items ?? []).map(fromCard);
  emit();
  return { items, total: r.total ?? items.length, page: r.page ?? 1, pageSize: r.pageSize ?? items.length };
};

// Raw fetchers (JSON as the API sends it — this is what the Redux cache stores) + their mappers.
export const fetchProductsRaw = (q: ListQuery) => api(q.q ? '/search' : '/products', { query: q as any });
export const fetchProductRaw = (id: number | string) => api(`/products/${id}`);
export const fetchRelatedRaw = (id: number) => api(`/products/${id}/related`);
export const fetchSimilarRaw = (id: number) => api(`/products/${id}/similar`);
export const fetchStore3dRaw = (key: string, pageSize = 30) => api<any>(`/store3d/sections/${key}/products`, { query: { pageSize } });
export const mapStore3d = (r: any) => ({ section: r.section, ...toPage(r) });

export const listProducts = (q: ListQuery) => fetchProductsRaw(q).then(toPage);
export const relatedProducts = (id: number) => api(`/products/${id}/related`).then(toPage);
export const similarProducts = (id: number) => api(`/products/${id}/similar`).then(toPage);
export const loadProduct = (id: number | string) => api(`/products/${id}`).then(fromDetail);
export const searchSuggest = (q: string) => api<{ products: { id: number; name: string }[]; brands: any[]; categories: any[] }>('/search/suggest', { query: { q } });
/** Upload a photo to the backend vision search; the provider key stays server-side. */
export async function searchByImage(
  image: { uri: string; type?: string; fileName?: string },
  /** Box around one product, as fractions of the photo; the server crops to it before identifying. */
  crop?: { x: number; y: number; w: number; h: number } | null,
) {
  const form = new FormData();
  form.append('image', {
    uri: image.uri,
    name: image.fileName || `hardvo-search-${Date.now()}.jpg`,
    type: image.type || 'image/jpeg',
  } as any);
  if (crop) form.append('crop', [crop.x, crop.y, crop.w, crop.h].map(n => n.toFixed(4)).join(','));
  return api<{ query: string }>('/search/image', { method: 'POST', body: form });
}
/** Pull the product keyword out of a spoken sentence via the backend (Gemini); the provider key stays server-side. */
export const voiceSearchQuery = (text: string) =>
  api<{ query: string }>('/search/voice', { method: 'POST', body: { text } }).then(r => (r.query ?? '').trim());
export const store3dProducts = (key: string, pageSize = 30) => fetchStore3dRaw(key, pageSize).then(mapStore3d);

export type Offer = {
  id: number;
  code: string;
  name: string;
  discountType: string;
  discountValue: number;
  maxDiscount: number | null;
  minOrderAmount: number | null;
  validTill: string | null;
  freeDelivery: boolean;
  firstOrderOnly: boolean;
};
export type BannerLink = {
  type: 'all' | 'offers' | 'category' | 'subcategory' | 'brand' | 'product' | 'search';
  categoryId?: number;
  subCategoryId?: number;
  brandId?: number;
  productId?: number;
  slug?: string;
  q?: string;
  title?: string;
};
export type Banner = { id: number | string; title: string; image: string; link?: BannerLink };
export type HomeSection = { key: string; title: string; highlight: string; categoryId: number | null; subCategoryId: number | null; total: number; items: Product[] };
export type HomeBrand = { id: number; name: string; logo: string | null; productCount: number };
export type Home = { banners: Banner[]; sections: HomeSection[]; brands: HomeBrand[]; featured: Product[]; offers: Offer[]; topSelling: Product[] };

export const fetchHomeRaw = () => api<any>('/home');
export function mapHome(h: any): Home {
  h = h ?? {};
  const r: Home = {
    banners: h.banners ?? [],
    sections: (h.sections ?? []).map((s: any) => ({ ...s, items: (s.items ?? []).map(fromCard) })),
    brands: h.brands ?? [],
    featured: (h.featured ?? []).map(fromCard),
    offers: h.offers ?? [],
    topSelling: (h.topSelling ?? []).map(fromCard),
  };
  emit();
  return r;
}
export async function loadHome(): Promise<Home> {
  const [h] = await Promise.all([fetchHomeRaw(), loadCategories().catch(() => undefined)]);
  return mapHome(h);
}

/** Recently viewed — stored in RecentlyViewedProducts (by customer when logged in, else by device id). */
export async function recordView(productId: number) {
  const deviceId = await getDeviceId();
  await api('/recently-viewed', { method: 'POST', body: { productId, deviceId } }).catch(() => undefined);
}
export async function fetchRecentRaw() {
  const deviceId = await getDeviceId();
  return api<{ items: any[] }>('/recently-viewed', { query: { deviceId } });
}
export function mapRecent(r: { items: any[] } | null | undefined): Product[] {
  const items = (Array.isArray(r?.items) ? r!.items : []).map(fromCard);
  emit();
  return items;
}
export const loadRecentlyViewed = () => fetchRecentRaw().then(mapRecent);

export const loadOffers = () => api<{ items: Offer[] }>('/home/offers').then(r => r.items);

export const offerLabel = (o: Offer) =>
  /perc|%/i.test(o.discountType) ? `${Number(o.discountValue)}% off` : `₹${Number(o.discountValue)} off`;
