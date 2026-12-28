/** WebRTC call support: ICE server config for the apps (STUN always; TURN when configured). */
import { Router } from 'express';
import { requireUser } from '../lib/auth';
import { env } from '../config/env';

export const callsRouter = Router();

const list = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);

// Customer app (requireApp token) and delivery app (requireDelivery token) both call this → requireUser.
callsRouter.get('/ice', requireUser, (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [{ urls: list(env.STUN_URLS) }];
  if (env.TURN_URL) {
    iceServers.push({ urls: list(env.TURN_URL), username: env.TURN_USERNAME, credential: env.TURN_CREDENTIAL });
  }
  res.json({ iceServers, turnConfigured: Boolean(env.TURN_URL) });
});
