import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load .env from the app root (src/config or dist/config → ../..), not from the
// process cwd: iisnode on Windows Plesk starts node from a different folder.
const APP_ROOT = path.resolve(__dirname, '..', '..');
dotenv.config({ path: path.join(APP_ROOT, '.env'), quiet: true });

const bool = z
  .string()
  .optional()
  .transform(v => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  /** A port number, or a named pipe (iisnode on Windows/Plesk passes \\.\pipe\...). */
  PORT: z.string().default('4000'),
  /** 127.0.0.1 = this machine only (simulators). Use 0.0.0.0 to allow phones on the LAN. */
  HOST: z.string().default('127.0.0.1'),
  CORS_ORIGINS: z.string().default('*'),
  PUBLIC_BASE_URL: z.string().default('http://localhost:4000'),
  /** Website that serves product / category images stored as relative paths in the DB. */
  MEDIA_BASE_URL: z.string().default('https://hardvo.com'),

  DB_SERVER: z.string().min(1),
  DB_PORT: z.coerce.number().default(1433),
  DB_NAME: z.string().default('hardvostore'),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_ENCRYPT: bool,
  DB_TRUST_SERVER_CERT: bool,

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('7d'),
  JWT_REFRESH_TTL: z.string().default('60d'),

  /** Firebase project that sends the login OTP (phone auth). Enough on its own to verify ID tokens. */
  FIREBASE_PROJECT_ID: z.string().optional(),
  /** Optional service-account JSON — also lets the server check whether a token was revoked. */
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional(),
  /** Development only: accept { phone } instead of a Firebase ID token. Ignored in production. */
  AUTH_DEV_BYPASS: bool,
  /**
   * Test login that also works in production: ANY number may log in with { phone, code: AUTH_TEST_OTP }
   * instead of a Firebase token. Enabled whenever this is set (at least 6 chars). Leave EMPTY to turn it off.
   * The app toggles whether it sends the code (config.ts USE_OTP_BYPASS); this is the server-side kill switch.
   */
  AUTH_TEST_OTP: z.string().default(''),

  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),

  /** Google Maps Platform key (Places autocomplete/details, Geocoding, Static Maps). Used only by /geo. */
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  /** Private Python image-caption service used by POST /search/image. */
  PYTHON_VISION_URL: z.string().url().optional(),
  PYTHON_VISION_TOKEN: z.preprocess(v => (v === '' ? undefined : v), z.string().min(24).optional()),
  /** Search bias centre "lat,lng" + radius (m): Noida / Greater Noida. */
  MAPS_BIAS_CENTER: z.string().default('28.5355,77.3910'),
  MAPS_BIAS_RADIUS: z.coerce.number().default(30000),

  DELIVERY_OTP_SECRET: z.string().min(16, 'DELIVERY_OTP_SECRET must be at least 16 characters'),

  DELIVERY_FEE: z.coerce.number().default(40),
  FREE_DELIVERY_AT: z.coerce.number().default(999),
  DEFAULT_GST_PERCENT: z.coerce.number().default(18),
  UPLOAD_DIR: z.string().default('uploads'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Print variable names only — never values.
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  // Relative upload dir is resolved against the app root, for the same reason as .env.
  UPLOAD_DIR: path.resolve(APP_ROOT, parsed.data.UPLOAD_DIR),
};
export const isProd = env.NODE_ENV === 'production';
export const devBypass = env.AUTH_DEV_BYPASS && !isProd;
/** Test-code login (any number) is on while AUTH_TEST_OTP is set to at least 6 characters. */
export const testLoginEnabled = env.AUTH_TEST_OTP.length >= 6;
export const mapsEnabled = Boolean(env.GOOGLE_MAPS_API_KEY);
export const imageSearchEnabled = Boolean(env.PYTHON_VISION_URL && env.PYTHON_VISION_TOKEN);
export const firebaseEnabled = Boolean(env.FIREBASE_PROJECT_ID || env.FIREBASE_SERVICE_ACCOUNT_PATH);
export const razorpayEnabled = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
