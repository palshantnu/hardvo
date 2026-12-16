/**
 * Location helpers: GPS on the phone + Google Maps via the backend (/geo — the API key stays on the server).
 */
import { PermissionsAndroid, Platform } from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import { api } from './client';
import { API_BASE } from './config';

export type PlaceHit = { placeId: string; title: string; subtitle: string; description: string };
export type GeoAddress = {
  placeId: string | null;
  name: string | null;
  formattedAddress: string | null;
  house: string | null;
  area: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  latitude: number;
  longitude: number;
};

/** Noida Sector 18 — map centre before we know where the user is. */
export const DEFAULT_CENTER = { latitude: 28.5706, longitude: 77.3218 };

/** One token per search session (autocomplete → details) so Google bills it as a single session. */
export const newSearchSession = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

export const searchPlaces = (q: string, session: string) =>
  api<{ items: PlaceHit[] }>('/geo/autocomplete', { query: { q, session }, auth: false }).then(r => r.items);

export const placeDetails = (placeId: string, session: string) =>
  api<GeoAddress>(`/geo/place/${encodeURIComponent(placeId)}`, { query: { session }, auth: false });

export const reverseGeocode = (latitude: number, longitude: number) =>
  api<GeoAddress>('/geo/reverse', { query: { lat: latitude, lng: longitude }, auth: false });

/** Dark-themed map image centred on the point (the app draws the pin on top). */
export const mapImageUrl = (latitude: number, longitude: number, w = 400, h = 240, zoom = 16) =>
  `${API_BASE}/geo/map?lat=${latitude.toFixed(6)}&lng=${longitude.toFixed(6)}&w=${w}&h=${h}&zoom=${zoom}`;

export class LocationError extends Error {}

// 'playServices' = Google fused location (GPS + Wi-Fi + cell): fast and works indoors. Falls back to the
// plain Android provider automatically when Play Services is missing.
Geolocation.setRNConfiguration({ skipPermissionRequests: false, authorizationLevel: 'whenInUse', locationProvider: 'playServices' });

/**
 * Android 12+ ignores a request for FINE location on its own (no dialog, instant "denied"), so ask for
 * FINE + COARSE together. The user may pick "Approximate" — that is enough for a delivery address.
 * Returns true when precise (FINE) location was granted.
 */
async function ensurePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true; // iOS asks on first use (NSLocationWhenInUseUsageDescription)
  const { ACCESS_FINE_LOCATION: FINE, ACCESS_COARSE_LOCATION: COARSE } = PermissionsAndroid.PERMISSIONS;
  const G = PermissionsAndroid.RESULTS.GRANTED;
  const [hasFine, hasCoarse] = await Promise.all([PermissionsAndroid.check(FINE), PermissionsAndroid.check(COARSE)]);
  if (hasFine) return true;
  const r = await PermissionsAndroid.requestMultiple([FINE, COARSE]);
  if (r[FINE] === G) return true;
  if (r[COARSE] === G || hasCoarse) return false;
  if (r[FINE] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN || r[COARSE] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
    throw new LocationError('Location is blocked for HARDVO. Allow it in Settings → Apps → HARDVO → Permissions, or type your address.');
  }
  throw new LocationError('Location permission denied. You can type your address instead.');
}

/** Current GPS position (high accuracy first, then a quicker network fix). */
export async function currentPosition(): Promise<{ latitude: number; longitude: number }> {
  const precise = await ensurePermission();
  const get = (highAccuracy: boolean) =>
    new Promise<{ latitude: number; longitude: number }>((resolve, reject) => {
      const ms = highAccuracy ? 12000 : 10000;
      // The Play Services provider has no timeout of its own — never leave the button spinning forever.
      const t = setTimeout(() => reject({ code: 3, message: 'timeout' }), ms + 1000);
      Geolocation.getCurrentPosition(
        p => {
          clearTimeout(t);
          resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude });
        },
        e => {
          clearTimeout(t);
          reject(e);
        },
        { enableHighAccuracy: highAccuracy, timeout: ms, maximumAge: 60000 },
      );
    });
  try {
    return await get(precise);
  } catch (e: any) {
    if (e?.code === 1) throw new LocationError('Location permission denied. Turn it on in Settings, or type your address.');
    try {
      return await get(false);
    } catch {
      throw new LocationError('Could not find your location. Check that Location/GPS is on, or type your address.');
    }
  }
}

/** GPS → address, ready for the address form. */
export async function locateMe(): Promise<GeoAddress> {
  const p = await currentPosition();
  return reverseGeocode(p.latitude, p.longitude);
}

/** Straight-line distance in metres. */
export function distanceM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
