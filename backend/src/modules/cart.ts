/**
 * Cart (31–36). Live cart = Cart (UserId = Customer.Id). Every change is mirrored to UserCartTracking for analytics.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Db } from '../db/pool';
import { appUser, requireApp, type AppPrincipal } from '../lib/auth';
import { badRequest, conflict, notFound } from '../lib/errors';
import { publicLine, resolveLines, type LineInput } from '../lib/pricing';
import { bestAutoCoupon, buildBill } from '../lib/bill';
import { CART_CUSTOMER_TYPE, CART_STATUS } from '../config/constants';
import { parse } from '../lib/validate';

export const cartRouter = Router();
cartRouter.use(requireApp);

const MAX_QTY = 999;

export async function cartLines(dbx: Db, customerId: number): Promise<LineInput[]> {
  const rows = await dbx.query<{ Id: number; ProductId: number; ProductVariantId: number | null; Quantity: number }>(
    `SELECT Id, ProductId, ProductVariantId, Quantity FROM Cart WHERE UserId = @cid ORDER BY CreatedDate, Id`,
    { cid: customerId },
  );
  return rows.map(r => ({ cartId: r.Id, productId: r.ProductId, variantId: r.ProductVariantId, qty: r.Quantity }));
}

export async function trackCart(
  dbx: Db,
  req: Request | null,
  customerId: number,
  productId: number,
  variantId: number | null,
  qty: number,
  status: string,
) {
  const updated = await dbx.exec(
    `UPDATE UserCartTracking SET Qty = @qty, CartStatus = @status, UpdatedAt = SYSDATETIME()
     WHERE CustomerId = @cid AND ProductId = @pid AND ISNULL(VariantId, 0) = ISNULL(@vid, 0) AND CartStatus = @inCart`,
    { cid: customerId, pid: productId, vid: variantId, qty, status, inCart: CART_STATUS.IN_CART },
  );
  if (updated === 0 && status === CART_STATUS.IN_CART) {
    await dbx.exec(
      `INSERT INTO UserCartTracking (CustomerId, ProductId, VariantId, Qty, AddedAt, CartStatus, IPAddress, CustomerType)
       VALUES (@cid, @pid, @vid, @qty, SYSDATETIME(), @status, @ip, @ctype)`,
      { cid: customerId, pid: productId, vid: variantId, qty, status, ip: req?.ip ?? null, ctype: CART_CUSTOMER_TYPE },
    );
  }
}

export async function cartView(u: AppPrincipal) {
  const lines = await resolveLines(db, await cartLines(db, u.customerId), u);
  const autoCoupon = await bestAutoCoupon(db, u, lines);
  return {
    items: lines.map(publicLine),
    hasProblems: lines.some(l => l.problem),
    bill: buildBill(lines, autoCoupon),
  };
}

/**
 * Add a product to the cart, or increase its quantity if it's already there. Throws HttpError on any
 * stock / availability problem (same rules as the route). Returns whether a brand-new row was created.
 * Shared by the POST /cart/items route and the AI assistant's add_to_cart tool.
 */
export async function addToCart(req: Request | null, u: AppPrincipal, input: { productId: number; variantId?: number | null; qty: number }) {
  const variantId = input.variantId ?? null;
  const existing = await db.one<{ Id: number; Quantity: number }>(
    `SELECT TOP 1 Id, Quantity FROM Cart WHERE UserId = @cid AND ProductId = @pid AND ISNULL(ProductVariantId, 0) = ISNULL(@vid, 0)`,
    { cid: u.customerId, pid: input.productId, vid: variantId },
  );
  const newQty = Math.min(MAX_QTY, (existing?.Quantity ?? 0) + input.qty);

  const [line] = await resolveLines(db, [{ productId: input.productId, variantId, qty: newQty }], u);
  if (line.problem === 'PRODUCT_UNAVAILABLE' || line.problem === 'VARIANT_UNAVAILABLE') throw notFound('This product is no longer available');
  if (line.problem === 'VARIANT_REQUIRED') throw badRequest('Please select a variant / size');
  if (line.problem === 'NO_PRICE') throw conflict('This product is not available for sale right now');
  if (line.problem === 'OUT_OF_STOCK') throw conflict('Out of stock');
  if (line.problem === 'INSUFFICIENT_STOCK') throw conflict('Requested quantity is not available; reduce the quantity and try again.');

  if (existing) {
    await db.exec(`UPDATE Cart SET Quantity = @q, UpdatedDate = GETDATE() WHERE Id = @id`, { q: newQty, id: existing.Id });
  } else {
    await db.exec(`INSERT INTO Cart (UserId, ProductId, ProductVariantId, Quantity, CreatedDate) VALUES (@cid, @pid, @vid, @q, GETDATE())`, { cid: u.customerId, pid: input.productId, vid: variantId, q: newQty });
  }
  await trackCart(db, req, u.customerId, input.productId, variantId, newQty, CART_STATUS.IN_CART);
  return { created: !existing };
}

/** Change a cart line's quantity (0 removes it). Throws HttpError if the line isn't the user's or stock is short. */
export async function changeCartQty(req: Request | null, u: AppPrincipal, cartId: number, qty: number) {
  const row = await ownedCartRow(u.customerId, cartId);
  if (qty === 0) {
    await db.exec(`DELETE FROM Cart WHERE Id = @id`, { id: row.Id });
    await trackCart(db, req, u.customerId, row.ProductId, row.ProductVariantId, 0, CART_STATUS.REMOVED);
    return;
  }
  if (qty > row.Quantity) {
    const [line] = await resolveLines(db, [{ productId: row.ProductId, variantId: row.ProductVariantId, qty }], u);
    if (line.problem === 'INSUFFICIENT_STOCK' || line.problem === 'OUT_OF_STOCK')
      throw conflict('Requested quantity is not available; reduce the quantity and try again.');
  }
  await db.exec(`UPDATE Cart SET Quantity = @q, UpdatedDate = GETDATE() WHERE Id = @id`, { q: qty, id: row.Id });
  await trackCart(db, req, u.customerId, row.ProductId, row.ProductVariantId, qty, CART_STATUS.IN_CART);
}

/** GET /cart — items, live prices/stock and cart total (36). */
cartRouter.get('/', async (req, res) => {
  res.json(await cartView(appUser(req)));
});

const addBody = z.object({
  productId: z.number().int().positive(),
  variantId: z.number().int().positive().nullish(),
  qty: z.number().int().min(1).max(MAX_QTY).default(1),
});

/** POST /cart/items — add, or increase qty if the same product/variant is already in the cart (32, 31). */
cartRouter.post('/items', async (req, res) => {
  const u = appUser(req);
  const body = parse(addBody, req.body);
  const { created } = await addToCart(req, u, { productId: body.productId, variantId: body.variantId ?? null, qty: body.qty });
  res.status(created ? 201 : 200).json(await cartView(u));
});

const itemParams = z.object({ cartId: z.coerce.number().int().positive() });

async function ownedCartRow(customerId: number, cartId: number) {
  const row = await db.one<{ Id: number; ProductId: number; ProductVariantId: number | null; Quantity: number }>(
    `SELECT Id, ProductId, ProductVariantId, Quantity FROM Cart WHERE Id = @id AND UserId = @cid`,
    { id: cartId, cid: customerId },
  );
  if (!row) throw notFound('Cart item not found');
  return row;
}

/** PATCH /cart/items/:cartId — change quantity (33). qty 0 removes the item. */
cartRouter.patch('/items/:cartId', async (req, res) => {
  const u = appUser(req);
  const { cartId } = parse(itemParams, req.params);
  const { qty } = parse(z.object({ qty: z.number().int().min(0).max(MAX_QTY) }), req.body);
  await changeCartQty(req, u, cartId, qty);
  res.json(await cartView(u));
});

/** DELETE /cart/items/:cartId — remove product (34). */
cartRouter.delete('/items/:cartId', async (req, res) => {
  const u = appUser(req);
  const { cartId } = parse(itemParams, req.params);
  await changeCartQty(req, u, cartId, 0);
  res.json(await cartView(u));
});

/** DELETE /cart — empty the cart. */
cartRouter.delete('/', async (req, res) => {
  const u = appUser(req);
  for (const l of await cartLines(db, u.customerId)) {
    await trackCart(db, req, u.customerId, l.productId, l.variantId ?? null, 0, CART_STATUS.REMOVED);
  }
  await db.exec(`DELETE FROM Cart WHERE UserId = @cid`, { cid: u.customerId });
  res.json(await cartView(u));
});

/** POST /cart/validate — stock validation before checkout (35). */
cartRouter.post('/validate', async (req, res) => {
  const u = appUser(req);
  const lines = await resolveLines(db, await cartLines(db, u.customerId), u);
  res.json({
    ok: lines.length > 0 && !lines.some(l => l.problem),
    empty: lines.length === 0,
    problems: lines.filter(l => l.problem).map(l => ({ cartId: l.cartId, productId: l.productId, variantId: l.variantId, name: l.name, problem: l.problem, requested: l.qty })),
  });
});
