import { Platform } from 'react-native';

/**
 * Backend base URL.
 * - iOS simulator: the Mac's localhost.
 * - Android emulator: 10.0.2.2 is the host machine.
 * - Real phone: set DEV_HOST to the Mac's Wi-Fi IP and start the backend with HOST=0.0.0.0.
 * Production builds must point at the deployed HTTPS backend.
 */
const DEV_HOST: string | null = '192.168.29.234'; // Mac's Wi-Fi IP — update if it changes (ipconfig getifaddr en0); null = simulator/emulator
const DEV_PORT = 4000;
const PROD_URL = 'https://apiendpoint.hardvo.com'; // deployed backend (Plesk)

/**
 * ── Two independent, app-side switches (apply to BOTH debug and release builds — testing phase) ──
 *
 * USE_LIVE_API   true  = live backend (apiendpoint.hardvo.com)   false = local backend on DEV_HOST (debug only)
 * USE_OTP_BYPASS true  = no SMS: log in with BYPASS_OTP_CODE      false = real Firebase SMS OTP
 *
 * Bypass with the LIVE API needs the live server's .env to have AUTH_TEST_OTP = BYPASS_OTP_CODE
 * (then ANY number from the database logs in with that code). With the local API (AUTH_DEV_BYPASS=true)
 * every number works with any code.
 *
 * ⚠️ FOR LAUNCH: set USE_OTP_BYPASS = false (and clear AUTH_TEST_OTP on the server) so only real SMS OTP works.
 */
const USE_LIVE_API = true;
const USE_OTP_BYPASS = true;
/** Test code sent to the server when USE_OTP_BYPASS is on (must match AUTH_TEST_OTP on the live server). */
export const BYPASS_OTP_CODE = '123456';

const devHost = DEV_HOST ?? (Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1');

const useLocal = __DEV__ && !USE_LIVE_API;

export const API_BASE = useLocal ? `http://${devHost}:${DEV_PORT}/api/v1` : `${PROD_URL}/api/v1`;

/**
 * Skip Firebase and log in with BYPASS_OTP_CODE. Controlled ONLY by the app switch above, so it also
 * works in release builds during the testing phase. Turn USE_OTP_BYPASS off for launch.
 */
export const OTP_BYPASS = USE_OTP_BYPASS;

/** Local backend without Firebase config in the build: fall back to the test-code login. */
export const DEV_OTP_BYPASS = useLocal;
