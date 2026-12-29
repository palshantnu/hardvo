/**
 * App state, backed by the HARDVO backend.
 * - Guests browse and fill a local cart; after OTP login the cart is merged into the server cart (Cart table).
 * - Logged-in cart totals, coupons and stock checks come from the server (POST /checkout/summary).
 * - Addresses, orders and profile are server data.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { currentPosition, distanceM, reverseGeocode, type GeoAddress } from './api/geo';
import { api, ApiError, errorMessage, getSession, loadSession, onSessionExpired, refreshSession, saveSession, type SessionUser } from './api/client';
import {
  catalogVersion, clearProductCache, emitCatalog, fromLine, getProduct, loadOffers, parseKey, productKey, subscribeCatalog, type Offer,
} from './api/catalog';
import { addressBody, mapAddress, mapOrderDetail, mapOrderSummary, mapRequestDetail, toBill, type Bill, type Line, type Order } from './api/shop';
import { notify } from './notify';
import { initPush, clearPush } from './push';
import { cached, cacheActions, saveResponse, store as reduxStore } from './redux/store';
import { Address, COUPON, DELIVERY_FEE, FREE_DELIVERY_AT, GST_RATE, NO_ADDRESS, PartnerType, Product, Role } from './data';

export type { Bill, Line, Order } from './api/shop';

export type User = {
  name: string;
  email: string;
  phone: string;
  type: 'customer' | 'partner';
  partnerType?: PartnerType;
  partnerId?: string;
  partnerCategory?: string;
  business?: string;
  gstin?: string;
  since?: string;
  serviceArea?: string;
  walletBalance?: number;
  gender?: string;
  alternatePhone?: string;
};

/** A partner / AOA-RWA registration saved in the Employees table. */
export type Application = {
  /** EmployeesDepartmentType id / name (e.g. 2 'Partner'). */
  departmentTypeId: number | null;
  typeName: string | null;
  partnerType: string;
  status: 'pending' | 'active';
  submittedAt?: string | null;
};

/**
 * Steps after OTP login. Saved on the phone per mobile number, so a user who closes the app half-way
 * comes back to the same step (role picker, or the form with what they had typed).
 *  checking → role → (customer) done
 *                  → (partner / aoa-rwa) form → done
 */
export type Onboarding = {
  step: 'checking' | 'role' | 'form' | 'done';
  role?: Role;
  draft?: Record<string, string>;
  application?: Application | null;
};
type SavedOnboarding = { step: 'role' | 'form' | 'done'; role?: Role; draft?: Record<string, string> };
const ONBOARD_KEY = 'hardvo.onboarding.v1';
/** Government ids are never kept in the on-phone draft; they are typed again if the app was closed. */
const NOT_SAVED = ['aadharNumber', 'panNumber'];

async function readOnboarding(phone: string): Promise<SavedOnboarding | null> {
  try {
    const all = JSON.parse((await AsyncStorage.getItem(ONBOARD_KEY)) ?? '{}');
    const saved = all?.[phone];
    // Older app versions saved roles as names ('partner', 'aoa-rwa', 'contractor'); roles are CRM type ids now.
    if (saved && saved.role !== undefined && saved.role !== 'customer' && typeof saved.role !== 'number') {
      return saved.step === 'done' ? { step: 'done' } : { step: 'role' };
    }
    return saved ?? null;
  } catch {
    return null;
  }
}
let onboardWrites: Promise<unknown> = Promise.resolve();
function writeOnboarding(phone: string, o: SavedOnboarding) {
  const draft = o.draft ? Object.fromEntries(Object.entries(o.draft).filter(([k]) => !NOT_SAVED.includes(k))) : undefined;
  onboardWrites = onboardWrites.then(async () => {
    try {
      const all = JSON.parse((await AsyncStorage.getItem(ONBOARD_KEY)) ?? '{}') || {};
      all[phone] = { ...o, draft };
      await AsyncStorage.setItem(ONBOARD_KEY, JSON.stringify(all));
    } catch {
      /* ignore */
    }
  });
}

export const GUEST: User = { name: 'Guest', email: '', phone: '', type: 'customer' };

export type Quote = {
  bill: Bill;
  problems: { productId: number; variantId: number | null; name: string; problem: string; requested: number }[];
  couponError: string | null;
  paymentMethods: string[];
  lines: Line[];
};

type Store = {
  ready: boolean;
  phone: string;
  setPhone: (p: string) => void;
  user: User;
  /** Guests can browse and fill a cart; login is required to check out. */
  loggedIn: boolean;
  /** Verifies the phone with the backend (Firebase ID token, or phone only in dev bypass) and starts a session. */
  loginWithPhone: (phone: string, idToken?: string, testCode?: string) => Promise<SessionUser>;
  logout: () => void;
  updateUser: (u: Partial<User>) => void;
  saveProfile: (u: { name?: string; email?: string; gender?: string; alternatePhone?: string }) => Promise<void>;
  isPartner: boolean;
  /**
   * Non-customer roles (partner / AoA-RWA / contractor / any CRM type except customer) — whether approved or
   * still pending. They never see prices and place a "request order" that HARDVO prices and confirms.
   */
  requestMode: boolean;
  /** Prices are shown only to logged-in CUSTOMERS (never to guests or non-customer roles). */
  showPrices: boolean;
  priceOf: (p: Product) => number;
  onboarding: Onboarding;
  /** Role picked after OTP. null = back to the role picker (from the form). */
  chooseRole: (r: Role | null) => void;
  /** Keeps the half-filled registration form on the phone. */
  saveDraft: (d: Record<string, string>) => void;
/** Sends the partner / AOA-RWA form (Employees table). */
  submitApplication: (form: Record<string, string | number>) => Promise<Application | null>;
  sessionExpired: boolean;
  setSessionExpired: (v: boolean) => void;
  catalogVersion: number;

  lines: Line[];
  qty: (id: string) => number;
  add: (id: string) => void;
  remove: (id: string) => void;
  setQty: (id: string, q: number) => void;
  removeLine: (id: string) => void;
  clear: () => void;
  refreshCart: () => Promise<void>;
  billFor: (lines: Line[]) => Bill;
  bill: Bill;
  itemTotal: number;
  discount: number;
  toPay: number;
  /** Server checkout quote for the cart or a Buy Now item (prices, coupon, stock, payment methods). */
  quote: (buyNow?: { id: string; qty: number }) => Promise<Quote>;

  offers: Offer[];
  couponApplied: boolean;
  setCouponApplied: (v: boolean) => void;
  /** Code typed by the user (any coupon), or null to remove. */
  couponCode: string | null;
  applyCoupon: (code: string | null) => void;
  /** The offer matching the current code (from the Coupons table), if it's a public one. */
  couponOffer: Offer | null;
  couponError: string | null;
  wishlist: string[];
  toggleWish: (id: string) => void;
  payMethod: string;
  setPayMethod: (m: string) => void;
  /** 'COD' | 'ONLINE' — what the server currently accepts */
  paymentMethods: string[];

  addresses: Address[];
  addAddress: (a: Omit<Address, 'id'>) => Promise<void>;
  refreshAddresses: () => Promise<void>;
  addressId: string;
  setAddressId: (id: string) => void;
  address: Address;
  /** Location picked on the map / GPS. Kept on this phone only (guests too) until saved as an address. */
  pinned: GeoAddress | null;
  setPinned: (g: GeoAddress | null) => void;
  contact: { name: string; phone: string };
  setContact: (c: { name: string; phone: string }) => void;

  orders: Order[];
  ordersLoading: boolean;
  refreshOrders: () => Promise<void>;
  loadOrder: (id: string) => Promise<Order>;
  cancelOrder: (id: string, reason?: string) => Promise<void>;
  lastOrder: Order | null;
  placeOrder: (lines: Line[], fromCart: boolean, expectedTotal?: number) => Promise<Order>;
  /** Non-customer roles: place a request order (no price / payment). */
  placeRequest: () => Promise<{ id: number; requestNumber: string; status: string }>;
  recent: string[];
  pushRecent: (q: string) => void;
};

const Ctx = createContext<Store | null>(null);
const LOCAL_KEY = 'hardvo.local.v1';

const userFromSession = (s: SessionUser): User => ({
  name: s.name || 'HARDVO customer',
  email: '',
  phone: s.mobile,
  type: s.userType,
  partnerType: s.partnerType ?? undefined,
});

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const version = useSyncExternalStore(subscribeCatalog, catalogVersion);
  const [ready, setReady] = useState(false);
  const [phone, setPhone] = useState('');
  const [user, setUser] = useState<User>(GUEST);
  const [loggedIn, setLoggedIn] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [onboarding, setOnboardingState] = useState<Onboarding>({ step: 'checking' });
  const onboardingRef = useRef<Onboarding>(onboarding);
  const setOnboarding = (o: Onboarding) => {
    onboardingRef.current = o;
    setOnboardingState(o);
  };

  const [lines, setLinesState] = useState<Line[]>([]);
  const linesRef = useRef<Line[]>([]);
  const setLines = (u: Line[] | ((l: Line[]) => Line[])) => {
    const next = typeof u === 'function' ? u(linesRef.current) : u;
    linesRef.current = next;
    setLinesState(next);
  };
  const [serverBill, setServerBill] = useState<Bill | null>(null);
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const couponRef = useRef<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<string[]>(['COD']);

  const [wishlist, setWishlist] = useState<string[]>([]);
  const [payMethod, setPayMethod] = useState('cod');
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState('');
  const [contact, setContact] = useState({ name: '', phone: '' });
  const [orders, setOrders] = useState<Order[]>([]);
  const ordersRef = useRef<Order[]>([]);
  ordersRef.current = orders;
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [lastOrder, setLastOrder] = useState<Order | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [pinned, setPinnedState] = useState<GeoAddress | null>(null);
  /** true = show the pinned / detected location instead of the default saved address. */
  const [usePinned, setUsePinned] = useState(false);
  const [addrFetched, setAddrFetched] = useState(false);
  const [autoGeo, setAutoGeo] = useState<GeoAddress | null>(null);
  const pinnedRef = useRef<GeoAddress | null>(null);
  pinnedRef.current = pinned;
  const autoDecided = useRef('');
  const loggedInRef = useRef(false);

  // ---------------------------------------------------------------------------
  // Cart
  // ---------------------------------------------------------------------------
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** Cart writes queued or running. While more than one is waiting, the server's (older) cart must not overwrite what the user just tapped. */
  const pendingOps = useRef(0);
  /** Server cart row id per product key, remembered from every cart response (also when the screen copy isn't replaced). */
  const cartIds = useRef<Record<string, number>>({});
  const rememberCartIds = (items: any[] | undefined) => {
    (items ?? []).forEach(i => {
      if (i?.cartId && i.productId) cartIds.current[productKey(i.productId, i.variantId)] = i.cartId;
    });
  };

  const syncCart = useCallback(async () => {
    if (!loggedInRef.current) return;
    // Newer taps are queued: the last one syncs. Applying this response now would undo them for a moment (the "loop" glitch).
    if (pendingOps.current > 1) return;
    const r = await api<any>('/checkout/summary', { method: 'POST', body: { couponCode: couponRef.current ?? undefined } });
    rememberCartIds(r.items);
    if (pendingOps.current > 1) return;
    setLines(r.items.map((i: any) => ({ id: fromLine(i).id, qty: i.qty, cartId: i.cartId, inStock: i.inStock, problem: i.problem })));
    setServerBill(toBill(r.bill));
    setCouponError(r.couponError ?? null);
    setPaymentMethods((r.paymentMethods ?? []).map((m: any) => m.id));
    emitCatalog();
  }, []);

  /** Serialises cart writes; on failure shows the reason and re-syncs with the server. */
  const run = (fn: () => Promise<unknown>) => {
    pendingOps.current += 1;
    queue.current = queue.current
      .then(fn)
      .catch(async e => {
        notify(errorMessage(e));
        await syncCart().catch(() => undefined);
      })
      .finally(() => {
        pendingOps.current = Math.max(0, pendingOps.current - 1);
      });
    return queue.current;
  };

  /** Looked up when the write runs (not when tapped), so an item added a moment ago can be changed / removed too. */
  const cartIdOf = (id: string) => linesRef.current.find(l => l.id === id)?.cartId ?? cartIds.current[id];

  const add = (id: string) => {
    const p = getProduct(id);
    if (p.hasVariants) {
      notify('Please choose a size / variant first');
      return;
    }
    if (!p.partial && !(p.price > 0)) {
      notify('This product is price on request — please enquire on WhatsApp');
      return;
    }
    setLines(ls => (ls.some(l => l.id === id) ? ls.map(l => (l.id === id ? { ...l, qty: l.qty + 1 } : l)) : [...ls, { id, qty: 1 }]));
    if (loggedInRef.current) {
      run(async () => {
        const { productId, variantId } = parseKey(id);
        const r = await api<any>('/cart/items', { method: 'POST', body: { productId, variantId, qty: 1 } });
        rememberCartIds(r?.items);
        await syncCart();
      });
    }
  };

  const setQty = (id: string, q: number) => {
    const next = Math.max(0, q);
    setLines(ls => ls.map(l => (l.id === id ? { ...l, qty: next } : l)).filter(l => l.qty > 0));
    if (loggedInRef.current) {
      run(async () => {
        const cartId = cartIdOf(id);
        if (cartId) {
          const r = await api<any>(`/cart/items/${cartId}`, { method: 'PATCH', body: { qty: next } });
          if (next === 0) delete cartIds.current[id];
          else rememberCartIds(r?.items);
        }
        await syncCart();
      });
    }
  };

  const remove = (id: string) => setQty(id, (linesRef.current.find(l => l.id === id)?.qty ?? 0) - 1);

  const removeLine = (id: string) => {
    setLines(ls => ls.filter(l => l.id !== id));
    if (loggedInRef.current) {
      run(async () => {
        const cartId = cartIdOf(id);
        if (cartId) {
          await api(`/cart/items/${cartId}`, { method: 'DELETE' });
          delete cartIds.current[id];
        }
        await syncCart();
      });
    }
  };

  const clear = () => {
    setLines([]);
    cartIds.current = {};
    if (loggedInRef.current) {
      run(async () => {
        await api('/cart', { method: 'DELETE' });
        await syncCart();
      });
    }
  };

  /** Local estimate (guests, or while the server total is loading). */
  const billFor = (ls: Line[]): Bill => {
    let mrpTotal = 0;
    let itemTotal = 0;
    let units = 0;
    ls.forEach(l => {
      const p = getProduct(l.id);
      itemTotal += p.price * l.qty;
      mrpTotal += (p.mrp ?? p.price) * l.qty;
      units += l.qty;
    });
    // Guests: estimate from the public offer; logged-in users get the server's validated discount.
    let coupon = 0;
    const o = couponCode ? offers.find(x => x.code.toLowerCase() === couponCode.toLowerCase()) : undefined;
    if (o && itemTotal >= Number(o.minOrderAmount ?? 0)) {
      coupon = /perc|%/i.test(o.discountType) ? Math.round((itemTotal * Number(o.discountValue)) / 100) : Number(o.discountValue);
      if (o.maxDiscount) coupon = Math.min(coupon, Number(o.maxDiscount));
      coupon = Math.min(coupon, itemTotal);
    }
    const after = itemTotal - coupon;
    const delivery = !ls.length || after >= FREE_DELIVERY_AT ? 0 : DELIVERY_FEE;
    const toPay = after + delivery;
    const gst = Math.round(itemTotal - itemTotal / (1 + GST_RATE));
    return { count: ls.length, units, mrpTotal, itemTotal, productDiscount: mrpTotal - itemTotal, coupon, delivery, gst, toPay, freeDeliveryAt: FREE_DELIVERY_AT };
  };
  const bill = loggedIn && serverBill ? serverBill : billFor(lines);

  const quote = async (buyNow?: { id: string; qty: number }): Promise<Quote> => {
    const bn = buyNow ? { ...parseKey(buyNow.id), qty: buyNow.qty } : undefined;
    const r = await api<any>('/checkout/summary', {
      method: 'POST',
      body: { couponCode: couponRef.current ?? undefined, buyNow: bn, addressId: addressId ? Number(addressId) : undefined },
    });
    const ls = r.items.map((i: any) => ({ id: fromLine(i).id, qty: i.qty, cartId: i.cartId, inStock: i.inStock, problem: i.problem }));
    emitCatalog();
    const methods = (r.paymentMethods ?? []).map((m: any) => m.id);
    setPaymentMethods(methods);
    return { bill: toBill(r.bill), problems: r.problems ?? [], couponError: r.couponError ?? null, paymentMethods: methods, lines: ls };
  };

  const applyCoupon = (raw: string | null) => {
    const code = raw?.trim() ? raw.trim() : null;
    couponRef.current = code;
    setCouponCode(code);
    setCouponError(null);
    if (loggedInRef.current) run(syncCart);
  };
  const setCouponApplied = (v: boolean) => applyCoupon(v ? COUPON.code : null);

  // ---------------------------------------------------------------------------
  // Account data
  // ---------------------------------------------------------------------------
  const applyAddresses = (items: any[]) => {
    const list = items.map(mapAddress).filter(Boolean) as Address[];
    setAddresses(list);
    setAddressId(cur => (list.some(a => a.id === cur) ? cur : list.find(a => a.isDefault)?.id ?? list[0]?.id ?? ''));
  };

  const applyOrders = (items: any[]) => {
    setOrders(prev =>
      items.map(o => {
        const s = mapOrderSummary(o);
        const known = prev.find(x => x.id === s.id);
        return known?.detail ? { ...known, ...s, address: known.address, saved: known.saved, detail: known.detail } : s;
      }),
    );
    emitCatalog();
  };

  const refreshAddresses = useCallback(async () => {
    const r = await api<{ items: any[] }>('/addresses');
    saveResponse('me:addresses', r.items);
    applyAddresses(r.items);
    setAddrFetched(true);
  }, []);

  const refreshOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const r = await api<{ items: any[] }>('/orders', { query: { pageSize: 50 } });
      // Unchanged since last time → nothing to update.
      if (saveResponse('me:orders', r.items) || !ordersRef.current.length) applyOrders(r.items);
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const loadOrder = useCallback(async (id: string) => {
    // Request orders have an id like "req-12" → the request endpoint; everything else is a normal order.
    const o = id.startsWith('req-')
      ? mapRequestDetail(await api(`/orders/request/${id.slice(4)}`))
      : mapOrderDetail(await api(`/orders/${id}`));
    setOrders(prev => (prev.some(x => x.id === o.id) ? prev.map(x => (x.id === o.id ? o : x)) : [o, ...prev]));
    emitCatalog();
    return o;
  }, []);

  const refreshProfile = useCallback(async (s: SessionUser) => {
    const p = await api<any>('/profile');
    let partner: any = null;
    if (s.userType === 'partner') partner = await api<any>('/profile/partner').catch(() => null);
    saveResponse('me:profile', { p, partner });
    applyProfile(s, p, partner);
  }, []);

  const applyProfile = (s: SessionUser, p: any, partner: any) => {
    // An older app build could save a null profile on the phone; treat it as empty instead of crashing at start-up.
    p = p ?? {};
    setUser(u => ({
      ...u,
      name: p.fullName || partner?.name || u.name,
      email: p.email ?? '',
      phone: s.mobile,
      gender: p.gender ?? undefined,
      alternatePhone: p.alternatePhone ?? undefined,
      walletBalance: p.walletBalance ?? 0,
      partnerId: partner?.partnerCode ?? undefined,
      partnerCategory: partner?.category ?? undefined,
      business: partner?.society ?? undefined,
      serviceArea: partner ? [partner.city, partner.state].filter(Boolean).join(', ') : undefined,
      since: partner?.partnerSince ? new Date(partner.partnerSince).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : undefined,
    }));
    setContact(c => (c.name ? c : { name: p.fullName || partner?.name || '', phone: s.mobile }));
  };

  /** Where this user is in the post-login steps: saved progress on the phone + registration on the server. */
  const resolveOnboarding = async (s: SessionUser) => {
    const stillMe = () => loggedInRef.current && getSession()?.user.mobile === s.mobile;
    if (s.userType === 'partner') {
      setOnboarding({ step: 'done' });
      writeOnboarding(s.mobile, { step: 'done' });
      return;
    }
    const saved = await readOnboarding(s.mobile);
    if (!stillMe()) return;
    if (saved?.step === 'done') setOnboarding({ step: 'done', role: saved.role });
    let application: Application | null | undefined;
    try {
      // Don't keep the user on a spinner if the network is slow: fall back to what's saved after 8 s.
      const r = await Promise.race([
        api<{ application: Application | null }>('/onboarding'),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
      ]);
      application = r.application;
    } catch {
      application = undefined; // offline → go by what's saved on the phone
    }
    if (!stillMe()) return;
    if (application) {
      const role = application.departmentTypeId ?? undefined;
      setOnboarding({ step: 'done', role, application });
      writeOnboarding(s.mobile, { step: 'done', role });
    } else if (saved?.step === 'done') {
      setOnboarding({ step: 'done', role: saved.role, application: null });
    } else if (saved) {
      setOnboarding({ step: saved.step, role: saved.role, draft: saved.draft });
    } else {
      setOnboarding({ step: 'role' });
    }
  };

  const afterLogin = useCallback(
    async (s: SessionUser, guestLines: Line[]) => {
      loggedInRef.current = true;
      setOnboarding({ step: 'checking' });
      resolveOnboarding(s).catch(() => setOnboarding({ step: 'role' }));
      setUser(userFromSession(s));
      setPhone(s.mobile);
      setLoggedIn(true);
      setSessionExpired(false);
      void initPush(); // register this device for FCM order notifications
      clearProductCache(); // prices change for partners
      // Saved account data shows immediately; the requests below refresh it.
      if (cached<string>('me:owner') !== s.mobile) {
        reduxStore.dispatch(cacheActions.clearPrefix('me:'));
        saveResponse('me:owner', s.mobile);
      }
      const savedProfile = cached<{ p: any; partner: any }>('me:profile');
      if (savedProfile) applyProfile(s, savedProfile.p, savedProfile.partner);
      const savedAddresses = cached<any[]>('me:addresses');
      if (savedAddresses) applyAddresses(savedAddresses);
      const savedOrders = cached<any[]>('me:orders');
      if (savedOrders) applyOrders(savedOrders);
      // Move the guest cart into the server cart.
      await run(async () => {
        for (const l of guestLines) {
          const { productId, variantId } = parseKey(l.id);
          await api('/cart/items', { method: 'POST', body: { productId, variantId, qty: l.qty } }).catch(() => undefined);
        }
        await syncCart();
      });
      await Promise.all([refreshProfile(s), refreshAddresses(), refreshOrders()]).catch(e => notify(errorMessage(e)));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const resetToGuest = () => {
    loggedInRef.current = false;
    reduxStore.dispatch(cacheActions.clearPrefix('me:'));
    setAddrFetched(false);
    setUser(GUEST);
    setLoggedIn(false);
    setOnboarding({ step: 'checking' });
    setLines([]);
    cartIds.current = {};
    setServerBill(null);
    setAddresses([]);
    setAddressId('');
    setOrders([]);
    setLastOrder(null);
    setContact({ name: '', phone: '' });
    clearProductCache();
  };

  // Restore session + local preferences on launch.
  useEffect(() => {
    onSessionExpired(() => {
      resetToGuest();
      setSessionExpired(true);
    });
    (async () => {
      try {
        const local = JSON.parse((await AsyncStorage.getItem(LOCAL_KEY)) ?? '{}');
        if (Array.isArray(local.wishlist)) setWishlist(local.wishlist);
        if (Array.isArray(local.recent)) setRecent(local.recent);
        if (local.pinned && typeof local.pinned.latitude === 'number') setPinnedState(local.pinned);
      } catch {
        /* ignore */
      }
      loadOffers()
        .then(list => {
          setOffers(list);
          const o = list.find(x => /perc|%/i.test(x.discountType)) ?? list[0];
          if (o) {
            COUPON.code = o.code;
            COUPON.pct = /perc|%/i.test(o.discountType) ? Number(o.discountValue) / 100 : 0;
            COUPON.minOrder = Number(o.minOrderAmount ?? 0);
            COUPON.maxDiscount = Number(o.maxDiscount ?? 0);
          }
        })
        .catch(() => undefined);
      const s = await loadSession();
      setReady(true);
      if (s) afterLogin(s.user, []).catch(() => undefined);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-detect the location when the app opens (silently ignored if permission is denied or GPS is off).
  useEffect(() => {
    if (!ready) return;
    let live = true;
    (async () => {
      try {
        const p = await currentPosition({ background: true });
        const last = pinnedRef.current;
        // Same place as last time → reuse the stored address instead of paying for another lookup.
        const g = last && distanceM(last, p) < 150 ? last : await reverseGeocode(p.latitude, p.longitude);
        if (live) setAutoGeo({ ...g, latitude: p.latitude, longitude: p.longitude });
      } catch {
        /* no permission / no GPS — keep the saved address or the last pinned location */
      }
    })();
    return () => {
      live = false;
    };
  }, [ready]);

  // Near a saved address (≤ 1 km) → select it. Otherwise deliver to the detected location.
  // Logged-in users: decide only after their saved addresses have loaded (re-decided once after login).
  useEffect(() => {
    if (!autoGeo) return;
    if (getSession() && !addrFetched) return;
    const key = String(addrFetched);
    if (autoDecided.current === key) return;
    autoDecided.current = key;
    const nearest = addresses
      .filter(a => a.latitude != null && a.longitude != null)
      .map(a => ({ a, d: distanceM(autoGeo, { latitude: Number(a.latitude), longitude: Number(a.longitude) }) }))
      .sort((x, y) => x.d - y.d)[0];
    if (nearest && nearest.d <= 1000) {
      setAddressId(nearest.a.id);
      setUsePinned(false);
    } else {
      setPinnedState(autoGeo);
      setUsePinned(true);
    }
  }, [autoGeo, addrFetched, addresses]);

  useEffect(() => {
    if (ready) AsyncStorage.setItem(LOCAL_KEY, JSON.stringify({ wishlist, recent, pinned })).catch(() => undefined);
  }, [wishlist, recent, pinned, ready]);

  const loginWithPhone = async (p: string, idToken?: string, testCode?: string) => {
    const r = await api<any>('/auth/login', { method: 'POST', body: idToken ? { idToken } : { phone: p, code: testCode }, auth: false });
    await saveSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, user: r.user });
    const guestLines = linesRef.current;
    await afterLogin(r.user, guestLines);
    return r.user as SessionUser;
  };

  const chooseRole = (r: Role | null) => {
    const mobile = getSession()?.user.mobile;
    if (!mobile) return;
    const cur = onboardingRef.current;
    if (r === 'customer') {
      setOnboarding({ step: 'done', role: 'customer', application: null });
      writeOnboarding(mobile, { step: 'done', role: 'customer' });
    } else if (r === null) {
      setOnboarding({ ...cur, step: 'role' });
      writeOnboarding(mobile, { step: 'role', role: cur.role, draft: cur.draft });
    } else {
      setOnboarding({ ...cur, step: 'form', role: r });
      writeOnboarding(mobile, { step: 'form', role: r, draft: cur.draft });
    }
  };

  const saveDraft = (d: Record<string, string>) => {
    const mobile = getSession()?.user.mobile;
    const cur = onboardingRef.current;
    if (!mobile || cur.step !== 'form') return;
    onboardingRef.current = { ...cur, draft: d };
    writeOnboarding(mobile, { step: 'form', role: cur.role, draft: d });
  };

  const submitApplication = async (form: Record<string, string | number>) => {
    const mobile = getSession()?.user.mobile;
    const role = onboardingRef.current.role;
    if (!mobile || typeof role !== 'number') throw new Error('Choose how you use HARDVO first');
    let application: Application | null = null;
    try {
      application = (await api<{ application: Application }>('/onboarding/partner', { method: 'POST', body: { ...form, departmentTypeId: role } })).application;
    } catch (e) {
      // Already registered (e.g. submitted from another mobile) → nothing more to fill.
      if (e instanceof ApiError && e.status === 409) application = e.details?.application ?? null;
      else throw e;
    }
    setOnboarding({ step: 'done', role, application });
    writeOnboarding(mobile, { step: 'done', role });
    // Auto-approved registrations get partner prices straight away.
    if (application?.status === 'active') {
      const s = await refreshSession();
      if (s) await afterLogin(s.user, []);
    }
    return application;
  };

  const logout = () => {
    void clearPush(); // best-effort: drop this device's FCM token
    api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    saveSession(null);
    resetToGuest();
  };

  const placeOrder = async (ls: Line[], fromCart: boolean, expectedTotal?: number) => {
    if (!addressId) throw new Error('Please add a delivery address');
    const first = ls[0];
    const r = await api<any>('/orders', {
      method: 'POST',
      body: {
        addressId: Number(addressId),
        paymentMethod: payMethod === 'cod' ? 'COD' : 'ONLINE',
        couponCode: couponRef.current ?? undefined,
        buyNow: fromCart || !first ? undefined : { ...parseKey(first.id), qty: first.qty },
        contactName: contact.name || undefined,
        contactPhone: contact.phone || undefined,
        expectedTotal,
      },
    });
    if (r.payment) {
      // Online payment needs the Razorpay SDK in the app (not added yet); the server only offers it when configured.
      notify('Online payment is not available in this app version yet. Please choose Cash on delivery.');
    }
    const o = await loadOrder(String(r.order.id));
    setLastOrder(o);
    if (fromCart) await run(syncCart);
    refreshOrders().catch(() => undefined);
    return o;
  };

  /** Non-customer: place a request (no price, no payment). The server prices & confirms it later. */
  const placeRequest = async () => {
    const body: Record<string, unknown> = {};
    if (addressId && /^\d+$/.test(addressId)) body.addressId = Number(addressId);
    if (contact.name) body.contactName = contact.name;
    if (contact.phone) body.contactPhone = contact.phone;
    const r = await api<{ request: { id: number; requestNumber: string; status: string } }>('/orders/request', { method: 'POST', body });
    await run(syncCart);
    refreshOrders().catch(() => undefined);
    return r.request;
  };

  const cancelOrder = async (id: string, reason?: string) => {
    if (id.startsWith('req-')) {
      await api(`/orders/request/${id.slice(4)}/cancel`, { method: 'POST' });
      await loadOrder(id);
      refreshOrders().catch(() => undefined);
      return;
    }
    await api(`/orders/${id}/cancel`, { method: 'POST', body: { reason } });
    await loadOrder(id);
    refreshOrders().catch(() => undefined);
  };

  const saveProfile = async (u: { name?: string; email?: string; gender?: string; alternatePhone?: string }) => {
    await api('/profile', { method: 'PUT', body: { fullName: u.name, email: u.email || undefined, gender: u.gender, alternatePhone: u.alternatePhone } });
    setUser(x => ({ ...x, ...u, name: u.name ?? x.name }));
  };

  const isPartner = user.type === 'partner';
  // A non-customer role is known from the session (approved partner) OR the onboarding choice / application
  // (pending partner / AoA-RWA / contractor), so prices stay hidden even before HARDVO approves the account.
  const requestMode =
    loggedIn && (isPartner || typeof onboarding.role === 'number' || !!onboarding.application);
  // Saved address first. Otherwise show the pinned map location (id '' = not a saved address, so checkout still asks for one).
  const pinnedAddress: Address | null = pinned
    ? {
        ...NO_ADDRESS,
        label: (pinned.area ?? pinned.city ?? 'Current location').split(',')[0].trim(),
        // Rest of the area after the label (e.g. "Sector 18" · "Noida"), so the header doesn't repeat itself.
        line2: (pinned.area ?? pinned.formattedAddress ?? '').split(',').slice(1).join(',').trim() || (pinned.city ?? ''),
        pincode: pinned.pincode ?? '',
        latitude: pinned.latitude,
        longitude: pinned.longitude,
      }
    : null;
  const saved = addresses.find(a => a.id === addressId) ?? addresses[0];
  const address = (usePinned && pinnedAddress) || saved || pinnedAddress || NO_ADDRESS;

  const value: Store = {
    ready,
    phone,
    setPhone,
    user,
    loggedIn,
    loginWithPhone,
    logout,
    updateUser: u => setUser(x => ({ ...x, ...u })),
    saveProfile,
    isPartner,
    requestMode,
    showPrices: loggedIn && !requestMode,
    priceOf: p => p.price,
    onboarding,
    chooseRole,
    saveDraft,
    submitApplication,
    sessionExpired,
    setSessionExpired,
    catalogVersion: version,
    lines,
    qty: id => lines.find(l => l.id === id)?.qty ?? 0,
    add,
    remove,
    setQty,
    removeLine,
    clear,
    refreshCart: () => run(syncCart) as Promise<void>,
    billFor,
    bill,
    itemTotal: bill.itemTotal,
    discount: bill.coupon,
    toPay: bill.toPay,
    quote,
    offers,
    couponApplied: !!couponCode,
    setCouponApplied,
    couponCode,
    applyCoupon,
    couponOffer: couponCode ? offers.find(x => x.code.toLowerCase() === couponCode.toLowerCase()) ?? null : null,
    couponError,
    wishlist,
    toggleWish: id => setWishlist(w => (w.includes(id) ? w.filter(x => x !== id) : [...w, id])),
    payMethod,
    setPayMethod,
    paymentMethods,
    addresses,
    addAddress: async a => {
      const created = await api<any>('/addresses', { method: 'POST', body: addressBody(a) });
      await refreshAddresses();
      setAddressId(String(created.id));
      setUsePinned(false);
    },
    refreshAddresses,
    addressId,
    setAddressId: (id: string) => {
      setAddressId(id);
      setUsePinned(false);
    },
    address,
    pinned,
    setPinned: (g: GeoAddress | null) => {
      setPinnedState(g);
      setUsePinned(!!g);
    },
    contact,
    setContact,
    orders,
    ordersLoading,
    refreshOrders,
    loadOrder,
    cancelOrder,
    lastOrder,
    placeOrder,
    placeRequest,
    recent,
    pushRecent: q => setRecent(r => [q, ...r.filter(x => x !== q)].slice(0, 6)),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx)!;
export { getSession };
