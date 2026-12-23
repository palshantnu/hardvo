/**
 * Checkout (37–40), Payment (41–43), Orders (44–47), Buy Now (19).
 *
 * Orders are written the way the live Admin CRM / website already store them:
 *  - Customer order: OrderByType 'Customer', CustomerId = Customer.Id
 *  - Partner order:  OrderByType 'Employee', CustomerId = Employees.Id
 *  - OrderById = the same owner id (website convention), CreatedBy = 'App | <ownerId>', OrderType = 'Online (App)'
 *  - COD: PaymentMethod 'Cash', PaymentStatus 'Unpaid' → 'Paid' on delivery
 *  - Online: OrderStatus 'Pending' + PaymentStatus 'Pending' until Razorpay is verified, then 'Order Placed' + 'Paid'
 */
import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db, inList, withTx, type Db } from '../db/pool';
import { appUser, requireApp, type AppPrincipal } from '../lib/auth';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../lib/errors';
import { publicLine, resolveLines, type LineInput, type ResolvedLine } from '../lib/pricing';
import { bestAutoCoupon, buildBill, evaluateCoupon, findCouponByCode, type AppliedCoupon, type Bill } from '../lib/bill';
import { reserveStock, releaseStock } from '../lib/stock';
import { addHistory, deliveryState, historyFor, orderOwner, OWNED_BY, publicHistory, tracking } from '../lib/orders';
import { checkoutPayload, createRazorpayOrder, fetchOrderPayments, fetchPayment, toPaise, verifyCheckoutSignature, type RzpPayment } from '../lib/razorpay';
import { phone10Sql } from '../lib/identity';
import { deliveryOtp } from '../lib/otp';
import { cartLines, trackCart } from './cart';
import { addressOut, ADDRESS_COLS } from './account';
import { parse, pageQuery, round2 } from '../lib/validate';
import { razorpayEnabled } from '../config/env';
import { cancelRequest, createRequest, findAppRow, isRequestUser, listRequests, requestDetail, tempTablesReady } from '../lib/tempOrders';
import {
  CANCELLABLE_STATUSES, CART_STATUS, ONLINE_PAYMENT_METHODS, ORDER_CREATED_BY_PREFIX, ORDER_NUMBER_PREFIX, ORDER_STATUS, ORDER_TYPE,
  PAYMENT_METHOD, PAYMENT_STATUS, RAZORPAY_METHOD_LABEL, UNPAID_ORDER_EXPIRY_MINUTES,
} from '../config/constants';

export const ordersRouter = Router();
ordersRouter.use(requireApp);

const buyNowSchema = z.object({
  productId: z.number().int().positive(),
  variantId: z.number().int().positive().nullish(),
  qty: z.number().int().min(1).max(999).default(1),
});

async function ownAddress(dbx: Db, customerId: number, addressId: number) {
  const a = await dbx.one(`SELECT ${ADDRESS_COLS}, CustomerId FROM CustomerAddress WHERE Id = @id AND Status = 1`, { id: addressId });
  if (!a) throw notFound('Delivery address not found');
  if (a.CustomerId !== customerId) throw forbidden();
  return a;
}

export async function priceCheckout(dbx: Db, u: AppPrincipal, inputs: LineInput[], couponCode: string | undefined, tip: number) {
  const lines = await resolveLines(dbx, inputs, u);
  let coupon: AppliedCoupon | null = null;
  let couponError: string | null = null;
  if (couponCode) {
    try {
      coupon = await evaluateCoupon(dbx, await findCouponByCode(dbx, couponCode), u, lines);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      couponError = e.message;
    }
  } else {
    coupon = await bestAutoCoupon(dbx, u, lines);
  }
  return { lines, coupon, couponError, bill: buildBill(lines, coupon, tip) };
}

export const problemsOf = (lines: ResolvedLine[]) =>
  lines.filter(l => l.problem).map(l => ({ productId: l.productId, variantId: l.variantId, name: l.name, problem: l.problem, requested: l.qty }));

const isOnlineMethod = (m: string | null) => !!m && ONLINE_PAYMENT_METHODS.includes(m);
const awaitingPayment = (o: { OrderStatus: string | null; PaymentStatus: string | null; PaymentMethod: string | null; OrderType: string | null }) =>
  o.OrderType === ORDER_TYPE && o.OrderStatus === ORDER_STATUS.PENDING_PAYMENT && isOnlineMethod(o.PaymentMethod) && o.PaymentStatus !== PAYMENT_STATUS.PAID;

// ---------------------------------------------------------------------------
// POST /checkout/summary — price summary + price & stock verification (39, 40)
// ---------------------------------------------------------------------------
const summaryBody = z.object({
  addressId: z.number().int().positive().optional(),
  couponCode: z.string().trim().max(50).optional(),
  buyNow: buyNowSchema.optional(),
  deliveryTip: z.number().min(0).max(1000).default(0),
});

ordersRouter.post('/checkout/summary', async (req, res) => {
  const u = appUser(req);
  if (await isRequestUser(u.mobile)) throw forbidden('Your account places requests — HARDVO prices and confirms them.');
  const b = parse(summaryBody, req.body);
  const inputs = b.buyNow ? [{ ...b.buyNow, variantId: b.buyNow.variantId ?? null }] : await cartLines(db, u.customerId);
  const { lines, coupon, couponError, bill } = await priceCheckout(db, u, inputs, b.couponCode, b.deliveryTip);
  const address = b.addressId ? addressOut(await ownAddress(db, u.customerId, b.addressId)) : null;
  const problems = problemsOf(lines);
  res.json({
    items: lines.map(publicLine),
    bill,
    coupon,
    couponError,
    address,
    problems,
    canPlaceOrder: lines.length > 0 && problems.length === 0 && !!address,
    paymentMethods: [{ id: 'COD', name: 'Cash on delivery' }, ...(razorpayEnabled ? [{ id: 'ONLINE', name: 'Pay online (UPI / Card / Netbanking)' }] : [])],
  });
});

// ---------------------------------------------------------------------------
// POST /orders — place order (contact details 38, verification 40, gateway order 41)
// ---------------------------------------------------------------------------
const placeBody = z.object({
  addressId: z.number().int().positive(),
  paymentMethod: z.enum(['COD', 'ONLINE']),
  couponCode: z.string().trim().max(50).optional(),
  buyNow: buyNowSchema.optional(),
  contactName: z.string().trim().max(200).optional(),
  contactPhone: z.string().trim().regex(/^[0-9+\-\s]{10,20}$/).optional(),
  note: z.string().trim().max(1000).optional(),
  deliveryTip: z.number().min(0).max(1000).default(0),
  /** Total the user saw. If the server total differs, the order is rejected with PRICE_CHANGED. */
  expectedTotal: z.number().min(0).optional(),
});

/** HVO + yyyyMMddHHmmss + 4 random digits (21 chars, same shape as the website's order numbers). */
async function newOrderNumber(dbx: Db) {
  for (let i = 0; i < 5; i++) {
    const d = new Date();
    const p2 = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    const n = `${ORDER_NUMBER_PREFIX}${stamp}${crypto.randomInt(1000, 10000)}`;
    const exists = await dbx.one(`SELECT TOP 1 Id FROM Orders WHERE OrderNumber = @n`, { n });
    if (!exists) return n;
  }
  throw new Error('Could not allocate an order number');
}

ordersRouter.post('/orders', async (req, res) => {
  const u = appUser(req);
  if (await isRequestUser(u.mobile)) throw forbidden('Your account places requests, not paid orders. Please use "Place request".');
  const owner = orderOwner(u);
  const b = parse(placeBody, req.body);
  await ownAddress(db, u.customerId, b.addressId);

  const inputs = b.buyNow ? [{ ...b.buyNow, variantId: b.buyNow.variantId ?? null }] : await cartLines(db, u.customerId);
  if (inputs.length === 0) throw badRequest('Your cart is empty');

  const priced = await priceCheckout(db, u, inputs, b.couponCode, b.deliveryTip);
  const problems = problemsOf(priced.lines);
  if (problems.length) throw conflict('Some items are unavailable or out of stock', { problems });
  if (priced.couponError) throw badRequest(priced.couponError, { couponCode: b.couponCode });
  if (b.expectedTotal !== undefined && Math.abs(b.expectedTotal - priced.bill.toPay) >= 0.01)
    throw new HttpError(409, 'PRICE_CHANGED', 'Prices have changed. Please review your order.', { bill: priced.bill });

  const orderNumber = await newOrderNumber(db);
  const online = b.paymentMethod === 'ONLINE';
  // Gateway order first: if the DB transaction then fails, an unpaid Razorpay order is harmless.
  const rzp = online ? await createRazorpayOrder(priced.bill.toPay, orderNumber, { orderNumber }) : null;

  const status = online ? ORDER_STATUS.PENDING_PAYMENT : ORDER_STATUS.PLACED;
  const paymentStatus = online ? PAYMENT_STATUS.PENDING : PAYMENT_STATUS.UNPAID;
  const paymentMethod = online ? PAYMENT_METHOD.ONLINE : PAYMENT_METHOD.COD;

  const created = await withTx(async tx => {
    // Re-price inside the transaction so the stored amounts are exactly what was verified.
    const again = await priceCheckout(tx, u, inputs, b.couponCode, b.deliveryTip);
    if (problemsOf(again.lines).length) throw conflict('Some items just went out of stock', { problems: problemsOf(again.lines) });
    if (Math.abs(again.bill.toPay - priced.bill.toPay) >= 0.01)
      throw new HttpError(409, 'PRICE_CHANGED', 'Prices have changed. Please review your order.', { bill: again.bill });
    const { lines, bill, coupon } = again;

    await reserveStock(tx, orderNumber, lines.map(l => ({ productId: l.productId, variantId: l.variantId, qty: l.qty, unitPrice: l.price ?? 0, name: l.name })));

    const contact = [b.contactName, b.contactPhone].filter(Boolean).join(', ');
    const order = await tx.one<{ Id: number }>(
      `INSERT INTO Orders (OrderNumber, CustomerId, TotalAmount, PaymentMethod, OrderStatus, OrderDate, AddressId, PlatformFee, GSTAmount,
                           DeliveryCharge, DiscountAmount, OrderByType, OrderById, Subtotal, CreatedBy, CouponId, CouponCode, CouponDiscount,
                           OrderType, specialnoteseller, DeliveryTip, DonationAmount, PaymentStatus, TransactionId, Comment, RemainAmount)
       VALUES (@num, @ownerId, @total, @pm, @status, GETDATE(), @addr, 0, @gst, @delivery, @discount, @ownerType, @ownerId, @subtotal, @createdBy,
               @couponId, @couponCode, @couponDiscount, @orderType, @note, @tip, 0, @payStatus, @txn, @comment, @remain);
       SELECT CAST(SCOPE_IDENTITY() AS int) AS Id;`,
      {
        num: orderNumber,
        ...owner,
        total: bill.toPay,
        pm: paymentMethod,
        status,
        addr: b.addressId,
        gst: bill.gstIncluded,
        delivery: bill.deliveryCharge,
        discount: bill.productDiscount,
        subtotal: bill.itemTotal,
        createdBy: `${ORDER_CREATED_BY_PREFIX} | ${owner.ownerId}`,
        couponId: coupon?.id ?? null,
        couponCode: coupon?.code ?? null,
        couponDiscount: bill.couponDiscount,
        orderType: ORDER_TYPE,
        note: b.note ?? null,
        tip: bill.deliveryTip,
        payStatus: paymentStatus,
        txn: rzp?.id ?? null,
        comment: contact ? `Contact: ${contact}` : null,
        remain: bill.toPay,
      },
    );
    const orderId = order!.Id;

    for (const l of lines) {
      await tx.exec(
        `INSERT INTO OrderItems (OrderId, ProductId, VariantId, Qty, Price, Total, DiscountAmount, ReturnedQty)
         VALUES (@oid, @pid, @vid, @qty, @price, @total, @disc, 0)`,
        { oid: orderId, pid: l.productId, vid: l.variantId, qty: l.qty, price: l.price ?? 0, total: l.lineTotal, disc: round2(Math.max(0, l.lineMrp - l.lineTotal)) },
      );
    }

    await addHistory(tx, orderId, status, online ? 'Awaiting online payment' : 'Cash on delivery');
    if (!online && coupon) await recordCouponUsage(tx, orderId, u.customerId);

    if (!b.buyNow) {
      for (const l of lines) {
        if (l.cartId) await tx.exec(`DELETE FROM Cart WHERE Id = @id AND UserId = @cid`, { id: l.cartId, cid: u.customerId });
        await trackCart(tx, req, u.customerId, l.productId, l.variantId, l.qty, CART_STATUS.ORDERED);
      }
    }
    return { orderId, bill };
  });

  res.status(201).json({
    order: { id: created.orderId, orderNumber, status, paymentMethod, paymentStatus, totalAmount: created.bill.toPay },
    bill: created.bill,
    payment: rzp ? checkoutPayload(rzp) : null,
  });
});

// ---------------------------------------------------------------------------
// Request orders (non-customer roles) — no price, no payment. HARDVO prices & confirms them (TempOrders).
// ---------------------------------------------------------------------------
const requestBody = z.object({
  addressId: z.number().int().positive().optional(),
  contactName: z.string().trim().max(200).optional(),
  contactPhone: z.string().trim().regex(/^[0-9+\-\s]{10,20}$/).optional(),
  note: z.string().trim().max(1000).optional(),
});

ordersRouter.post('/orders/request', async (req, res) => {
  const u = appUser(req);
  const appRow = await findAppRow(db, u.mobile);
  if (!appRow) throw forbidden('Request orders are for partner / AoA-RWA / contractor accounts.');
  if (!(await tempTablesReady())) throw badRequest('Request orders are not enabled yet. Please try again shortly.');
  const b = parse(requestBody, req.body);
  if (b.addressId) await ownAddress(db, u.customerId, b.addressId);
  const inputs = await cartLines(db, u.customerId);
  if (inputs.length === 0) throw badRequest('Your cart is empty');
  const created = await createRequest({
    mobile: u.mobile,
    customerId: u.customerId,
    employeeId: appRow.employeeId,
    addressId: b.addressId ?? null,
    contactName: b.contactName ?? null,
    contactPhone: b.contactPhone ?? null,
    note: b.note ?? null,
    items: inputs.map(i => ({ productId: i.productId, variantId: i.variantId ?? null, qty: i.qty })),
  });
  await db.exec(`DELETE FROM Cart WHERE UserId = @cid`, { cid: u.customerId });
  res.status(201).json({ request: { id: created.id, requestNumber: created.requestNumber, status: 'Order Placed' } });
});

ordersRouter.get('/orders/request/:id', async (req, res) => {
  const u = appUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const r = await requestDetail(u.mobile, id);
  if (!r) throw notFound('Request not found');
  res.json(r);
});

ordersRouter.post('/orders/request/:id/cancel', async (req, res) => {
  const u = appUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const ok = await cancelRequest(u.mobile, id);
  if (!ok) throw conflict('This request can no longer be cancelled');
  res.json({ ok: true, status: 'Cancelled' });
});

/**
 * CouponUsage.UserId → Customer.Id (live data). For partner orders (CustomerId = Employees.Id) the partner's
 * Customer row is found by phone when `customerId` isn't known (e.g. from the background job).
 */
async function recordCouponUsage(tx: Db, orderId: number, customerId?: number) {
  await tx.exec(
    `INSERT INTO CouponUsage (CouponId, UserId, OrderId, CouponCode, DiscountAmount, UsedOn)
     SELECT o.CouponId,
            COALESCE(@cid, CASE WHEN LOWER(o.OrderByType) = 'customer' THEN o.CustomerId ELSE
              (SELECT TOP 1 c.Id FROM Customer c JOIN Employees e ON ${phone10Sql('e.Phone')} = ${phone10Sql('c.Mobile')} WHERE e.Id = o.CustomerId ORDER BY c.Id) END),
            o.Id, o.CouponCode, o.CouponDiscount, GETDATE()
     FROM Orders o
     WHERE o.Id = @id AND o.CouponId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM CouponUsage WHERE OrderId = @id)`,
    { id: orderId, cid: customerId ?? null },
  );
}

// ---------------------------------------------------------------------------
// Payments (41–43)
// ---------------------------------------------------------------------------
type OrderRow = {
  Id: number; OrderNumber: string; TotalAmount: number; PaymentMethod: string | null; PaymentStatus: string | null;
  OrderStatus: string | null; OrderType: string | null; TransactionId: string | null;
};

/** Loads an order only if it belongs to this user (CustomerId + OrderByType). */
async function ownOrder(dbx: Db, u: AppPrincipal, orderId: number): Promise<OrderRow> {
  const o = await dbx.one<OrderRow>(
    `SELECT Id, OrderNumber, TotalAmount, PaymentMethod, PaymentStatus, OrderStatus, OrderType, TransactionId
     FROM Orders WHERE Id = @id AND ${OWNED_BY()}`,
    { id: orderId, ...orderOwner(u) },
  );
  if (!o) throw notFound('Order not found');
  return o;
}

/** Marks an online order paid. Returns 'paid' | 'already' | 'refund' (payment arrived after the order was cancelled). */
export async function markPaid(orderId: number, payment: { id: string; method?: string }): Promise<'paid' | 'already' | 'refund'> {
  const methodLabel = RAZORPAY_METHOD_LABEL[payment.method ?? ''] ?? PAYMENT_METHOD.ONLINE;
  return withTx(async tx => {
    const o = await tx.one<{ OrderStatus: string; PaymentStatus: string }>(
      `SELECT OrderStatus, PaymentStatus FROM Orders WITH (UPDLOCK, HOLDLOCK) WHERE Id = @id`,
      { id: orderId },
    );
    if (!o) throw notFound('Order not found');
    if (o.PaymentStatus === PAYMENT_STATUS.PAID) return 'already';
    if (o.OrderStatus === ORDER_STATUS.CANCELLED) {
      await tx.exec(`UPDATE Orders SET PaymentStatus = @ps, TransactionId = @pid, PaymentMethod = @pm WHERE Id = @id`, {
        id: orderId, ps: PAYMENT_STATUS.REFUND_PENDING, pid: payment.id, pm: methodLabel,
      });
      await addHistory(tx, orderId, 'Payment received after cancellation', 'Refund pending');
      return 'refund';
    }
    await tx.exec(
      `UPDATE Orders SET PaymentStatus = @paid, TransactionId = @pid, PaymentMethod = @pm, RemainAmount = 0,
              OrderStatus = CASE WHEN OrderStatus = @pending THEN @placed ELSE OrderStatus END
       WHERE Id = @id`,
      { id: orderId, paid: PAYMENT_STATUS.PAID, pid: payment.id, pm: methodLabel, pending: ORDER_STATUS.PENDING_PAYMENT, placed: ORDER_STATUS.PLACED },
    );
    await addHistory(tx, orderId, ORDER_STATUS.PLACED, 'Online payment verified');
    await recordCouponUsage(tx, orderId);
    return 'paid';
  });
}

const goodPayment = (p: RzpPayment, rzpOrderId: string, amount: number) =>
  p.order_id === rzpOrderId && p.amount === toPaise(amount) && (p.status === 'captured' || p.status === 'authorized');

ordersRouter.post('/payments/razorpay/verify', async (req, res) => {
  const u = appUser(req);
  const b = parse(
    z.object({
      orderId: z.number().int().positive(),
      razorpayOrderId: z.string().min(5),
      razorpayPaymentId: z.string().min(5),
      razorpaySignature: z.string().min(10),
    }),
    req.body,
  );
  const o = await ownOrder(db, u, b.orderId);
  if (o.PaymentStatus === PAYMENT_STATUS.PAID) return res.json({ ok: true, status: o.OrderStatus, paymentStatus: o.PaymentStatus });
  if (o.TransactionId !== b.razorpayOrderId) throw badRequest('Payment does not belong to this order');
  if (!verifyCheckoutSignature(b.razorpayOrderId, b.razorpayPaymentId, b.razorpaySignature)) throw badRequest('Payment verification failed');

  const payment = await fetchPayment(b.razorpayPaymentId);
  if (!goodPayment(payment, b.razorpayOrderId, Number(o.TotalAmount))) throw badRequest('Payment not completed');

  const result = await markPaid(o.Id, payment);
  if (result === 'refund') throw conflict('This order was cancelled before payment completed. Your payment will be refunded.');
  res.json({ ok: true, orderId: o.Id, orderNumber: o.OrderNumber, status: ORDER_STATUS.PLACED, paymentStatus: PAYMENT_STATUS.PAID });
});

ordersRouter.post('/payments/failure', async (req, res) => {
  const u = appUser(req);
  const b = parse(
    z.object({
      orderId: z.number().int().positive(),
      razorpayOrderId: z.string().optional(),
      razorpayPaymentId: z.string().optional(),
      reason: z.string().max(1000).optional(),
    }),
    req.body,
  );
  const o = await ownOrder(db, u, b.orderId);
  if (o.PaymentStatus === PAYMENT_STATUS.PAID) return res.json({ ok: true, paid: true });
  if (!awaitingPayment(o)) throw conflict('This order is not awaiting online payment');

  await withTx(async tx => {
    const items = await tx.query<{ ProductId: number; VariantId: number | null; Qty: number; Total: number }>(
      `SELECT ProductId, VariantId, Qty, Total FROM OrderItems WHERE OrderId = @id`,
      { id: o.Id },
    );
    for (const it of items) {
      await tx.exec(
        `INSERT INTO FailedPayments (CustomerId, OrderNumber, ProductId, VariantId, Qty, Amount, PaymentMethod, TransactionId, FailureReason,
                                     FailureStatus, CreatedAt, GatewayOrderId)
         VALUES (@cid, @num, @pid, @vid, @qty, @amt, @pm, @txn, @reason, 'Failed', SYSDATETIME(), @gw)`,
        {
          cid: u.customerId, num: o.OrderNumber, pid: it.ProductId, vid: it.VariantId, qty: it.Qty, amt: it.Total, pm: o.PaymentMethod,
          txn: b.razorpayPaymentId ?? null, reason: b.reason ?? 'Payment failed or cancelled', gw: b.razorpayOrderId ?? o.TransactionId,
        },
      );
    }
    await tx.exec(`UPDATE Orders SET PaymentStatus = @failed WHERE Id = @id AND PaymentStatus <> @paid`, {
      id: o.Id, failed: PAYMENT_STATUS.FAILED, paid: PAYMENT_STATUS.PAID,
    });
    await addHistory(tx, o.Id, 'Payment Failed', b.reason ?? null);
  });
  res.json({ ok: true, canRetry: true, retryWithinMinutes: UNPAID_ORDER_EXPIRY_MINUTES });
});

ordersRouter.post('/payments/retry', async (req, res) => {
  const u = appUser(req);
  const { orderId } = parse(z.object({ orderId: z.number().int().positive() }), req.body);
  const o = await ownOrder(db, u, orderId);
  if (o.PaymentStatus === PAYMENT_STATUS.PAID) throw conflict('This order is already paid');
  if (!awaitingPayment(o)) throw conflict('This order can no longer be paid online');
  const rzp = await createRazorpayOrder(Number(o.TotalAmount), `${o.OrderNumber}-${Date.now().toString(36)}`, { orderNumber: o.OrderNumber });
  await db.exec(`UPDATE Orders SET TransactionId = @txn, PaymentStatus = @pending WHERE Id = @id AND PaymentStatus <> @paid`, {
    id: o.Id, txn: rzp.id, pending: PAYMENT_STATUS.PENDING, paid: PAYMENT_STATUS.PAID,
  });
  res.json({ orderId: o.Id, payment: checkoutPayload(rzp) });
});

// ---------------------------------------------------------------------------
// Orders (44–47) — includes the user's earlier CRM / website orders (same owner columns)
// ---------------------------------------------------------------------------
ordersRouter.get('/orders', async (req, res) => {
  const u = appUser(req);
  const { page, pageSize } = parse(pageQuery, req.query);
  const rows = await db.query(
    `SELECT o.Id AS id, o.OrderNumber AS orderNumber, o.OrderDate AS date, o.TotalAmount AS totalAmount, o.OrderStatus AS status,
            o.PaymentStatus AS paymentStatus, o.PaymentMethod AS paymentMethod, o.OrderType AS orderType,
            ISNULL(o.DiscountAmount, 0) AS productDiscount, ISNULL(o.CouponDiscount, 0) AS couponDiscount, ISNULL(o.DeliveryCharge, 0) AS deliveryCharge,
            (SELECT COUNT(*) FROM OrderItems oi WHERE oi.OrderId = o.Id) AS itemCount,
            (SELECT TOP 1 p.MainImage FROM OrderItems oi JOIN Products p ON p.Id = oi.ProductId WHERE oi.OrderId = o.Id ORDER BY oi.Id) AS image,
            COUNT(*) OVER () AS total
     FROM Orders o WHERE ${OWNED_BY('o.')}
     ORDER BY o.OrderDate DESC, o.Id DESC OFFSET @off ROWS FETCH NEXT @ps ROWS ONLY`,
    { ...orderOwner(u), off: (page - 1) * pageSize, ps: pageSize },
  );
  // Item lines for all orders on this page in one query (the Orders screen shows thumbnails per order).
  const lineParams: Record<string, unknown> = {};
  const lines = rows.length
    ? await db.query<{ orderId: number; productId: number; variantId: number | null; name: string; image: string | null; qty: number; price: number }>(
        `SELECT oi.OrderId AS orderId, oi.ProductId AS productId, oi.VariantId AS variantId, p.ProductName AS name,
                p.MainImage AS image, oi.Qty AS qty, oi.Price AS price
         FROM OrderItems oi LEFT JOIN Products p ON p.Id = oi.ProductId
         WHERE oi.OrderId IN (${inList('o', rows.map(r => r.id), lineParams)}) ORDER BY oi.Id`,
        lineParams,
      )
    : [];
  // Non-customer roles: their open "request" orders (no price) show first, above any confirmed orders.
  const reqItems = page === 1 ? await listRequests(u.mobile) : [];
  res.json({
    page,
    pageSize,
    total: (rows[0]?.total ?? 0) + reqItems.length,
    items: [
      ...reqItems,
      ...rows.map(({ total, ...r }) => ({
        ...r,
        totalAmount: Number(r.totalAmount),
        productDiscount: Number(r.productDiscount),
        couponDiscount: Number(r.couponDiscount),
        deliveryCharge: Number(r.deliveryCharge),
        lines: lines.filter(l => l.orderId === r.id).map(({ orderId, ...l }) => ({ ...l, price: Number(l.price) })),
      })),
    ],
  });
});

ordersRouter.get('/orders/:id', async (req, res) => {
  const u = appUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const o = await db.one(
    `SELECT Id, OrderNumber, OrderDate, OrderStatus, PaymentStatus, PaymentMethod, OrderType, TotalAmount, Subtotal, DiscountAmount,
            CouponCode, CouponDiscount, DeliveryCharge, DeliveryTip, GSTAmount, PlatformFee, RemainAmount, AddressId, Comment, specialnoteseller
     FROM Orders WHERE Id = @id AND ${OWNED_BY()}`,
    { id, ...orderOwner(u) },
  );
  if (!o) throw notFound('Order not found');

  const [items, address, history] = await Promise.all([
    db.query(
      `SELECT oi.Id AS id, oi.ProductId AS productId, oi.VariantId AS variantId, p.ProductName AS name, p.MainImage AS image, p.SKU AS sku,
              NULLIF(CONCAT_WS(' · ', v.VariantName, v.VariantValue, v.Color, v.Size), '') AS variantLabel,
              oi.Qty AS qty, oi.Price AS price, oi.Total AS total, oi.ReturnedQty AS returnedQty
       FROM OrderItems oi LEFT JOIN Products p ON p.Id = oi.ProductId LEFT JOIN ProductVariants v ON v.Id = oi.VariantId
       WHERE oi.OrderId = @id ORDER BY oi.Id`,
      { id },
    ),
    // Only addresses that belong to this user's Customer row (partner CRM orders have no app address).
    o.AddressId ? db.one(`SELECT ${ADDRESS_COLS} FROM CustomerAddress WHERE Id = @a AND CustomerId = @cid`, { a: o.AddressId, cid: u.customerId }) : null,
    historyFor(db, id),
  ]);
  const delivery = deliveryState(history, o.OrderStatus);
  const waiting = awaitingPayment(o);

  res.json({
    id: o.Id,
    orderNumber: o.OrderNumber,
    date: o.OrderDate,
    status: o.OrderStatus,
    orderType: o.OrderType,
    payment: { method: o.PaymentMethod, status: o.PaymentStatus, amountDue: o.PaymentStatus === PAYMENT_STATUS.PAID ? 0 : Number(o.RemainAmount ?? o.TotalAmount ?? 0) },
    delivery: {
      status: delivery.status,
      // Customer shares this with the rider at handover (DeliveryApp module 7).
      otp: o.OrderType === ORDER_TYPE && (o.OrderStatus === ORDER_STATUS.OUT_FOR_DELIVERY || delivery.pickedUp) && o.OrderStatus !== ORDER_STATUS.DELIVERED
        ? deliveryOtp(o.OrderNumber)
        : null,
    },
    items: items.map(i => ({ ...i, price: Number(i.price), total: Number(i.total) })),
    bill: {
      itemTotal: Number(o.Subtotal ?? 0),
      productDiscount: Number(o.DiscountAmount ?? 0),
      couponCode: o.CouponCode,
      couponDiscount: Number(o.CouponDiscount ?? 0),
      deliveryCharge: Number(o.DeliveryCharge ?? 0),
      deliveryTip: Number(o.DeliveryTip ?? 0),
      platformFee: Number(o.PlatformFee ?? 0),
      gstIncluded: Number(o.GSTAmount ?? 0),
      total: Number(o.TotalAmount ?? 0),
    },
    address: addressOut(address),
    contact: o.Comment,
    note: o.specialnoteseller,
    tracking: tracking(o.OrderStatus, history, waiting),
    history: publicHistory(history),
    canCancel: o.OrderType === ORDER_TYPE && CANCELLABLE_STATUSES.includes(o.OrderStatus),
    canRetryPayment: waiting,
  });
});

ordersRouter.get('/orders/:id/tracking', async (req, res) => {
  const u = appUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const o = await ownOrder(db, u, id);
  const history = await historyFor(db, id);
  res.json({ orderNumber: o.OrderNumber, ...tracking(o.OrderStatus, history, awaitingPayment(o)), delivery: deliveryState(history, o.OrderStatus).status });
});

ordersRouter.post('/orders/:id/cancel', async (req, res) => {
  const u = appUser(req);
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().max(400).optional() }), req.body ?? {});
  const o = await ownOrder(db, u, id);
  if (o.OrderType !== ORDER_TYPE) throw conflict('Store / website orders can be cancelled by HARDVO support only');
  await cancelOrder(o.Id, o.OrderNumber, `Cancelled by customer${reason ? `: ${reason}` : ''}`, CANCELLABLE_STATUSES);
  res.json({ ok: true, status: ORDER_STATUS.CANCELLED });
});

export async function cancelOrder(orderId: number, orderNumber: string, remark: string, allowedFrom: string[]) {
  await withTx(async tx => {
    const params: Record<string, unknown> = {
      id: orderId, cancelled: ORDER_STATUS.CANCELLED, paid: PAYMENT_STATUS.PAID, refund: PAYMENT_STATUS.REFUND_PENDING, payCancelled: PAYMENT_STATUS.CANCELLED,
      appType: ORDER_TYPE,
    };
    allowedFrom.forEach((s, i) => (params[`s${i}`] = s));
    const n = await tx.exec(
      `UPDATE Orders SET OrderStatus = @cancelled,
              PaymentStatus = CASE WHEN PaymentStatus = @paid THEN @refund ELSE @payCancelled END
       WHERE Id = @id AND OrderType = @appType AND OrderStatus IN (${allowedFrom.map((_, i) => `@s${i}`).join(',')})`,
      params,
    );
    if (n === 0) throw conflict('This order can no longer be cancelled');
    await releaseStock(tx, orderId, orderNumber);
    await addHistory(tx, orderId, ORDER_STATUS.CANCELLED, remark);
  });
}

/**
 * Background job: unpaid online APP orders older than UNPAID_ORDER_EXPIRY_MINUTES.
 * Razorpay is asked first — a captured payment marks the order paid instead of cancelling it.
 * CRM 'Pending' orders (OrderType 'Offline') are never touched.
 */
export async function expireUnpaidOrders() {
  const stale = await db.query<{ Id: number; OrderNumber: string; TransactionId: string | null; TotalAmount: number }>(
    `SELECT TOP 50 Id, OrderNumber, TransactionId, TotalAmount FROM Orders
     WHERE OrderType = @appType AND OrderStatus = @pending AND PaymentMethod = @online AND ISNULL(PaymentStatus, '') <> @paid
       AND OrderDate < DATEADD(MINUTE, -@mins, GETDATE())
     ORDER BY OrderDate`,
    { appType: ORDER_TYPE, pending: ORDER_STATUS.PENDING_PAYMENT, online: PAYMENT_METHOD.ONLINE, paid: PAYMENT_STATUS.PAID, mins: UNPAID_ORDER_EXPIRY_MINUTES },
  );
  for (const o of stale) {
    try {
      if (razorpayEnabled && o.TransactionId?.startsWith('order_')) {
        const payments = await fetchOrderPayments(o.TransactionId);
        const ok = payments.find(p => goodPayment(p, o.TransactionId!, Number(o.TotalAmount)));
        if (ok) {
          await markPaid(o.Id, ok);
          continue;
        }
      }
      await cancelOrder(o.Id, o.OrderNumber, 'Payment not completed in time', [ORDER_STATUS.PENDING_PAYMENT]);
    } catch (err) {
      console.error(`[expireUnpaidOrders] order ${o.Id}:`, (err as Error).message);
    }
  }
}
