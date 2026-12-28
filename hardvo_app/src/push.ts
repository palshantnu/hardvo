/**
 * FCM push for the customer app.
 *
 * `@react-native-firebase/messaging` is a NATIVE module, so it's loaded defensively (via require in a
 * try/catch): until the app is rebuilt with it, every function here is a safe no-op and nothing crashes.
 * Tokens are registered against the logged-in user on the server (identity from the session, never the body).
 */
import { Platform } from 'react-native';
import { api, getSession } from './api/client';
import { notify } from './notify';

// Indirect require so TypeScript doesn't statically resolve these native modules
// (they may not be installed/rebuilt yet) and the bundle never hard-fails on load.
const dynamicRequire: (id: string) => any = require;
let msg: any = null;
let appMod: any = null;
try {
  msg = dynamicRequire('@react-native-firebase/messaging');
} catch {
  msg = null;
}
try {
  appMod = dynamicRequire('@react-native-firebase/app');
} catch {
  appMod = null;
}

export const pushAvailable = !!msg && !!appMod;

const instance = () => msg.getMessaging(appMod.getApp());

async function sendToken(token: string) {
  await api('/push/register', { method: 'POST', body: { token, platform: Platform.OS } }).catch(() => undefined);
}

let started = false;

/** Ask permission, register this device's token, and keep it fresh. Call once the user is logged in. */
export async function initPush(): Promise<void> {
  if (!pushAvailable || started) return;
  if (!getSession()) return;
  try {
    const m = instance();
    const status = await msg.requestPermission(m);
    const A = msg.AuthorizationStatus;
    if (status !== A.AUTHORIZED && status !== A.PROVISIONAL) return;

    const token = await msg.getToken(m);
    if (token) await sendToken(token);

    // Re-register when FCM rotates the token.
    msg.onTokenRefresh(m, (t: string) => sendToken(t).catch(() => undefined));
    // Foreground messages don't pop a tray notification — surface them in-app.
    msg.onMessage(m, (remote: any) => {
      const body = remote?.notification?.body || remote?.notification?.title;
      if (body) notify(String(body));
    });
    started = true;
  } catch {
    /* push stays off — never break the app over notifications */
  }
}

/** Drop this device's token (e.g. on logout) so the signed-out user stops getting this account's pushes. */
export async function clearPush(): Promise<void> {
  if (!pushAvailable) return;
  try {
    const token = await msg.getToken(instance()).catch(() => null);
    if (token) await api('/push/unregister', { method: 'POST', body: { token } }).catch(() => undefined);
  } catch {
    /* ignore */
  } finally {
    started = false;
  }
}
