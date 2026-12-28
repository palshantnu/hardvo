/** HTTP client + typed calls for the HARDVO Delivery API (/api/v1/delivery). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE, DEMO_MODE } from './config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export type Rider = { name: string | null; mobile: string };
export type Session = { accessToken: string; refreshToken: string; rider: Rider };

const KEY = 'hardvo.delivery.session.v1';
let session: Session | null = null;
let onExpired: (() => void) | null = null;

type DemoOrder = { card: OrderCard; detail: OrderDetail };
const demoOrders: Record<number, DemoOrder> = {
  4101: {
    card: {
      id: 4101, orderNumber: 'HV-DEMO-1001', date: '2026-12-03T10:30:00+05:30', status: 'Ready for Pickup',
      paymentMethod: 'COD', paymentStatus: 'Pending', totalAmount: 1849, amountToCollect: 1849, units: 2,
      address: 'Flat 302, Maple Residency, Indiranagar, Bengaluru', landmark: 'Near Metro Station',
      latitude: 12.9784, longitude: 77.6408, customerName: 'Aarav Demo', customerPhone: '9000000001',
    },
    detail: {
      id: 4101, orderNumber: 'HV-DEMO-1001', status: 'Ready for Pickup', deliveryStatus: 'Waiting for rider', assignedToMe: false,
      payment: { method: 'COD', status: 'Pending', amountToCollect: 1849 },
      items: [
        { name: 'Everyday Cotton Shirt', sku: 'DEMO-SHIRT-01', image: null, variantLabel: 'Navy · M', qty: 1 },
        { name: 'Classic Canvas Sneakers', sku: 'DEMO-SHOE-02', image: null, variantLabel: 'White · 9', qty: 1 },
      ],
      address: { houseNo: 'Flat 302', floorNo: '3', landmark: 'Near Metro Station', fullAddress: 'Maple Residency, 12th Main Road, Indiranagar, Bengaluru', latitude: 12.9784, longitude: 77.6408, customerName: 'Aarav Demo', customerPhone: '9000000001' },
      pickup: [{ id: 1, name: 'HARDVO Demo Warehouse', code: 'DEMO-BLR-01', address: '42 Demo Industrial Estate', city: 'Bengaluru', state: 'Karnataka', contactPerson: 'Store Team', phone: '9000000099' }],
      steps: { accepted: false, pickedUp: false, outForDelivery: false, confirmed: false, delivered: false },
    },
  },
  4102: {
    card: {
      id: 4102, orderNumber: 'HV-DEMO-1002', date: '2026-12-03T09:15:00+05:30', status: 'Accepted',
      paymentMethod: 'Prepaid', paymentStatus: 'Paid', totalAmount: 1299, amountToCollect: 0, units: 1,
      address: '21, Palm Grove Apartments, HSR Layout, Bengaluru', landmark: 'Opposite Central Park',
      latitude: 12.9116, longitude: 77.6389, customerName: 'Diya Demo', customerPhone: '9000000002',
    },
    detail: {
      id: 4102, orderNumber: 'HV-DEMO-1002', status: 'Accepted', deliveryStatus: 'Accepted by rider', assignedToMe: true,
      payment: { method: 'Prepaid', status: 'Paid', amountToCollect: 0 },
      items: [{ name: 'Minimal Everyday Backpack', sku: 'DEMO-BAG-03', image: null, variantLabel: 'Olive', qty: 1 }],
      address: { houseNo: '21', floorNo: '2', landmark: 'Opposite Central Park', fullAddress: 'Palm Grove Apartments, Sector 2, HSR Layout, Bengaluru', latitude: 12.9116, longitude: 77.6389, customerName: 'Diya Demo', customerPhone: '9000000002' },
      pickup: [{ id: 1, name: 'HARDVO Demo Warehouse', code: 'DEMO-BLR-01', address: '42 Demo Industrial Estate', city: 'Bengaluru', state: 'Karnataka', contactPerson: 'Store Team', phone: '9000000099' }],
      steps: { accepted: true, pickedUp: false, outForDelivery: false, confirmed: false, delivered: false },
    },
  },
  4103: {
    card: {
      id: 4103, orderNumber: 'HV-DEMO-0998', date: '2026-12-02T16:20:00+05:30', status: 'Delivered',
      paymentMethod: 'Prepaid', paymentStatus: 'Paid', totalAmount: 799, amountToCollect: 0, units: 1,
      address: '8, Lake View Road, Koramangala, Bengaluru', landmark: 'Beside Demo Cafe',
      latitude: 12.9352, longitude: 77.6245, customerName: 'Kabir Demo', customerPhone: '9000000003',
    },
    detail: {
      id: 4103, orderNumber: 'HV-DEMO-0998', status: 'Delivered', deliveryStatus: 'Delivered', assignedToMe: true,
      payment: { method: 'Prepaid', status: 'Paid', amountToCollect: 0 },
      items: [{ name: 'Soft Knit Everyday Tee', sku: 'DEMO-TEE-04', image: null, variantLabel: 'Black · L', qty: 1 }],
      address: { houseNo: '8', floorNo: null, landmark: 'Beside Demo Cafe', fullAddress: 'Lake View Road, Koramangala, Bengaluru', latitude: 12.9352, longitude: 77.6245, customerName: 'Kabir Demo', customerPhone: '9000000003' },
      pickup: [{ id: 1, name: 'HARDVO Demo Warehouse', code: 'DEMO-BLR-01', address: '42 Demo Industrial Estate', city: 'Bengaluru', state: 'Karnataka', contactPerson: 'Store Team', phone: '9000000099' }],
      steps: { accepted: true, pickedUp: true, outForDelivery: true, confirmed: true, delivered: true },
    },
  },
};

const demoError = (message: string, status = 400) => new ApiError(status, 'DEMO', message);
const copyDetail = (detail: OrderDetail): OrderDetail => ({
  ...detail,
  payment: { ...detail.payment },
  items: detail.items.map(item => ({ ...item })),
  address: detail.address ? { ...detail.address } : null,
  pickup: detail.pickup.map(warehouse => ({ ...warehouse })),
  steps: { ...detail.steps },
});
const demoOrder = (id: number) => {
  const order = demoOrders[id];
  if (!order) throw new ApiError(404, 'NOT_FOUND', 'Demo order not found.');
  return order;
};

export const onSessionExpired = (fn: () => void) => {
  onExpired = fn;
};

/** The current rider's bearer token (for the calling socket), or null when logged out. */
export const getAccessToken = () => session?.accessToken ?? null;

export async function loadSession(): Promise<Session | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    session = raw ? (JSON.parse(raw) as Session) : null;
    if (DEMO_MODE && session && !session.accessToken.startsWith('demo-')) {
      session = null;
      await AsyncStorage.removeItem(KEY);
    }
  } catch {
    session = null;
  }
  return session;
}

export async function saveSession(s: Session | null) {
  session = s;
  if (s) await AsyncStorage.setItem(KEY, JSON.stringify(s));
  else await AsyncStorage.removeItem(KEY);
}

type Opts = { method?: 'GET' | 'POST'; body?: unknown; form?: FormData; query?: Record<string, string> };

async function raw(path: string, o: Opts, token?: string) {
  if (DEMO_MODE) throw demoError('Demo mode is offline. No delivery API requests are sent.', 503);
  const q = o.query ? '?' + new URLSearchParams(o.query).toString() : '';
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/delivery${path}${q}`, {
      method: o.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: o.form ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach HARDVO. Check your internet connection.');
  }
  const json: any = res.status === 204 ? null : await res.json().catch(() => null);
  return { res, json };
}

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  if (!session?.refreshToken) return Promise.resolve(false);
  refreshing ??= (async () => {
    try {
      const { res, json } = await raw('/auth/refresh', { method: 'POST', body: { refreshToken: session!.refreshToken } });
      if (!res.ok) return false;
      await saveSession({ accessToken: json.accessToken, refreshToken: json.refreshToken, rider: json.rider });
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

async function call<T = any>(path: string, o: Opts = {}): Promise<T> {
  let { res, json } = await raw(path, o, session?.accessToken);
  if (res.status === 401 && session) {
    if (await refresh()) ({ res, json } = await raw(path, o, session?.accessToken));
    if (res.status === 401) {
      await saveSession(null);
      onExpired?.();
    }
  }
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? `Request failed (${res.status})`);
  }
  return json as T;
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

// ---------------------------------------------------------------------------
// Types (shapes returned by backend/src/modules/delivery.ts)
// ---------------------------------------------------------------------------
export type Scope = 'available' | 'assigned' | 'completed';

export type OrderCard = {
  id: number;
  orderNumber: string;
  date: string;
  status: string;
  paymentMethod: string | null;
  paymentStatus: string | null;
  totalAmount: number;
  amountToCollect: number;
  units: number | null;
  address: string | null;
  landmark: string | null;
  latitude: number | null;
  longitude: number | null;
  customerName: string | null;
  customerPhone: string | null;
};

export type Warehouse = {
  id: number;
  name: string | null;
  code: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  contactPerson: string | null;
  phone: string | null;
};

export type OrderDetail = {
  id: number;
  orderNumber: string;
  status: string;
  deliveryStatus: string;
  assignedToMe: boolean;
  payment: { method: string | null; status: string | null; amountToCollect: number };
  items: { name: string | null; sku: string | null; image: string | null; variantLabel: string | null; qty: number }[];
  address: {
    houseNo: string | null;
    floorNo: string | null;
    landmark: string | null;
    fullAddress: string | null;
    latitude: number | null;
    longitude: number | null;
    customerName: string | null;
    customerPhone: string | null;
  } | null;
  pickup: Warehouse[];
  steps: { accepted: boolean; pickedUp: boolean; outForDelivery: boolean; confirmed: boolean; delivered: boolean };
};

export type Photo = { uri: string; type: string; name: string };

// ---------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------
export async function login(phone: string, idToken?: string) {
  if (DEMO_MODE) {
    const s: Session = {
      accessToken: `demo-${phone}`,
      refreshToken: 'demo-refresh',
      rider: { name: 'Demo Rider', mobile: phone },
    };
    await saveSession(s);
    return s;
  }
  const json = await call<{ accessToken: string; refreshToken: string; rider: Rider }>('/auth/login', {
    method: 'POST',
    body: idToken ? { idToken } : { phone },
  });
  const s: Session = { accessToken: json.accessToken, refreshToken: json.refreshToken, rider: json.rider };
  await saveSession(s);
  return s;
}

export const listOrders = (scope: Scope) => {
  if (DEMO_MODE) return Promise.resolve(Object.values(demoOrders).filter(({ detail }) => {
    if (scope === 'available') return !detail.assignedToMe && !detail.steps.delivered;
    if (scope === 'assigned') return detail.assignedToMe && !detail.steps.delivered;
    return detail.steps.delivered;
  }).map(({ card }) => ({ ...card })));
  return call<{ items: OrderCard[] }>('/orders', { query: { scope } }).then(r => r.items);
};
export const getOrder = (id: number) => Promise.resolve(DEMO_MODE ? copyDetail(demoOrder(id).detail) : call<OrderDetail>(`/orders/${id}`));
export const acceptOrder = (id: number) => {
  if (DEMO_MODE) {
    const order = demoOrder(id);
    if (order.detail.assignedToMe) return Promise.reject(demoError('This order is already assigned.'));
    order.detail.assignedToMe = true;
    order.detail.steps.accepted = true;
    order.detail.status = order.card.status = 'Accepted';
    order.detail.deliveryStatus = 'Accepted by rider';
    return Promise.resolve({ ok: true });
  }
  return call(`/orders/${id}/accept`, { method: 'POST', body: {} });
};
/** Pickup now needs a photo of the picked-up parcel (multipart). */
export const markPickedUp = (id: number, photo: Photo, geo?: Geo) => {
  if (DEMO_MODE) {
    const order = demoOrder(id);
    if (!order.detail.assignedToMe || order.detail.steps.pickedUp) return Promise.reject(demoError('Accept this order before marking it picked up.'));
    if (!photo?.uri) return Promise.reject(demoError('Add a pickup photo to continue.'));
    order.detail.steps.pickedUp = true;
    order.detail.status = order.card.status = 'Picked Up';
    order.detail.deliveryStatus = 'Picked up from warehouse';
    return Promise.resolve({ ok: true });
  }
  const form = new FormData();
  form.append('photo', photo as any);
  if (geo?.latitude != null && geo?.longitude != null) {
    form.append('latitude', String(geo.latitude));
    form.append('longitude', String(geo.longitude));
  }
  return call(`/orders/${id}/picked-up`, { method: 'POST', form });
};
export const markOutForDelivery = (id: number) => {
  if (DEMO_MODE) {
    const order = demoOrder(id);
    if (!order.detail.steps.pickedUp || order.detail.steps.outForDelivery) return Promise.reject(demoError('Mark the order picked up first.'));
    order.detail.steps.outForDelivery = true;
    order.detail.status = order.card.status = 'Out For Delivery';
    order.detail.deliveryStatus = 'Out for delivery';
    return Promise.resolve({ ok: true });
  }
  return call(`/orders/${id}/out-for-delivery`, { method: 'POST', body: {} });
};
export const completeOrder = (id: number) => {
  if (DEMO_MODE) {
    const order = demoOrder(id);
    if (!order.detail.steps.confirmed) return Promise.reject(demoError('Confirm the delivery photo before completing delivery.'));
    order.detail.steps.delivered = true;
    order.detail.status = order.card.status = 'Delivered';
    order.detail.deliveryStatus = 'Delivered';
    order.detail.payment.status = order.card.paymentStatus = order.detail.payment.amountToCollect > 0 ? 'Collected' : 'Paid';
    order.detail.payment.amountToCollect = order.card.amountToCollect = 0;
    return Promise.resolve({ ok: true });
  }
  return call(`/orders/${id}/complete`, { method: 'POST', body: {} });
};

export type Geo = { latitude?: number; longitude?: number };

/** Photo proof only (multipart) — delivery no longer uses an OTP. */
export function confirmDelivery(id: number, photo: Photo, geo?: Geo) {
  if (DEMO_MODE) {
    const order = demoOrder(id);
    if (!order.detail.steps.outForDelivery) return Promise.reject(demoError('Start delivery before confirming it.'));
    if (!photo?.uri) return Promise.reject(demoError('Add a delivery photo to continue.'));
    order.detail.steps.confirmed = true;
    order.detail.status = order.card.status = 'Delivery Confirmed';
    order.detail.deliveryStatus = 'Photo confirmed';
    return Promise.resolve({ ok: true });
  }
  const form = new FormData();
  form.append('photo', photo as any);
  if (geo?.latitude != null && geo?.longitude != null) {
    form.append('latitude', String(geo.latitude));
    form.append('longitude', String(geo.longitude));
  }
  return call(`/orders/${id}/confirm`, { method: 'POST', form });
}
