/**
 * Image paths in hardvostore are relative to the HARDVO website (verified: https://hardvo.com serves
 * "ProductImages/…" and "CategoryImage/…"). Stored forms seen: "ProductImages/x.png", "../CategoryImage/x.jpg", "~/uploads/x.png".
 * Every JSON response is passed through `absolutizeMedia` so the app always receives full URLs.
 */
import { env } from '../config/env';

const IMAGE_RE = /\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?$/i;
const OWN_UPLOADS = '/uploads/delivery/';

export function mediaUrl(path: string): string {
  if (/^(https?:|data:)/i.test(path)) return path;
  if (path.startsWith(OWN_UPLOADS)) return env.PUBLIC_BASE_URL.replace(/\/$/, '') + path;
  const clean = path.trim().replace(/\\/g, '/').replace(/^~\//, '').replace(/^(\.\.\/)+/, '').replace(/^\.?\//, '');
  return `${env.MEDIA_BASE_URL.replace(/\/$/, '')}/${clean.split('/').map(encodeURIComponent).join('/')}`;
}

const looksLikeImagePath = (v: string) => IMAGE_RE.test(v.trim()) && !/\s{2,}/.test(v) && v.length < 600;

export function absolutizeMedia<T>(value: T): T {
  if (typeof value === 'string') return (looksLikeImagePath(value) ? mediaUrl(value) : value) as T;
  if (Array.isArray(value)) return value.map(absolutizeMedia) as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = absolutizeMedia(v);
    return out as T;
  }
  return value;
}
