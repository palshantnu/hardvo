import path from 'path';
import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env, isProd } from './config/env';
import { db } from './db/pool';
import { HttpError } from './lib/errors';
import { absolutizeMedia } from './lib/media';
import { authRouter } from './modules/auth';
import { homeRouter, recentRouter } from './modules/home';
import { catalogRouter } from './modules/catalog';
import { cartRouter } from './modules/cart';
import { accountRouter } from './modules/account';
import { ordersRouter } from './modules/orders';
import { deliveryRouter } from './modules/delivery';
import { geoRouter } from './modules/geo';
import { onboardingRouter } from './modules/onboarding';
import { aiRouter } from './modules/ai';
import { pushRouter } from './modules/push';
import { callsRouter } from './modules/calls';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.CORS_ORIGINS === '*' ? true : env.CORS_ORIGINS.split(',').map(s => s.trim()) }));
  app.use(express.json({ limit: '200kb' }));

  // Relative image paths from the DB → absolute URLs (see lib/media.ts).
  app.use((_req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body: unknown) => json(absolutizeMedia(body));
    next();
  });

  // Delivery proof photos (random 128-bit file names).
  app.use('/uploads', express.static(path.resolve(env.UPLOAD_DIR), { index: false, dotfiles: 'deny', maxAge: '7d' }));

  app.get('/health', async (_req, res) => {
    try {
      await db.query('SELECT 1 AS ok');
      res.json({ ok: true, db: 'up' });
    } catch {
      res.status(503).json({ ok: false, db: 'down' });
    }
  });

  // Behind iisnode the socket is a named pipe with no IP: fall back to a shared key instead of throwing.
  const keyGenerator = (req: express.Request) => (req.ip ? ipKeyGenerator(req.ip) : 'no-ip');
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator });
  const apiLimiter = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator });

  const v1 = express.Router();
  v1.use(apiLimiter);
  v1.use('/auth', authLimiter, authRouter);
  v1.use('/delivery/auth', authLimiter);
  v1.use('/delivery', deliveryRouter);
  v1.use('/home', homeRouter);
  v1.use('/recently-viewed', recentRouter);
  v1.use('/geo', geoRouter); // Google Maps proxy: address search, reverse geocode, map image
  v1.use('/onboarding', onboardingRouter); // role choice + partner / AOA-RWA registration
  v1.use('/ai', aiRouter); // AI shopping assistant (chat); optional login on /ai/chat
  v1.use('/push', pushRouter); // FCM device-token registration (customer app)
  v1.use('/calls', callsRouter); // WebRTC ICE config (signaling itself is Socket.IO, see lib/signaling.ts)
  v1.use('/cart', cartRouter);
  v1.use('/', catalogRouter); // /categories, /brands, /products, /search, /store3d
  v1.use('/', accountRouter); // /addresses, /profile
  v1.use('/', ordersRouter); // /checkout, /orders, /payments
  app.use('/api/v1', v1);

  app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));

  const onError: ErrorRequestHandler = (err, req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON body' } });
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: { code: 'FILE_TOO_LARGE', message: 'File is too large (max 8 MB)' } });
    // Log the error server-side without request bodies (they can contain phone numbers / tokens).
    console.error(`[${req.method} ${req.originalUrl}]`, err?.message ?? err, isProd ? '' : err?.stack);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } });
  };
  app.use(onError);
  return app;
}
