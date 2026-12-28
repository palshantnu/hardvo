/**
 * Firebase Cloud Messaging (FCM) push to customers.
 *
 * Sending FCM needs FULL service-account credentials (FIREBASE_SERVICE_ACCOUNT_PATH); a bare
 * FIREBASE_PROJECT_ID only verifies ID tokens, it cannot send. Device tokens live in the new
 * DeviceTokens table (db/push-tokens.sql). Everything here degrades to a no-op if the table is
 * missing or messaging isn't configured, and never throws into a request.
 */
import fs from 'fs';
import { db } from '../db/pool';
import { env } from '../config/env';
import { mobile10 } from './auth';

type Messaging = import('firebase-admin/messaging').Messaging;

let messaging: Messaging | null | undefined;
async function getMessaging(): Promise<Messaging | null> {
  if (messaging !== undefined) return messaging;
  if (!env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    messaging = null; // project-id-only setups can verify tokens but cannot send
    return null;
  }
  try {
    const { initializeApp, cert, getApps } = await import('firebase-admin/app');
    const { getMessaging: gm } = await import('firebase-admin/messaging');
    const app = getApps()[0] ?? initializeApp({ credential: cert(JSON.parse(fs.readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8'))) });
    messaging = gm(app);
  } catch (e) {
    console.error('[push] messaging init failed:', (e as Error).message);
    messaging = null;
  }
  return messaging;
}

let tableReady: boolean | undefined;
async function pushTableReady(): Promise<boolean> {
  if (tableReady) return true;
  try {
    const r = await db.one<{ n: number }>(`SELECT CASE WHEN OBJECT_ID('dbo.DeviceTokens', 'U') IS NULL THEN 0 ELSE 1 END AS n`);
    tableReady = r?.n === 1;
  } catch {
    tableReady = false;
  }
  return !!tableReady;
}

/** Save (or move) an FCM token to this mobile. One token = one device, so we upsert by token. */
export async function registerPushToken(mobile: string, token: string, platform?: string): Promise<void> {
  if (!token || !(await pushTableReady())) return;
  try {
    await db.exec(
      `MERGE dbo.DeviceTokens AS t
         USING (SELECT @token AS Token) AS s ON t.Token = s.Token
       WHEN MATCHED THEN UPDATE SET Mobile = @mobile, Platform = @platform, UpdatedOn = GETDATE()
       WHEN NOT MATCHED THEN INSERT (Mobile, Token, Platform) VALUES (@mobile, @token, @platform);`,
      { mobile: mobile10(mobile), token, platform: platform ?? null },
    );
  } catch (e) {
    console.error('[push] register failed:', (e as Error).message);
  }
}

export async function unregisterPushToken(token: string): Promise<void> {
  if (!token || !(await pushTableReady())) return;
  try {
    await db.exec(`DELETE FROM dbo.DeviceTokens WHERE Token = @token`, { token });
  } catch {
    /* ignore */
  }
}

/** Fire-and-forget push to every device registered to a mobile. Never throws. */
export async function sendToMobile(mobile: string, msg: { title: string; body: string; data?: Record<string, string> }): Promise<void> {
  try {
    if (!(await pushTableReady())) return;
    const fcm = await getMessaging();
    if (!fcm) return;
    const rows = await db.query<{ Token: string }>(`SELECT Token FROM dbo.DeviceTokens WHERE Mobile = @m`, { m: mobile10(mobile) });
    const tokens = rows.map(r => r.Token).filter(Boolean);
    if (!tokens.length) return;

    const res = await fcm.sendEachForMulticast({
      tokens,
      notification: { title: msg.title, body: msg.body },
      data: msg.data ?? {},
      android: { priority: 'high' },
      apns: { payload: { aps: { sound: 'default' } } },
    });

    // Drop tokens FCM says are gone, so the table stays clean.
    const dead = res.responses
      .map((r, i) => (!r.success && /not-registered|invalid-argument|invalid-registration/.test(r.error?.code ?? '') ? tokens[i] : null))
      .filter((t): t is string => !!t);
    if (dead.length) {
      const params = Object.fromEntries(dead.map((t, i) => [`t${i}`, t]));
      await db.exec(`DELETE FROM dbo.DeviceTokens WHERE Token IN (${dead.map((_, i) => `@t${i}`).join(',')})`, params).catch(() => {});
    }
  } catch (e) {
    console.error('[push] send failed:', (e as Error).message);
  }
}
