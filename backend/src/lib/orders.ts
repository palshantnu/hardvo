import type { Db } from '../db/pool';
import { DELIVERY_EVENT, ORDER_BY_TYPE, ORDER_STATUS, TRACKING_STAGES } from '../config/constants';
import type { AppPrincipal } from './auth';
import { STOCK_RELEASED_MARKER } from './stock';

export async function addHistory(tx: Db, orderId: number, status: string, remarks?: string | object | null) {
  const r = remarks && typeof remarks === 'object' ? JSON.stringify(remarks) : remarks ?? null;
  await tx.exec(`INSERT INTO OrderStatusHistory (OrderId, Status, Remarks, CreatedDate) VALUES (@id, @s, @r, GETDATE())`, {
    id: orderId,
    s: status,
    r: r ? r.slice(0, 500) : null,
  });
}

export type HistoryRow = { Status: string | null; Remarks: string | null; CreatedDate: Date };

export const parseRemarks = (r: string | null): Record<string, any> | null => {
  if (!r || r[0] !== '{') return null;
  try {
    return JSON.parse(r);
  } catch {
    return null;
  }
};

/** Delivery state derived from OrderStatusHistory delivery events (no delivery table exists). */
export function deliveryState(history: HistoryRow[], orderStatus: string | null) {
  const events = history.filter(h => Object.values(DELIVERY_EVENT).includes(h.Status as any));
  const accepted = [...events].reverse().find(e => e.Status === DELIVERY_EVENT.ACCEPTED);
  const pickedUp = events.some(e => e.Status === DELIVERY_EVENT.PICKED_UP);
  const confirmed = events.some(e => e.Status === DELIVERY_EVENT.CONFIRMED);
  const riderId = accepted ? Number(parseRemarks(accepted.Remarks)?.by) || null : null;
  let status = 'Not assigned';
  if (orderStatus === ORDER_STATUS.DELIVERED) status = 'Delivered';
  else if (confirmed) status = 'Handed over';
  else if (orderStatus === ORDER_STATUS.OUT_FOR_DELIVERY) status = 'Out for delivery';
  else if (pickedUp) status = 'Picked up';
  else if (riderId) status = 'Assigned';
  return { status, riderId, pickedUp, confirmed };
}

/** Customer-visible history: internal markers removed, delivery JSON remarks hidden. */
export const publicHistory = (history: HistoryRow[]) =>
  history
    .filter(h => h.Remarks !== STOCK_RELEASED_MARKER)
    .map(h => ({ status: h.Status, remarks: parseRemarks(h.Remarks) ? null : h.Remarks, at: h.CreatedDate }));

export function tracking(orderStatus: string | null, history: HistoryRow[], awaitingPayment = false) {
  const idx = TRACKING_STAGES.findIndex(s => s.statuses.some(x => x.toLowerCase() === (orderStatus ?? '').toLowerCase()));
  const reached = (statuses: string[]) =>
    history.find(h => statuses.some(x => x.toLowerCase() === (h.Status ?? '').toLowerCase()))?.CreatedDate ?? null;
  return {
    current: orderStatus,
    cancelled: orderStatus === ORDER_STATUS.CANCELLED,
    returned: orderStatus === ORDER_STATUS.RETURNED || orderStatus === ORDER_STATUS.PARTIALLY_RETURNED,
    awaitingPayment,
    stageIndex: idx,
    stages: TRACKING_STAGES.map((s, i) => ({ name: s.name, done: idx >= i, at: reached(s.statuses) })),
  };
}

/**
 * Who owns an order. Orders.CustomerId is polymorphic in the live data:
 * OrderByType 'Customer' → Customer.Id, 'Employee' → Employees.Id (partners). Ids overlap, so both columns are required.
 */
export function orderOwner(u: AppPrincipal) {
  return u.userType === 'partner' && u.employeeId
    ? { ownerType: ORDER_BY_TYPE.PARTNER, ownerId: u.employeeId }
    : { ownerType: ORDER_BY_TYPE.CUSTOMER, ownerId: u.customerId };
}

/** WHERE fragment for orders owned by @ownerId/@ownerType (OrderByType compared case-insensitively: live data has 'customer'). */
export const OWNED_BY = (alias = '') => `${alias}CustomerId = @ownerId AND LOWER(${alias}OrderByType) = LOWER(@ownerType)`;

export const historyFor = (dbx: Db, orderId: number) =>
  dbx.query<HistoryRow>(`SELECT Status, Remarks, CreatedDate FROM OrderStatusHistory WHERE OrderId = @id ORDER BY CreatedDate, Id`, { id: orderId });
