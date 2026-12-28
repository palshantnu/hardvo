import { env, devBypass, firebaseEnabled, razorpayEnabled } from './config/env';
import { createApp } from './app';
import { getPool } from './db/pool';
import { expireUnpaidOrders } from './modules/orders';
import { attachSignaling } from './lib/signaling';

const isPipe = !/^\d+$/.test(env.PORT);

async function main() {
  await getPool();
  console.log(`[db] connected to ${env.DB_NAME}`);

  // iisnode (Windows Plesk) hands us a named pipe in PORT: listen on it without a host.
  const app = createApp();
  const onListen = () => {
    console.log(`[api] HARDVO backend on ${isPipe ? env.PORT : `http://${env.HOST}:${env.PORT}`} (${env.NODE_ENV})`);
    if (devBypass) console.warn('[auth] AUTH_DEV_BYPASS is ON — login accepts a phone number without OTP (development only)');
    if (devBypass && env.HOST !== '127.0.0.1' && env.HOST !== 'localhost') console.warn('[auth] WARNING: dev bypass is reachable from the network (HOST=' + env.HOST + ')');
    if (!firebaseEnabled) console.warn('[auth] Firebase not configured — OTP login will return 501');
    else console.log('[auth] Firebase OTP login: project ' + (env.FIREBASE_PROJECT_ID ?? 'from service account'));
    if (!razorpayEnabled) console.warn('[payment] Razorpay not configured — only Cash on Delivery is offered');
  };
  const server = isPipe ? app.listen(env.PORT, onListen) : app.listen(Number(env.PORT), env.HOST, onListen);

  // WebRTC call signaling (customer ↔ rider) shares this HTTP server via Socket.IO.
  attachSignaling(server);
  console.log(`[calls] signaling ready${env.TURN_URL ? ' (TURN configured)' : ' (STUN only — add TURN for reliable mobile-data calls)'}`);

  // Unpaid online orders: reconcile with Razorpay, otherwise cancel and release stock.
  const timer = setInterval(() => {
    expireUnpaidOrders().catch(err => console.error('[expireUnpaidOrders]', err.message));
  }, 5 * 60_000);

  const shutdown = () => {
    clearInterval(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch(err => {
  console.error('[startup] failed:', err.message);
  process.exit(1);
});
