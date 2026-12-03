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

Geolocation.setRNConfiguration({ skipPermissionRequests: false, authorizationLevel: 'whenInUse', locationProvider: 'auto' });

async function ensurePermission() {
  if (Platform.OS !== 'android') return; // iOS asks on first use (NSLocationWhenInUseUsageDescription)
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION, {
    title: 'Allow location',
    message: 'HARDVO uses your location to fill in your delivery address.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  if (r !== PermissionsAndroid.RESULTS.GRANTED) throw new LocationError('Location permission denied. You can type your address instead.');
}

/** Current GPS position (high accuracy first, then a quicker network fix). */
export async function currentPosition(): Promise<{ latitude: number; longitude: number }> {
  await ensurePermission();
  const get = (highAccuracy: boolean) =>
    new Promise<{ latitude: number; longitude: number }>((resolve, reject) =>
      Geolocation.getCurrentPosition(
        p => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
        e => reject(e),
        { enableHighAccuracy: highAccuracy, timeout: highAccuracy ? 12000 : 8000, maximumAge: 60000 },
      ),
    );
  try {
    return await get(true);
  } catch (e: any) {
    if (e?.code === 1) throw new LocationError('Location permission denied. Turn it on in Settings, or type your address.');
    try {
      return await get(false);
    } catch {
      throw new LocationError('Could not find your location. Check that GPS is on, or type your address.');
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
