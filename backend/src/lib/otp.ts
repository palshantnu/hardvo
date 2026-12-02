import crypto from 'crypto';
import { env } from '../config/env';

/**
 * Delivery OTP (DeliveryApp module 7). Deterministic, so nothing needs storing:
 * 4 digits derived from HMAC(DELIVERY_OTP_SECRET, orderNumber). Shown to the customer in order details
 * while the order is Out for Delivery; the rider enters it to confirm handover.
 */
export function deliveryOtp(orderNumber: string): string {
  const h = crypto.createHmac('sha256', env.DELIVERY_OTP_SECRET).update(`delivery:${orderNumber}`).digest();
  return String(h.readUInt32BE(0) % 10000).padStart(4, '0');
}

export function checkDeliveryOtp(orderNumber: string, otp: string): boolean {
  const a = Buffer.from(deliveryOtp(orderNumber));
  const b = Buffer.from(otp.trim());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
