import { Platform } from 'react-native';

/** Client delivery build is in offline demo mode until the backend rollout is resumed. */
export const DEMO_MODE = false;

/**
 * Backend base URL (same backend as the customer app: HARDVO/backend).
 * - Real phone: DEV_HOST = the Mac's Wi-Fi IP (ipconfig getifaddr en0), backend started with HOST=0.0.0.0.
 * - null = simulator / emulator (iOS: localhost, Android: 10.0.2.2).
 */
const DEV_HOST: string | null = '192.168.29.39';
const DEV_PORT = 4000;
const PROD_URL = 'https://apiendpoint.hardvo.com'; // deployed backend (Plesk)

/** true = debug builds also use the live backend. false = local backend on the Mac (DEV_HOST:DEV_PORT). */
const USE_LIVE_API = true;

const devHost = DEV_HOST ?? (Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1');

const useLocal = __DEV__ && !USE_LIVE_API;

export const API_BASE = useLocal ? `http://${devHost}:${DEV_PORT}/api/v1` : `${PROD_URL}/api/v1`;

/**
 * Development login: the backend (AUTH_DEV_BYPASS=true) accepts the phone number without a Firebase token,
 * and any 6-digit code works on the OTP screen. Must be false once Firebase phone auth is added.
 */
export const DEV_OTP_BYPASS = useLocal; // the live backend runs in production mode: real Firebase OTP only

export const SUPPORT_PHONE = '919560678708';
