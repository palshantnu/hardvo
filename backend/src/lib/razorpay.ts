/** Razorpay REST client (no SDK): create order, verify signature, fetch payments. Modules 41–43. */
import crypto from 'crypto';
import { env, razorpayEnabled } from '../config/env';
import { HttpError, notConfigured } from './errors';

const API = 'https://api.razorpay.com/v1';

function authHeader() {
  if (!razorpayEnabled) throw notConfigured('Online payment is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)');
  return 'Basic ' + Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, 'PAYMENT_GATEWAY_ERROR', json?.error?.description ?? `Razorpay error ${res.status}`);
  return json as T;
}

export type RzpOrder = { id: string; amount: number; currency: string; status: string; receipt: string };
export type RzpPayment = { id: string; order_id: string; amount: number; status: string; method: string; error_description?: string };

export const toPaise = (rupees: number) => Math.round(rupees * 100);

export function createRazorpayOrder(amountRupees: number, receipt: string, notes: Record<string, string>) {
  return call<RzpOrder>('POST', '/orders', { amount: toPaise(amountRupees), currency: 'INR', receipt, notes });
}

export const fetchPayment = (paymentId: string) => call<RzpPayment>('GET', `/payments/${encodeURIComponent(paymentId)}`);

export const fetchOrderPayments = (orderId: string) =>
  call<{ items: RzpPayment[] }>('GET', `/orders/${encodeURIComponent(orderId)}/payments`).then(r => r.items ?? []);

/** Checkout signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
  if (!env.RAZORPAY_KEY_SECRET) return false;
  const expected = crypto.createHmac('sha256', env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const checkoutPayload = (rzp: RzpOrder) => ({
  provider: 'razorpay' as const,
  keyId: env.RAZORPAY_KEY_ID,
  razorpayOrderId: rzp.id,
  amount: rzp.amount,
  currency: rzp.currency,
});
