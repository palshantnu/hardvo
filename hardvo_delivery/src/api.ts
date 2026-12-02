/** HTTP client + typed calls for the HARDVO Delivery API (/api/v1/delivery). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from './config';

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

export const onSessionExpired = (fn: () => void) => {
  onExpired = fn;
};

export async function loadSession(): Promise<Session | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    session = raw ? (JSON.parse(raw) as Session) : null;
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
  const json = await call<{ accessToken: string; refreshToken: string; rider: Rider }>('/auth/login', {
    method: 'POST',
    body: idToken ? { idToken } : { phone },
  });
  const s: Session = { accessToken: json.accessToken, refreshToken: json.refreshToken, rider: json.rider };
  await saveSession(s);
  return s;
}

export const listOrders = (scope: Scope) => call<{ items: OrderCard[] }>('/orders', { query: { scope } }).then(r => r.items);
export const getOrder = (id: number) => call<OrderDetail>(`/orders/${id}`);
export const acceptOrder = (id: number) => call(`/orders/${id}/accept`, { method: 'POST', body: {} });
export const markPickedUp = (id: number, geo?: Geo) => call(`/orders/${id}/picked-up`, { method: 'POST', body: geo ?? {} });
export const markOutForDelivery = (id: number) => call(`/orders/${id}/out-for-delivery`, { method: 'POST', body: {} });
export const completeOrder = (id: number) => call(`/orders/${id}/complete`, { method: 'POST', body: {} });

export type Geo = { latitude?: number; longitude?: number };

/** OTP + photo proof (multipart). */
export function confirmDelivery(id: number, otp: string, photo: Photo, geo?: Geo) {
  const form = new FormData();
  form.append('otp', otp);
  form.append('photo', photo as any);
  if (geo?.latitude != null && geo?.longitude != null) {
    form.append('latitude', String(geo.latitude));
    form.append('longitude', String(geo.longitude));
  }
  return call(`/orders/${id}/confirm`, { method: 'POST', form });
}
