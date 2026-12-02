/**
 * Maps / location (customer module 5 + address entry, module 37). Proxies Google Maps Platform so the API key
 * stays on the server:
 *   GET /geo/autocomplete?q=&session=   address search (Places Autocomplete, biased to Noida, India only)
 *   GET /geo/place/:placeId?session=    lat/lng + parsed address for a search result (Place Details)
 *   GET /geo/reverse?lat=&lng=          parsed address for a GPS position (Geocoding)
 *   GET /geo/map?lat=&lng=&w=&h=        dark-themed map image with a pin (Static Maps, PNG)
 * Nothing here reads or writes the database.
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env, mapsEnabled } from '../config/env';
import { HttpError } from '../lib/errors';
import { parse } from '../lib/validate';

export const geoRouter = Router();

// Each call costs money — keep a per-IP cap well below normal API limits.
geoRouter.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }));
geoRouter.use((_req, _res, next) => {
  if (!mapsEnabled) throw new HttpError(503, 'MAPS_DISABLED', 'Location search is not available right now.');
  next();
});

const BASE = 'https://maps.googleapis.com/maps/api';

async function google<T = any>(path: string, params: Record<string, string | undefined>): Promise<T> {
  const qs = new URLSearchParams({ ...(Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined)) as Record<string, string>), key: env.GOOGLE_MAPS_API_KEY! });
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}?${qs}`, { signal: AbortSignal.timeout(8000) });
  } catch {
    throw new HttpError(502, 'MAPS_UNREACHABLE', 'Location service is not responding. Try again.');
  }
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json || !['OK', 'ZERO_RESULTS'].includes(json.status)) {
    // Never echo Google's error text (it can mention the key / project); log the status only.
    console.error(`[geo] ${path} → ${json?.status ?? res.status}`);
    throw new HttpError(502, 'MAPS_ERROR', 'Location service failed. Try again.');
  }
  return json as T;
}

type Component = { long_name: string; short_name: string; types: string[] };

/** Google address components → the fields of the app's address form. */
function parsed(r: { formatted_address?: string; address_components?: Component[]; geometry?: { location: { lat: number; lng: number } }; name?: string; place_id?: string }) {
  const c = r.address_components ?? [];
  const get = (...types: string[]) => c.find(x => types.some(t => x.types.includes(t)))?.long_name ?? null;
  const all = (...types: string[]) => c.filter(x => types.some(t => x.types.includes(t))).map(x => x.long_name);

  const house = [get('subpremise'), get('premise'), get('street_number')].filter(Boolean).join(', ') || null;
  const street = get('route');
  const sublocalities = all('sublocality_level_3', 'sublocality_level_2', 'sublocality_level_1', 'neighborhood');
  const city = get('locality') ?? get('administrative_area_level_3') ?? get('administrative_area_level_2');
  const area = [...new Set([street, ...sublocalities, city].filter(Boolean))].join(', ') || null;

  return {
    placeId: r.place_id ?? null,
    name: r.name ?? null,
    formattedAddress: r.formatted_address ?? null,
    house,
    area,
    city,
    state: get('administrative_area_level_1'),
    pincode: get('postal_code'),
    latitude: r.geometry?.location.lat ?? null,
    longitude: r.geometry?.location.lng ?? null,
  };
}

const session = z.string().regex(/^[0-9a-f-]{8,64}$/i).optional();

geoRouter.get('/autocomplete', async (req, res) => {
  const q = parse(z.object({ q: z.string().trim().min(2).max(120), session }), req.query);
  const json = await google('/place/autocomplete/json', {
    input: q.q,
    components: 'country:in',
    location: env.MAPS_BIAS_CENTER,
    radius: String(env.MAPS_BIAS_RADIUS),
    sessiontoken: q.session,
    language: 'en',
  });
  res.json({
    items: (json.predictions ?? []).slice(0, 8).map((p: any) => ({
      placeId: p.place_id,
      title: p.structured_formatting?.main_text ?? p.description,
      subtitle: p.structured_formatting?.secondary_text ?? '',
      description: p.description,
    })),
  });
});

geoRouter.get('/place/:placeId', async (req, res) => {
  const { placeId } = parse(z.object({ placeId: z.string().regex(/^[\w-]{10,300}$/) }), req.params);
  const q = parse(z.object({ session }), req.query);
  const json = await google('/place/details/json', {
    place_id: placeId,
    fields: 'place_id,name,formatted_address,address_component,geometry',
    sessiontoken: q.session,
    language: 'en',
  });
  if (!json.result) throw new HttpError(404, 'NOT_FOUND', 'Place not found');
  res.json(parsed(json.result));
});

const latLng = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) });

geoRouter.get('/reverse', async (req, res) => {
  const { lat, lng } = parse(latLng, req.query);
  const json = await google('/geocode/json', { latlng: `${lat},${lng}`, language: 'en', result_type: 'street_address|premise|sublocality|route|neighborhood' });
  const best = json.results?.[0];
  // Keep the exact GPS point (not the geocoder's snapped one) — that is what the rider navigates to.
  res.json(best ? { ...parsed(best), latitude: lat, longitude: lng } : { latitude: lat, longitude: lng, formattedAddress: null, house: null, area: null, city: null, state: null, pincode: null, placeId: null, name: null });
});

/** Dark map that matches the app theme. */
const DARK_STYLE = [
  'element:geometry|color:0x1a1a1a',
  'element:labels.text.fill|color:0x8a8a84',
  'element:labels.text.stroke|color:0x141414',
  'feature:road|element:geometry|color:0x2e2e2e',
  'feature:road.arterial|element:geometry|color:0x333333',
  'feature:road.highway|element:geometry|color:0x3d3a2c',
  'feature:poi|element:geometry|color:0x202020',
  'feature:poi.park|element:geometry|color:0x18221a',
  'feature:water|element:geometry|color:0x0f1a22',
  'feature:transit|visibility:off',
  'feature:poi|element:labels.icon|visibility:off',
  'feature:poi.business|visibility:off',
];

geoRouter.get('/map', async (req, res) => {
  const q = parse(latLng.extend({ w: z.coerce.number().int().min(100).max(640).default(400), h: z.coerce.number().int().min(100).max(640).default(240), zoom: z.coerce.number().int().min(10).max(19).default(16) }), req.query);
  const qs = new URLSearchParams({ center: `${q.lat},${q.lng}`, zoom: String(q.zoom), size: `${q.w}x${q.h}`, scale: '2', language: 'en', key: env.GOOGLE_MAPS_API_KEY! });
  DARK_STYLE.forEach(s => qs.append('style', s));
  let r: Response;
  try {
    r = await fetch(`${BASE}/staticmap?${qs}`, { signal: AbortSignal.timeout(8000) });
  } catch {
    throw new HttpError(502, 'MAPS_UNREACHABLE', 'Map is not available right now.');
  }
  if (!r.ok || !(r.headers.get('content-type') ?? '').startsWith('image/')) {
    console.error(`[geo] staticmap → ${r.status}`);
    throw new HttpError(502, 'MAPS_ERROR', 'Map is not available right now.');
  }
  res.set('Content-Type', r.headers.get('content-type')!);
  res.set('Cache-Control', 'public, max-age=86400');
  res.send(Buffer.from(await r.arrayBuffer()));
});
