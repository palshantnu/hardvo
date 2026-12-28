import fs from 'fs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import { env, devBypass, testLoginEnabled } from '../config/env';
import type { PartnerType } from '../config/constants';
import { badRequest, forbidden, notConfigured, unauthorized } from './errors';

export type AppPrincipal = {
  kind: 'app';
  customerId: number;
  mobile: string;
  userType: 'customer' | 'partner';
  partnerType?: PartnerType;
  employeeId?: number;
};
export type DeliveryPrincipal = { kind: 'delivery'; employeeId: number; mobile: string };
export type Principal = AppPrincipal | DeliveryPrincipal;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: Principal;
    }
  }
}

export function issueTokens(p: Principal) {
  const accessToken = jwt.sign(p, env.JWT_SECRET, { expiresIn: env.JWT_ACCESS_TTL as SignOptions['expiresIn'] });
  const refreshToken = jwt.sign({ ...p, typ: 'refresh' }, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_TTL as SignOptions['expiresIn'],
  });
  return { accessToken, refreshToken, tokenType: 'Bearer', expiresIn: env.JWT_ACCESS_TTL };
}

export function verifyRefresh(token: string): Principal {
  try {
    const { typ, iat, exp, ...rest } = jwt.verify(token, env.JWT_REFRESH_SECRET) as any;
    if (typ !== 'refresh') throw new Error('wrong token type');
    return rest as Principal;
  } catch {
    throw unauthorized('Session expired, please log in again');
  }
}

/** Verify a raw access token (for the Socket.IO handshake). Returns null if invalid/expired. */
export function verifyToken(token: string): Principal | null {
  try {
    const { iat, exp, ...rest } = jwt.verify(token, env.JWT_SECRET) as any;
    return rest as Principal;
  } catch {
    return null;
  }
}

function readBearer(req: Request): Principal | undefined {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return undefined;
  try {
    const { iat, exp, ...rest } = jwt.verify(h.slice(7), env.JWT_SECRET) as any;
    return rest as Principal;
  } catch {
    throw unauthorized('Session expired, please log in again');
  }
}

/** Customer or Partner (Main App). */
export function requireApp(req: Request, _res: Response, next: NextFunction) {
  const p = readBearer(req);
  if (!p) throw unauthorized();
  if (p.kind !== 'app') throw forbidden('Main App login required');
  req.user = p;
  next();
}

/** Public routes that show partner prices when a partner token is present. */
export function optionalApp(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) {
    try {
      const p = readBearer(req);
      if (p?.kind === 'app') req.user = p;
    } catch {
      /* expired token on a public route → treat as guest */
    }
  }
  next();
}

export function requireDelivery(req: Request, _res: Response, next: NextFunction) {
  const p = readBearer(req);
  if (!p) throw unauthorized();
  if (p.kind !== 'delivery') throw forbidden('Delivery App login required');
  req.user = p;
  next();
}

/** Any valid session (customer, partner, or rider) — e.g. the shared call ICE config. */
export function requireUser(req: Request, _res: Response, next: NextFunction) {
  const p = readBearer(req);
  if (!p) throw unauthorized();
  req.user = p;
  next();
}

export const appUser = (req: Request) => req.user as AppPrincipal;
export const deliveryUser = (req: Request) => req.user as DeliveryPrincipal;

// ---------------------------------------------------------------------------
// Firebase phone-auth verification
// ---------------------------------------------------------------------------
let firebaseAuth: import('firebase-admin/auth').Auth | null = null;

async function getFirebaseAuth() {
  if (firebaseAuth) return firebaseAuth;
  if (!env.FIREBASE_SERVICE_ACCOUNT_PATH && !env.FIREBASE_PROJECT_ID) return null;
  const { initializeApp, cert, getApps } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  // A project ID is enough to verify ID tokens (Google's public keys); a service account adds revocation checks.
  const options = env.FIREBASE_SERVICE_ACCOUNT_PATH
    ? { credential: cert(JSON.parse(fs.readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8'))) }
    : { projectId: env.FIREBASE_PROJECT_ID };
  const app = getApps()[0] ?? initializeApp(options);
  firebaseAuth = getAuth(app);
  return firebaseAuth;
}

/** Constant-time string compare (test-code login). */
const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Last 10 digits — matches Indian mobiles regardless of +91 / 0 prefixes stored in the DB. */
export const mobile10 = (s: string) => s.replace(/\D/g, '').slice(-10);

/**
 * Returns the verified 10-digit mobile number.
 * Production: requires a Firebase ID token from the app's OTP flow (module 2).
 * Development with AUTH_DEV_BYPASS=true: accepts { phone } directly for testing.
 * Test-code login (any environment, any number — old users, employees, new): { phone, code } with
 *   code = AUTH_TEST_OTP, enabled whenever AUTH_TEST_OTP is set. Clear AUTH_TEST_OTP to turn it off.
 *   WARNING: while on, anyone who knows the code can log in as any number. Keep it off once real users / data are live.
 */
export async function verifiedMobile(body: { idToken?: string; phone?: string; code?: string }): Promise<string> {
  if (body.idToken) {
    const auth = await getFirebaseAuth();
    if (!auth) throw notConfigured('OTP login is not configured on the server');
    let decoded;
    try {
      decoded = await auth.verifyIdToken(body.idToken, Boolean(env.FIREBASE_SERVICE_ACCOUNT_PATH));
    } catch {
      throw unauthorized('OTP verification failed or expired');
    }
    if (!decoded.phone_number) throw badRequest('Firebase token has no phone number');
    return mobile10(decoded.phone_number);
  }
  if (body.phone) {
    const m = mobile10(body.phone);
    if (m.length !== 10) throw badRequest('Enter a valid 10-digit mobile number');
    if (devBypass) return m;
    if (testLoginEnabled) {
      if (body.code && sameText(body.code, env.AUTH_TEST_OTP)) return m;
      throw unauthorized('Incorrect test code');
    }
    throw badRequest('Test login is turned off. Use the SMS OTP.');
  }
  throw badRequest('idToken is required');
}
