/** Maps backend cart / address / order payloads onto the app's types. */
import type { Address } from '../data';
import { fromOrderLine } from './catalog';

export type Line = { id: string; qty: number; cartId?: number; inStock?: boolean; problem?: string };

export type Bill = {
  count: number;
  units: number;
  mrpTotal: number;
  itemTotal: number;
  productDiscount: number;
  coupon: number;
  delivery: number;
  gst: number;
  tip?: number;
  toPay: number;
  freeDeliveryAt?: number;
  couponCode?: string | null;
};

export type Order = {
  /** Database id (used for API calls / navigation) */
  id: string;
  /** Order number shown to the user, e.g. HVO2026111712000012345 */
  number: string;
  date: string;
  lines: (Line & { price: number })[];
  total: number;
  saved: number;
  /** cod | upi | card | netbanking | wallet | online */
  method: string;
  /** 0..4 index into ORDER_STAGES, -1 = cancelled */
  stage: number;
  /** Payment status label for display */
  payment: string;
  status: string;
  address: Address | null;
  orderType?: string;
  /** A non-customer "request order" (no price; HARDVO prices & confirms it). */
  isRequest?: boolean;
  itemCount?: number;
  /** ISO order date (for grouping, e.g. savings by month) */
  dateIso?: string;
  couponSaved?: number;
  productSaved?: number;
  /** Detail-only fields */
  detail?: {
    bill: { itemTotal: number; productDiscount: number; couponCode: string | null; couponDiscount: number; deliveryCharge: number; deliveryTip: number; gstIncluded: number; total: number };
    deliveryOtp: string | null;
    deliveryStatus: string;
    /** True once the rider has picked up the parcel — unlocks in-app calling. */
    pickedUp?: boolean;
    stageTimes: (string | null)[];
    history: { status: string; remarks: string | null; at: string }[];
    canCancel: boolean;
    canRetryPayment: boolean;
    amountDue: number;
    contact: string | null;
  };
};

export const toBill = (b: any): Bill => ({
  count: b.count ?? 0,
  units: b.units ?? 0,
  mrpTotal: b.mrpTotal ?? 0,
  itemTotal: b.itemTotal ?? 0,
  productDiscount: b.productDiscount ?? 0,
  coupon: b.couponDiscount ?? 0,
  delivery: b.deliveryCharge ?? 0,
  gst: Math.round(b.gstIncluded ?? 0),
  tip: b.deliveryTip ?? 0,
  toPay: b.toPay ?? 0,
  freeDeliveryAt: b.freeDeliveryAt,
  couponCode: b.coupon?.code ?? null,
});

// ---------------------------------------------------------------------------
// Addresses — CustomerAddress has no pincode column; the backend stores it inside FullAddress.
// ---------------------------------------------------------------------------
export function mapAddress(a: any): Address | null {
  if (!a) return null;
  const line2 = String(a.fullAddress ?? '')
    .replace(/,?\s*PIN\s*\d{6}\s*$/i, '')
    .trim();
  return {
    id: String(a.id),
    label: a.addressType || 'Home',
    name: a.fullName ?? '',
    line1: [a.houseNo, a.floorNo].filter(Boolean).join(', '),
    line2,
    landmark: a.landmark ?? undefined,
    pincode: a.pincode ?? '',
    phone: a.mobile ?? '',
    isDefault: !!a.isDefault,
    latitude: a.latitude ?? null,
    longitude: a.longitude ?? null,
  };
}

export const addressBody = (a: Omit<Address, 'id'>) => ({
  fullName: a.name,
  mobile: a.phone,
  houseNo: a.line1 || undefined,
  landmark: a.landmark || undefined,
  addressType: a.label || 'Home',
  fullAddress: a.line2,
  pincode: a.pincode,
  latitude: a.latitude ?? undefined,
  longitude: a.longitude ?? undefined,
  isDefault: !!a.isDefault,
});

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
const STAGE_BY_STATUS: Record<string, number> = {
  pending: 0,
  'order placed': 0,
  confirmed: 0,
  processing: 1,
  'at warehouse': 2,
  'out for delivery': 3,
  delivered: 4,
  returned: 4,
  'partially returned': 4,
  cancelled: -1,
};
export const stageOf = (status: string | null) => STAGE_BY_STATUS[(status ?? '').trim().toLowerCase()] ?? 0;

export const methodId = (m: string | null) => {
  const s = (m ?? '').toLowerCase();
  if (s === 'cash' || s === 'cod') return 'cod';
  if (s.includes('upi')) return 'upi';
  if (s.includes('card')) return 'card';
  if (s.includes('net')) return 'netbanking';
  if (s.includes('wallet')) return 'wallet';
  return s ? 'online' : 'cod';
};

export function paymentLabel(status: string | null, method: string | null) {
  const s = (status ?? '').toLowerCase();
  if (s === 'paid') return 'Paid';
  if (s === 'unpaid') return methodId(method) === 'cod' ? 'Cash on delivery' : 'Unpaid';
  if (s === 'refund pending') return 'Refund pending';
  if (s === 'refunded') return 'Refunded';
  if (s === 'failed') return 'Payment failed';
  if (s === 'pending') return 'Payment pending';
  if (s === 'partial paid') return 'Partially paid';
  if (s === 'cancelled') return 'Cancelled';
  return status ?? '—';
}

export function fmtDate(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (day === today) return `Today, ${time}`;
  if (today - day === 86_400_000) return `Yesterday, ${time}`;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function mapOrderSummary(o: any): Order {
  return {
    id: String(o.id),
    number: o.orderNumber,
    date: fmtDate(o.date),
    lines: (o.lines ?? []).map((l: any) => ({ id: fromOrderLine(l), qty: l.qty, price: l.price })),
    total: Number(o.totalAmount ?? 0),
    saved: Number(o.productDiscount ?? 0) + Number(o.couponDiscount ?? 0),
    productSaved: Number(o.productDiscount ?? 0),
    couponSaved: Number(o.couponDiscount ?? 0),
    dateIso: o.date,
    method: methodId(o.paymentMethod),
    stage: stageOf(o.status),
    payment: paymentLabel(o.paymentStatus, o.paymentMethod),
    status: o.status,
    address: null,
    orderType: o.orderType,
    isRequest: !!o.isRequest,
    itemCount: o.itemCount,
  };
}

/** Detail for a non-customer request order (/orders/request/:id) — items + status, no prices. */
export function mapRequestDetail(d: any): Order {
  return {
    id: String(d.id),
    number: d.orderNumber,
    date: fmtDate(d.date),
    lines: (d.items ?? []).map((l: any) => ({ id: fromOrderLine(l), qty: l.qty, price: 0 })),
    total: 0,
    saved: 0,
    dateIso: d.date,
    method: 'cod',
    stage: stageOf(d.status),
    payment: 'Price on confirmation',
    status: d.status,
    address: null,
    orderType: 'Request',
    isRequest: true,
    itemCount: (d.items ?? []).length,
    detail: {
      bill: { itemTotal: 0, productDiscount: 0, couponCode: null, couponDiscount: 0, deliveryCharge: 0, deliveryTip: 0, gstIncluded: 0, total: 0 },
      deliveryOtp: null,
      deliveryStatus: '',
      stageTimes: [],
      history: [],
      canCancel: (d.status ?? '').toLowerCase() === 'order placed',
      canRetryPayment: false,
      amountDue: 0,
      contact: d.contact ?? null,
    },
  };
}

export function mapOrderDetail(d: any): Order {
  const b = d.bill ?? {};
  return {
    id: String(d.id),
    number: d.orderNumber,
    date: fmtDate(d.date),
    lines: (d.items ?? []).map((l: any) => ({ id: fromOrderLine(l), qty: l.qty, price: Number(l.price) })),
    total: Number(b.total ?? 0),
    saved: Number(b.productDiscount ?? 0) + Number(b.couponDiscount ?? 0),
    productSaved: Number(b.productDiscount ?? 0),
    couponSaved: Number(b.couponDiscount ?? 0),
    dateIso: d.date,
    method: methodId(d.payment?.method),
    stage: d.tracking?.cancelled ? -1 : d.tracking?.stageIndex ?? stageOf(d.status),
    payment: paymentLabel(d.payment?.status, d.payment?.method),
    status: d.status,
    address: mapAddress(d.address),
    orderType: d.orderType,
    itemCount: (d.items ?? []).length,
    detail: {
      bill: b,
      deliveryOtp: d.delivery?.otp ?? null,
      deliveryStatus: d.delivery?.status ?? '',
      pickedUp: !!d.delivery?.pickedUp,
      stageTimes: (d.tracking?.stages ?? []).map((s: any) => s.at),
      history: d.history ?? [],
      canCancel: !!d.canCancel,
      canRetryPayment: !!d.canRetryPayment,
      amountDue: Number(d.payment?.amountDue ?? 0),
      contact: d.contact ?? null,
    },
  };
}
