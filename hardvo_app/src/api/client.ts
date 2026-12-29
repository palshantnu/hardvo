/** HTTP client for the HARDVO backend: JSON, bearer token, one automatic refresh on 401, persisted session. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from './config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) {
    super(message);
  }
}

export type SessionUser = {
  userType: 'customer' | 'partner';
  partnerType: string | null;
  name: string | null;
  mobile: string;
  isNewUser?: boolean;
};
export type Session = { accessToken: string; refreshToken: string; user: SessionUser };

const KEY = 'hardvo.session.v1';
let session: Session | null = null;
let onExpired: (() => void) | null = null;

export const getSession = () => session;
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

type Opts = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; auth?: boolean; query?: Record<string, unknown> };

const qs = (q?: Record<string, unknown>) => {
  if (!q) return '';
  const parts = Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

async function raw(path: string, o: Opts, token?: string) {
  let res: Response;
  const multipart = typeof FormData !== 'undefined' && o.body instanceof FormData;
  try {
    res = await fetch(`${API_BASE}${path}${qs(o.query)}`, {
      method: o.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(o.body !== undefined && !multipart ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: o.body !== undefined ? (multipart ? (o.body as FormData) : JSON.stringify(o.body)) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach HARDVO. Check your internet connection.');
  }
  const json: any = res.status === 204 ? null : await res.json().catch(() => null);
  return { res, json };
}

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  if (!session?.refreshToken) return false;
  refreshing ??= (async () => {
    try {
      const { res, json } = await raw('/auth/refresh', { method: 'POST', body: { refreshToken: session!.refreshToken } });
      if (!res.ok) return false;
      await saveSession({ accessToken: json.accessToken, refreshToken: json.refreshToken, user: json.user });
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

/** Re-reads the user type from the server (e.g. after a partner registration) and rotates the tokens. */
export const refreshSession = async () => ((await refresh()) ? session : null);

/** Calls the API. Sends the token when logged in; on 401 refreshes once, then reports session expiry. */
export async function api<T = any>(path: string, o: Opts = {}): Promise<T> {
  let { res, json } = await raw(path, o, session?.accessToken);
  if (res.status === 401 && session && o.auth !== false) {
    if (await refresh()) ({ res, json } = await raw(path, o, session?.accessToken));
    if (res.status === 401) {
      await saveSession(null);
      onExpired?.();
    }
  }
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? `Request failed (${res.status})`, e?.details);
  }
  // A GET must return data. An empty / unreadable body (cut-off response, proxy page) is a failed request,
  // not "null data" — otherwise screens crash reading fields of null and the null gets cached on the phone.
  if (json == null && (o.method ?? 'GET') === 'GET' && res.status !== 204) {
    throw new ApiError(res.status, 'BAD_RESPONSE', 'Could not load data. Please try again.');
  }
  return json as T;
}

/** Stable per-install id (UUID) — used as RecentlyViewedProducts.CookieId, like the website's cookie. */
const DEVICE_KEY = 'hardvo.device.v1';
let deviceId: string | null = null;
export async function getDeviceId(): Promise<string> {
  if (deviceId) return deviceId;
  deviceId = await AsyncStorage.getItem(DEVICE_KEY);
  if (!deviceId) {
    deviceId = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
    await AsyncStorage.setItem(DEVICE_KEY, deviceId);
  }
  return deviceId;
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
