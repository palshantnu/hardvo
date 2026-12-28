/** Push-token registration for the customer app (FCM). Identity comes from the verified session only. */
import { Router } from 'express';
import { z } from 'zod';
import { appUser, requireApp } from '../lib/auth';
import { parse } from '../lib/validate';
import { registerPushToken, unregisterPushToken } from '../lib/push';

export const pushRouter = Router();
pushRouter.use(requireApp);

// Save this device's FCM token for the logged-in user.
pushRouter.post('/register', async (req, res) => {
  const u = appUser(req);
  const b = parse(z.object({ token: z.string().trim().min(10).max(512), platform: z.enum(['android', 'ios']).optional() }), req.body);
  await registerPushToken(u.mobile, b.token, b.platform);
  res.json({ ok: true });
});

// Remove a token (e.g. on logout / disable).
pushRouter.post('/unregister', async (req, res) => {
  const b = parse(z.object({ token: z.string().trim().min(10).max(512) }), req.body);
  await unregisterPushToken(b.token);
  res.json({ ok: true });
});
