/**
 * Login OTP via Firebase phone auth (module 2).
 * Firebase sends the SMS and checks the code; the app then hands Firebase's ID token to the backend
 * (/delivery/auth/login), which verifies it and issues HARDVO's own session. The Firebase session itself is
 * signed out straight after — the app never uses it for anything else.
 *
 * Firebase is "configured" when the native config file is in the build:
 *   Android: android/app/google-services.json   iOS: ios/HardvoDelivery/GoogleService-Info.plist
 */
import { getApps } from '@react-native-firebase/app';
import { getAuth, getIdToken, onAuthStateChanged, signInWithPhoneNumber, signOut } from '@react-native-firebase/auth';
import { ApiError } from './api';
import { DEMO_MODE } from './config';

type Confirmation = Awaited<ReturnType<typeof signInWithPhoneNumber>>;

let confirmation: Confirmation | null = null;
let confirmationFor = '';

/** User-facing OTP problem (shown as-is by errorMessage). */
export class OtpError extends ApiError {
  constructor(message: string) {
    super(0, 'OTP', message);
  }
}

/** True when the native Firebase config is present in this build. */
export function otpEnabled() {
  try {
    return getApps().length > 0;
  } catch {
    return false;
  }
}

const e164 = (phone10: string) => `+91${phone10}`;
const sameNumber = (firebasePhone: string | null | undefined, phone10: string) => (firebasePhone ?? '').replace(/\D/g, '').endsWith(phone10);

function friendly(e: any): OtpError {
  const code: string = e?.code ?? '';
  const msg: Record<string, string> = {
    'auth/invalid-phone-number': 'That mobile number looks wrong. Check it and try again.',
    'auth/too-many-requests': 'Too many attempts from this phone. Please try again after some time.',
    'auth/quota-exceeded': 'We are unable to send OTPs right now. Please try again in a while.',
    'auth/invalid-verification-code': 'Incorrect OTP. Check the code and try again.',
    'auth/code-expired': 'This OTP has expired. Tap "Resend OTP".',
    'auth/session-expired': 'This OTP has expired. Tap "Resend OTP".',
    'auth/missing-verification-code': 'Enter the 6-digit code',
    'auth/network-request-failed': 'No internet connection. Check your network and try again.',
    'auth/app-not-authorized': 'This app build is not authorised to send OTPs (check the app fingerprint in Firebase).',
    'auth/missing-client-identifier': 'This app build is not authorised to send OTPs (check the app fingerprint in Firebase).',
    'auth/captcha-check-failed': 'Verification was cancelled. Please try again.',
    'auth/web-context-cancelled': 'Verification was cancelled. Please try again.',
  };
  if (__DEV__ && !msg[code]) console.warn('[otp]', code, e?.message);
  return new OtpError(msg[code] ?? 'Could not verify your number. Please try again.');
}

/** Sends (or re-sends) the SMS code to a 10-digit Indian mobile. */
export async function sendOtp(phone10: string) {
  if (DEMO_MODE) return;
  try {
    confirmation = await signInWithPhoneNumber(getAuth(), e164(phone10));
    confirmationFor = phone10;
  } catch (e) {
    throw friendly(e);
  }
}

/** Firebase ID token if Android already verified this number by itself (instant / auto-read SMS). */
async function autoVerifiedToken(phone10: string) {
  const u = getAuth().currentUser;
  return u && sameNumber(u.phoneNumber, phone10) ? getIdToken(u, true) : null;
}

/** Checks the code the user typed; returns the Firebase ID token for the backend. */
export async function confirmOtp(phone10: string, code: string): Promise<string> {
  if (DEMO_MODE) throw new OtpError('Firebase OTP is disabled in the offline demo.');
  const already = await autoVerifiedToken(phone10);
  if (already) return already;
  if (!confirmation || confirmationFor !== phone10) throw new OtpError('This OTP has expired. Tap "Resend OTP".');
  try {
    const cred = await confirmation.confirm(code);
    const user = cred?.user ?? getAuth().currentUser;
    if (!user) throw new OtpError('Could not verify your number. Please try again.');
    return await getIdToken(user, true);
  } catch (e) {
    // Android may have signed in on its own while the user was typing.
    const auto = await autoVerifiedToken(phone10).catch(() => null);
    if (auto) return auto;
    throw e instanceof OtpError ? e : friendly(e);
  }
}

/** Android can verify the number without the user typing the code — fires once with the ID token. */
export function onAutoVerified(phone10: string, cb: (idToken: string) => void) {
  if (DEMO_MODE) return () => {};
  let done = false;
  return onAuthStateChanged(getAuth(), u => {
    if (done || !u || !sameNumber(u.phoneNumber, phone10)) return;
    done = true;
    getIdToken(u, true).then(cb, () => {});
  });
}

/** HARDVO keeps its own session; drop Firebase's once the backend has logged the user in. */
export async function clearOtpSession() {
  confirmation = null;
  confirmationFor = '';
  if (!DEMO_MODE && otpEnabled() && getAuth().currentUser) await signOut(getAuth()).catch(() => {});
}
