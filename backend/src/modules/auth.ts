/** Modules 1–4: Mobile login, Firebase OTP verification, User Type Check, Session handling. */
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/pool';
import { appUser, issueTokens, requireApp, verifiedMobile, verifyRefresh, type AppPrincipal } from '../lib/auth';
import { findOrCreateCustomer, findPartner } from '../lib/identity';
import { parse } from '../lib/validate';
import { forbidden } from '../lib/errors';

export const authRouter = Router();

const loginBody = z.object({
  /** Firebase ID token from the app after OTP verification. */
  idToken: z.string().min(10).optional(),
  /** Development only (AUTH_DEV_BYPASS=true). */
  phone: z.string().optional(),
  /** Test-code login (any number) — works in production when AUTH_TEST_OTP is set. */
  code: z.string().max(64).optional(),
});

async function buildAppPrincipal(mobile: string): Promise<{ principal: AppPrincipal; name: string | null; isNewUser: boolean }> {
  const partner = await findPartner(db, mobile);
  const customer = await findOrCreateCustomer(db, mobile, partner?.name);
  const principal: AppPrincipal = partner
    ? { kind: 'app', customerId: customer.customerId, mobile, userType: 'partner', partnerType: partner.partnerType, employeeId: partner.employeeId }
    : { kind: 'app', customerId: customer.customerId, mobile, userType: 'customer' };
  return { principal, name: partner?.name ?? customer.name, isNewUser: customer.isNew };
}

const publicUser = (p: AppPrincipal, name: string | null, isNewUser = false) => ({
  userType: p.userType,
  partnerType: p.partnerType ?? null,
  name,
  mobile: p.mobile,
  isNewUser,
});

/** POST /auth/login — verify OTP token, identify Customer/Partner, start a session. */
authRouter.post('/login', async (req, res) => {
  const body = parse(loginBody, req.body);
  const mobile = await verifiedMobile(body);
  const { principal, name, isNewUser } = await buildAppPrincipal(mobile);
  res.json({ ...issueTokens(principal), user: publicUser(principal, name, isNewUser) });
});

/** POST /auth/refresh — re-check the user type (partner status may have changed) and rotate tokens. */
authRouter.post('/refresh', async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  const old = verifyRefresh(refreshToken);
  if (old.kind !== 'app') throw forbidden('Use the delivery refresh endpoint');
  const { principal, name } = await buildAppPrincipal(old.mobile);
  res.json({ ...issueTokens(principal), user: publicUser(principal, name) });
});

/** GET /auth/me — current session (module 4: the app calls this on launch to detect expiry). */
authRouter.get('/me', requireApp, async (req, res) => {
  const u = appUser(req);
  const c = await db.one<{ FullName: string | null }>(`SELECT FullName FROM Customer WHERE Id = @id`, { id: u.customerId });
  res.json({ user: publicUser(u, c?.FullName ?? null) });
});

/** POST /auth/logout — tokens are stateless; the app discards them. */
authRouter.post('/logout', (_req, res) => {
  res.status(204).end();
});
