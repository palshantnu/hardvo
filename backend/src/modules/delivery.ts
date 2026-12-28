/**
 * DeliveryApp (modules 1–8). No delivery tables exist, so:
 *  - rider = Employees row with DepartmentType containing "deliver"
 *  - assignment / pickup / proof = OrderStatusHistory rows (Status = DELIVERY_EVENT.*, Remarks = compact JSON)
 *  - customer-visible progress = Orders.OrderStatus (Out for Delivery → Delivered)
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db, withTx, type Db } from '../db/pool';
import { deliveryUser, issueTokens, requireDelivery, verifiedMobile, verifyRefresh } from '../lib/auth';
import { findDeliveryEmployee } from '../lib/identity';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { addHistory, deliveryState, historyFor } from '../lib/orders';
import { orderWarehouses } from '../lib/stock';
import { sendToMobile } from '../lib/push';
import { parse } from '../lib/validate';
import { env } from '../config/env';
import { DELIVERY_EVENT, OFFLINE_ORDER_TYPE, ORDER_STATUS, PAYMENT_METHOD, PAYMENT_STATUS, READY_FOR_DELIVERY as READY } from '../config/constants';

export const deliveryRouter = Router();

/** Statuses a rider can work on. In-store (Offline) CRM orders are never offered to riders. */
const READY_FOR_DELIVERY: string[] = READY;

// ---------------------------------------------------------------------------
// 1. Delivery login
// ---------------------------------------------------------------------------
deliveryRouter.post('/auth/login', async (req, res) => {
  const body = parse(z.object({ idToken: z.string().min(10).optional(), phone: z.string().optional(), code: z.string().max(64).optional() }), req.body);
  const mobile = await verifiedMobile(body);
  const rider = await findDeliveryEmployee(db, mobile);
  res.json({ ...issueTokens({ kind: 'delivery', employeeId: rider.employeeId, mobile }), rider: { name: rider.name, mobile } });
});

deliveryRouter.post('/auth/refresh', async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
  const old = verifyRefresh(refreshToken);
  if (old.kind !== 'delivery') throw forbidden('Use the Main App refresh endpoint');
  const rider = await findDeliveryEmployee(db, old.mobile); // re-checks the rider is still active
  res.json({ ...issueTokens({ kind: 'delivery', employeeId: rider.employeeId, mobile: old.mobile }), rider: { name: rider.name, mobile: old.mobile } });
});

deliveryRouter.use(requireDelivery);

// ---------------------------------------------------------------------------
// 2. Available / assigned orders
// ---------------------------------------------------------------------------
/** Latest "Delivery Accepted" rider id for alias `o`. */
const ACCEPTED_APPLY = `
  OUTER APPLY (
    SELECT TOP 1 CASE WHEN ISJSON(h.Remarks) = 1 THEN TRY_CAST(JSON_VALUE(h.Remarks, '$.by') AS int) END AS RiderId
    FROM OrderStatusHistory h WHERE h.OrderId = o.Id AND h.Status = @accepted ORDER BY h.CreatedDate DESC, h.Id DESC
  ) acc`;

deliveryRouter.get('/orders', async (req, res) => {
  const me = deliveryUser(req);
  const { scope } = parse(z.object({ scope: z.enum(['available', 'assigned', 'completed']).default('assigned') }), req.query);
  const params: Record<string, unknown> = { me: me.employeeId, accepted: DELIVERY_EVENT.ACCEPTED, delivered: ORDER_STATUS.DELIVERED, cancelled: ORDER_STATUS.CANCELLED, offline: OFFLINE_ORDER_TYPE };
  READY_FOR_DELIVERY.forEach((s, i) => (params[`r${i}`] = s));
  const ready = READY_FOR_DELIVERY.map((_, i) => `@r${i}`).join(',');

  const where = {
    available: `o.OrderStatus IN (${ready}) AND acc.RiderId IS NULL AND ISNULL(o.OrderType, '') <> @offline`,
    assigned: `acc.RiderId = @me AND o.OrderStatus NOT IN (@delivered, @cancelled)`,
    completed: `acc.RiderId = @me AND o.OrderStatus = @delivered`,
  }[scope];

  const rows = await db.query(
    `SELECT TOP 100 o.Id AS id, o.OrderNumber AS orderNumber, o.OrderDate AS date, o.OrderStatus AS status, o.PaymentMethod AS paymentMethod,
            o.PaymentStatus AS paymentStatus, o.TotalAmount AS totalAmount,
            CASE WHEN o.PaymentMethod = @cod AND ISNULL(o.PaymentStatus, '') <> @paid THEN ISNULL(o.RemainAmount, o.TotalAmount) ELSE 0 END AS amountToCollect,
            (SELECT SUM(oi.Qty) FROM OrderItems oi WHERE oi.OrderId = o.Id) AS units,
            a.FullAddress AS address, a.Landmark AS landmark, a.Latitude AS latitude, a.Longitude AS longitude,
            ${scope === 'available' ? 'NULL AS customerName, NULL AS customerPhone' : 'a.FullName AS customerName, a.Mobile AS customerPhone'}
     FROM Orders o
     LEFT JOIN CustomerAddress a ON a.Id = o.AddressId
     ${ACCEPTED_APPLY}
     WHERE ${where}
     ORDER BY o.OrderDate ${scope === 'completed' ? 'DESC' : 'ASC'}`,
    { ...params, cod: PAYMENT_METHOD.COD, paid: PAYMENT_STATUS.PAID },
  );
  res.json({ scope, items: rows.map(r => ({ ...r, totalAmount: Number(r.totalAmount), amountToCollect: Number(r.amountToCollect) })) });
});

type DOrder = { Id: number; OrderNumber: string; OrderStatus: string; OrderType: string | null; PaymentMethod: string; PaymentStatus: string | null; TotalAmount: number; RemainAmount: number | null; AddressId: number | null };

async function loadOrder(dbx: Db, id: number, lock = false) {
  const o = await dbx.one<DOrder>(
    `SELECT Id, OrderNumber, OrderStatus, OrderType, PaymentMethod, PaymentStatus, TotalAmount, RemainAmount, AddressId
     FROM Orders ${lock ? 'WITH (UPDLOCK, HOLDLOCK)' : ''} WHERE Id = @id`,
    { id },
  );
  if (!o || o.OrderType === OFFLINE_ORDER_TYPE) throw notFound('Order not found');
  return o;
}

async function mine(dbx: Db, riderId: number, id: number, lock = false) {
  const o = await loadOrder(dbx, id, lock);
  const history = await historyFor(dbx, id);
  const state = deliveryState(history, o.OrderStatus);
  if (state.riderId !== riderId) throw forbidden('This order is not assigned to you');
  return { o, history, state };
}

deliveryRouter.get('/orders/:id', async (req, res) => {
  const me = deliveryUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const o = await loadOrder(db, id);
  const history = await historyFor(db, id);
  const state = deliveryState(history, o.OrderStatus);
  const isMine = state.riderId === me.employeeId;
  if (!isMine && !(state.riderId === null && READY_FOR_DELIVERY.includes(o.OrderStatus as any))) throw forbidden('This order is not available to you');

  const [items, address] = await Promise.all([
    db.query(
      `SELECT p.ProductName AS name, p.SKU AS sku, p.MainImage AS image, NULLIF(CONCAT_WS(' · ', v.VariantName, v.VariantValue, v.Color, v.Size), '') AS variantLabel, oi.Qty AS qty
       FROM OrderItems oi LEFT JOIN Products p ON p.Id = oi.ProductId LEFT JOIN ProductVariants v ON v.Id = oi.VariantId WHERE oi.OrderId = @id ORDER BY oi.Id`,
      { id },
    ),
    o.AddressId ? db.one(`SELECT FullName, Mobile, HouseNo, FloorNo, Landmark, FullAddress, Latitude, Longitude FROM CustomerAddress WHERE Id = @a`, { a: o.AddressId }) : null,
  ]);
  res.json({
    id: o.Id,
    orderNumber: o.OrderNumber,
    status: o.OrderStatus,
    deliveryStatus: state.status,
    assignedToMe: isMine,
    payment: {
      method: o.PaymentMethod,
      status: o.PaymentStatus,
      amountToCollect: o.PaymentMethod === PAYMENT_METHOD.COD && o.PaymentStatus !== PAYMENT_STATUS.PAID ? Number(o.RemainAmount ?? o.TotalAmount) : 0,
    },
    items,
    // Customer contact only after the rider has accepted the order.
    address: address
      ? {
          houseNo: address.HouseNo, floorNo: address.FloorNo, landmark: address.Landmark, fullAddress: address.FullAddress,
          latitude: address.Latitude ? Number(address.Latitude) : null, longitude: address.Longitude ? Number(address.Longitude) : null,
          customerName: isMine ? address.FullName : null, customerPhone: isMine ? address.Mobile : null,
        }
      : null,
    pickup: await orderWarehouses(db, o.OrderNumber),
    steps: { accepted: isMine, pickedUp: state.pickedUp, outForDelivery: o.OrderStatus === ORDER_STATUS.OUT_FOR_DELIVERY, confirmed: state.confirmed, delivered: o.OrderStatus === ORDER_STATUS.DELIVERED },
  });
});

// ---------------------------------------------------------------------------
// 3. Accept order
// ---------------------------------------------------------------------------
deliveryRouter.post('/orders/:id/accept', async (req, res) => {
  const me = deliveryUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  await withTx(async tx => {
    const o = await loadOrder(tx, id, true); // row lock serialises concurrent accepts
    if (!READY_FOR_DELIVERY.includes(o.OrderStatus as any)) throw conflict('This order is not ready for delivery');
    const state = deliveryState(await historyFor(tx, id), o.OrderStatus);
    if (state.riderId === me.employeeId) return;
    if (state.riderId) throw conflict('Another delivery partner has already accepted this order');
    await addHistory(tx, id, DELIVERY_EVENT.ACCEPTED, { by: me.employeeId });
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// 4. Pickup location
// ---------------------------------------------------------------------------
deliveryRouter.get('/orders/:id/pickup', async (req, res) => {
  const me = deliveryUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const { o } = await mine(db, me.employeeId, id);
  res.json({ orderNumber: o.OrderNumber, warehouses: await orderWarehouses(db, o.OrderNumber) });
});

// ---------------------------------------------------------------------------
// 5. Picked up   6. Out for delivery
// ---------------------------------------------------------------------------
const geo = z.object({ latitude: z.coerce.number().min(-90).max(90).optional(), longitude: z.coerce.number().min(-180).max(180).optional() });

// Shared photo upload for pickup + delivery proof → /uploads/delivery.
const proofDir = path.resolve(env.UPLOAD_DIR, 'delivery');
fs.mkdirSync(proofDir, { recursive: true });
const EXT: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const proofUpload = multer({
  storage: multer.diskStorage({
    destination: proofDir,
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (EXT[file.mimetype] ?? '.jpg')),
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 2 },
  fileFilter: (_req, file, cb) => (EXT[file.mimetype] ? cb(null, true) : cb(badRequest('Only JPEG, PNG or WEBP images are allowed'))),
});
const relUpload = (f?: Express.Multer.File) => (f ? `/uploads/delivery/${f.filename}` : undefined);
const removeFiles = (files: Express.Multer.File[]) => files.forEach(f => fs.promises.unlink(f.path).catch(() => {}));

/** Tell the customer their order is on the move (fire-and-forget; never blocks the rider). */
async function notifyPickedUp(orderId: number) {
  try {
    const row = await db.one<{ orderNumber: string; mobile: string | null }>(
      `SELECT o.OrderNumber AS orderNumber,
              CASE WHEN LOWER(o.OrderByType) = 'customer'
                   THEN (SELECT TOP 1 c.Mobile FROM Customer c WHERE c.Id = o.CustomerId)
                   ELSE (SELECT TOP 1 e.Phone  FROM Employees e WHERE e.Id = o.CustomerId) END AS mobile
       FROM Orders o WHERE o.Id = @id`,
      { id: orderId },
    );
    if (row?.mobile) {
      await sendToMobile(row.mobile, {
        title: 'Order picked up 📦',
        body: `Your order ${row.orderNumber} has been picked up and will be on its way soon.`,
        data: { type: 'order_pickup', orderId: String(orderId) },
      });
    }
  } catch {
    /* non-fatal */
  }
}

// Pickup now requires a photo of the picked-up parcel; the customer is notified on success.
deliveryRouter.post('/orders/:id/picked-up', proofUpload.single('photo'), async (req, res) => {
  const me = deliveryUser(req);
  const file = req.file;
  let stored = false;
  try {
    const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
    const g = parse(geo, req.body ?? {});
    if (!file) throw badRequest('Pickup photo is required');
    await withTx(async tx => {
      const { o, state } = await mine(tx, me.employeeId, id, true);
      if (!READY_FOR_DELIVERY.includes(o.OrderStatus as any)) throw conflict(`Order is ${o.OrderStatus}`);
      if (state.pickedUp) return;
      await addHistory(tx, id, DELIVERY_EVENT.PICKED_UP, {
        by: me.employeeId,
        photo: relUpload(file),
        lat: g.latitude,
        lng: g.longitude,
        at: new Date().toISOString(),
      });
      stored = true;
    });
    if (stored) void notifyPickedUp(id);
    res.json({ ok: true });
  } finally {
    if (file && !stored) removeFiles([file]);
  }
});

deliveryRouter.post('/orders/:id/out-for-delivery', async (req, res) => {
  const me = deliveryUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  await withTx(async tx => {
    const { o, state } = await mine(tx, me.employeeId, id, true);
    if (o.OrderStatus === ORDER_STATUS.OUT_FOR_DELIVERY) return;
    if (!state.pickedUp) throw conflict('Mark the order as picked up first');
    if (!READY_FOR_DELIVERY.includes(o.OrderStatus as any)) throw conflict(`Order is ${o.OrderStatus}`);
    await tx.exec(`UPDATE Orders SET OrderStatus = @s WHERE Id = @id`, { id, s: ORDER_STATUS.OUT_FOR_DELIVERY });
    await addHistory(tx, id, ORDER_STATUS.OUT_FOR_DELIVERY, { by: me.employeeId });
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// 7. Delivery confirmation: photo proof + time + location (no OTP)
// ---------------------------------------------------------------------------
deliveryRouter.post(
  '/orders/:id/confirm',
  proofUpload.fields([{ name: 'photo', maxCount: 1 }, { name: 'signature', maxCount: 1 }]),
  async (req, res) => {
    const me = deliveryUser(req);
    const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const all = Object.values(files).flat();
    try {
      const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
      const b = parse(geo, req.body ?? {});
      const photo = files.photo?.[0];
      if (!photo) throw badRequest('Delivery photo is required');

      await withTx(async tx => {
        const { o, state } = await mine(tx, me.employeeId, id, true);
        if (o.OrderStatus !== ORDER_STATUS.OUT_FOR_DELIVERY) throw conflict('Order must be Out for Delivery');
        if (state.confirmed) throw conflict('Delivery already confirmed');
        await addHistory(tx, id, DELIVERY_EVENT.CONFIRMED, {
          by: me.employeeId,
          photo: relUpload(photo),
          sign: relUpload(files.signature?.[0]),
          lat: b.latitude,
          lng: b.longitude,
          at: new Date().toISOString(),
        });
      });
      res.json({ ok: true });
    } catch (err) {
      removeFiles(all);
      throw err;
    }
  },
);

// ---------------------------------------------------------------------------
// 8. Complete order
// ---------------------------------------------------------------------------
deliveryRouter.post('/orders/:id/complete', async (req, res) => {
  const me = deliveryUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  await withTx(async tx => {
    const { o, state } = await mine(tx, me.employeeId, id, true);
    if (o.OrderStatus === ORDER_STATUS.DELIVERED) return;
    if (!state.confirmed) throw conflict('Confirm delivery with a photo first');
    await tx.exec(
      `UPDATE Orders SET OrderStatus = @delivered,
              PaymentStatus = CASE WHEN PaymentMethod = @cod THEN @paid ELSE PaymentStatus END,
              RemainAmount = CASE WHEN PaymentMethod = @cod THEN 0 ELSE RemainAmount END
       WHERE Id = @id`,
      { id, delivered: ORDER_STATUS.DELIVERED, cod: PAYMENT_METHOD.COD, paid: PAYMENT_STATUS.PAID },
    );
    await addHistory(tx, id, ORDER_STATUS.DELIVERED, { by: me.employeeId, cod: o.PaymentMethod === PAYMENT_METHOD.COD ? Number(o.RemainAmount ?? o.TotalAmount) : 0 });
  });
  res.json({ ok: true, status: ORDER_STATUS.DELIVERED });
});
