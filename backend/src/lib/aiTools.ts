/**
 * AI assistant tool layer — the ONLY actions the model can take. Every tool calls the same
 * backend logic the normal app uses (no AI-written SQL). Identity comes from the verified session
 * (ctx.u), never from model arguments, so the model cannot touch another user's cart or orders.
 *
 * Shared by the chat endpoint and (Phase 2) the live call.
 */
import type { Request } from 'express';
import { db } from '../db/pool';
import type { AppPrincipal } from './auth';
import { listProducts } from './productQuery';
import {
  computePrice, inventoryStock, isAvailable, loadPartnerPrices, variantLabel,
  PRODUCT_PRICE_COLS, VARIANT_COLS, type ProductRow, type ResolvedLine, type VariantRow,
} from './pricing';
import { htmlToText } from './text';
import { orderOwner, OWNED_BY, historyFor, tracking, deliveryState } from './orders';
import { listRequests } from './tempOrders';
import { cartView, addToCart, changeCartQty, cartLines } from '../modules/cart';
import { priceCheckout, problemsOf } from '../modules/orders';
import type { FunctionDeclaration } from './gemini';

export type ToolCtx = {
  /** Verified session principal, or undefined for a guest. */
  u?: AppPrincipal;
  /** For cart analytics (IP); null when there is no HTTP request (live call). */
  req: Request | null;
  /** False for request-mode (non-customer) users, who never see prices and place request orders. */
  showPrices: boolean;
};

const LOGIN = { error: 'login_required', message: 'Ask the customer to log in to use the cart or orders.' } as const;
const int = (v: unknown): number | null => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.trunc(Number(v)) : null);
const num = (v: unknown): number | undefined => (v === undefined || v === null || !Number.isFinite(Number(v)) ? undefined : Number(v));

function compactCard(c: any, ctx: ToolCtx) {
  return {
    id: c.id,
    name: c.name,
    brand: c.brand?.name ?? null,
    image: c.image ?? null,
    hasVariants: c.hasVariants,
    inStock: c.inStock,
    ...(ctx.showPrices ? { price: c.price, mrp: c.mrp, priceOnRequest: c.price === null } : { priceShown: false }),
  };
}

function compactLine(l: ResolvedLine, ctx: ToolCtx) {
  return {
    cartId: l.cartId,
    productId: l.productId,
    variantId: l.variantId,
    name: l.name,
    variant: l.variantLabel,
    qty: l.qty,
    inStock: l.inStock,
    problem: l.problem ?? null,
    ...(ctx.showPrices ? { price: l.price, lineTotal: l.lineTotal } : {}),
  };
}

function maskCart(v: Awaited<ReturnType<typeof cartView>>, ctx: ToolCtx) {
  const items = v.items.map((l: any) => compactLine(l, ctx));
  return ctx.showPrices
    ? { items, bill: v.bill, hasProblems: v.hasProblems }
    : { items, hasProblems: v.hasProblems, note: 'This account places requests; HARDVO prices and confirms them — no prices shown.' };
}

// ---------------------------------------------------------------------------
// Tool handlers
// ---------------------------------------------------------------------------
async function searchProducts(args: Record<string, any>, ctx: ToolCtx) {
  const query = String(args.query ?? '').trim();
  if (!query) return { error: 'empty_query', message: 'No search term was given.' };
  const r = await listProducts(db, { q: query, maxPrice: num(args.max_price), pageSize: 8, sort: 'relevance' }, ctx.u);
  return { count: r.total, products: r.items.map(c => compactCard(c, ctx)) };
}

async function getProduct(args: Record<string, any>, ctx: ToolCtx) {
  const id = int(args.productId);
  if (!id) return { error: 'bad_id', message: 'productId is required.' };
  const p = await db.one<ProductRow & { ShortDescription: string | null; VariantCount: number }>(
    `SELECT ${PRODUCT_PRICE_COLS}, p.ShortDescription,
            (SELECT COUNT(*) FROM ProductVariants v WHERE v.ProductId = p.Id AND ISNULL(v.Status, 1) = 1) AS VariantCount,
            (SELECT MIN(COALESCE(NULLIF(v.OfferPrice, 0), v.Price)) FROM ProductVariants v WHERE v.ProductId = p.Id AND ISNULL(v.Status, 1) = 1) AS MinVariantPrice
     FROM Products p LEFT JOIN Brands b ON b.Id = p.BrandId WHERE p.Id = @id AND ISNULL(p.Status, 1) = 1`,
    { id },
  );
  if (!p) return { error: 'not_found', message: 'Product not found.' };
  const epp = await loadPartnerPrices(db, ctx.u, [id]);
  const price = computePrice(p, null, ctx.u, epp);
  const hasVariants = Number(p.VariantCount ?? 0) > 0;
  const stock = hasVariants ? null : (await inventoryStock(db, [id])).get(id) ?? null;
  const vrows = hasVariants ? await db.query<VariantRow>(`SELECT ${VARIANT_COLS} FROM ProductVariants v WHERE v.ProductId = @id AND ISNULL(v.Status, 1) = 1 ORDER BY v.Id`, { id }) : [];
  const variants = vrows.map(v => {
    const vp = computePrice(p, v, ctx.u, epp);
    return {
      variantId: v.Id,
      label: variantLabel(v),
      inStock: Number(v.Quantity ?? 0) > 0,
      ...(ctx.showPrices ? { price: vp.price, mrp: vp.mrp, priceOnRequest: vp.price === null } : {}),
    };
  });
  return {
    id: p.Id,
    name: p.ProductName,
    brand: p.BrandName ?? null,
    sku: p.SKU ?? null,
    image: p.MainImage ?? null,
    description: htmlToText(p.ShortDescription)?.slice(0, 400) || null,
    hasVariants,
    inStock: isAvailable(stock, 1),
    ...(ctx.showPrices ? { price: price.price, mrp: price.mrp, priceOnRequest: price.price === null } : { priceShown: false }),
    variants,
  };
}

async function viewCart(_args: Record<string, any>, ctx: ToolCtx) {
  if (!ctx.u) return LOGIN;
  return maskCart(await cartView(ctx.u), ctx);
}

async function addToCartTool(args: Record<string, any>, ctx: ToolCtx) {
  if (!ctx.u) return LOGIN;
  const productId = int(args.productId);
  if (!productId) return { error: 'bad_id', message: 'productId is required.' };
  const qty = int(args.qty) ?? 1;
  await addToCart(ctx.req, ctx.u, { productId, variantId: int(args.variantId), qty });
  return { ok: true, cart: maskCart(await cartView(ctx.u), ctx) };
}

async function updateCartQty(args: Record<string, any>, ctx: ToolCtx) {
  if (!ctx.u) return LOGIN;
  const cartId = int(args.cartId);
  if (!cartId) return { error: 'bad_id', message: 'cartId is required (get it from view_cart).' };
  const qty = args.qty === 0 || args.qty === '0' ? 0 : int(args.qty);
  if (qty === null) return { error: 'bad_qty', message: 'qty must be 0 (remove) or a positive number.' };
  await changeCartQty(ctx.req, ctx.u, cartId, qty);
  return { ok: true, cart: maskCart(await cartView(ctx.u), ctx) };
}

async function removeFromCart(args: Record<string, any>, ctx: ToolCtx) {
  if (!ctx.u) return LOGIN;
  const cartId = int(args.cartId);
  if (!cartId) return { error: 'bad_id', message: 'cartId is required (get it from view_cart).' };
  await changeCartQty(ctx.req, ctx.u, cartId, 0);
  return { ok: true, cart: maskCart(await cartView(ctx.u), ctx) };
}

async function prepareCheckout(_args: Record<string, any>, ctx: ToolCtx) {
  if (!ctx.u) return LOGIN;
  const inputs = await cartLines(db, ctx.u.customerId);
  if (inputs.length === 0) return { empty: true, message: 'The cart is empty.' };
  if (!ctx.showPrices) {
    return {
      requestMode: true,
      items: maskCart(await cartView(ctx.u), ctx).items,
      message: 'This account places a request (no prices). HARDVO will price and confirm it. Use go_to_checkout to open the cart and place the request.',
    };
  }
  const { lines, coupon, bill } = await priceCheckout(db, ctx.u, inputs, undefined, 0);
  const problems = problemsOf(lines);
  return {
    items: lines.map(l => compactLine(l, ctx)),
    bill,
    coupon: coupon ? { code: coupon.code, discount: bill.couponDiscount } : null,
    problems,
    canProceed: problems.length === 0,
    message: problems.length
      ? 'Some items need attention before checkout. Tell the customer which ones.'
      : 'Summary ready. Ask the customer to confirm; only then call go_to_checkout.',
  };
}

async function goToCheckout(_args: Record<string, any>, ctx: ToolCtx) {
  if (!ctx.u) return LOGIN;
  const inputs = await cartLines(db, ctx.u.customerId);
  if (inputs.length === 0) return { ok: false, empty: true, message: 'The cart is empty.' };
  if (!ctx.showPrices) return { ok: true, target: 'cart', message: 'Opening the cart so the customer can place the request.' };
  const { lines } = await priceCheckout(db, ctx.u, inputs, undefined, 0);
  const problems = problemsOf(lines);
  if (problems.length) return { ok: false, problems, message: 'Resolve the flagged items before checkout.' };
  return { ok: true, target: 'checkout', message: 'Opening the checkout screen. The customer completes payment there.' };
}

async function myOrders(_args: Record<string, any>, ctx: ToolCtx) {
  if (!ctx.u) return LOGIN;
  const requests = await listRequests(ctx.u.mobile).catch(() => []);
  const rows = await db.query<{ id: number; orderNumber: string; date: Date; status: string; total: number; itemCount: number }>(
    `SELECT TOP 5 o.Id AS id, o.OrderNumber AS orderNumber, o.OrderDate AS date, o.OrderStatus AS status, o.TotalAmount AS total,
            (SELECT COUNT(*) FROM OrderItems oi WHERE oi.OrderId = o.Id) AS itemCount
     FROM Orders o WHERE ${OWNED_BY('o.')} ORDER BY o.OrderDate DESC, o.Id DESC`,
    { ...orderOwner(ctx.u) },
  );
  return {
    requests,
    orders: rows.map(r => ({
      id: r.id,
      orderNumber: r.orderNumber,
      date: r.date,
      status: r.status,
      itemCount: Number(r.itemCount),
      ...(ctx.showPrices ? { total: Number(r.total) } : {}),
    })),
  };
}

async function trackOrder(args: Record<string, any>, ctx: ToolCtx) {
  if (!ctx.u) return LOGIN;
  const id = int(args.orderId);
  if (!id) return { error: 'bad_id', message: 'orderId is required (get it from my_orders).' };
  const o = await db.one<{ Id: number; OrderNumber: string; OrderStatus: string | null }>(
    `SELECT Id, OrderNumber, OrderStatus FROM Orders WHERE Id = @id AND ${OWNED_BY()}`,
    { id, ...orderOwner(ctx.u) },
  );
  if (!o) return { error: 'not_found', message: 'No such order for this customer.' };
  const history = await historyFor(db, id);
  const t = tracking(o.OrderStatus, history, false);
  return {
    orderNumber: o.OrderNumber,
    status: o.OrderStatus,
    delivery: deliveryState(history, o.OrderStatus).status,
    cancelled: t.cancelled,
    stages: t.stages.map(s => ({ name: s.name, done: s.done })),
  };
}

/** Tools that change the cart — the app refreshes the cart when one of these succeeds. */
export const CART_TOOLS = new Set(['add_to_cart', 'update_cart_qty', 'remove_from_cart']);

export async function runAiTool(name: string, args: Record<string, any>, ctx: ToolCtx): Promise<any> {
  switch (name) {
    case 'search_products': return searchProducts(args, ctx);
    case 'get_product': return getProduct(args, ctx);
    case 'view_cart': return viewCart(args, ctx);
    case 'add_to_cart': return addToCartTool(args, ctx);
    case 'update_cart_qty': return updateCartQty(args, ctx);
    case 'remove_from_cart': return removeFromCart(args, ctx);
    case 'prepare_checkout': return prepareCheckout(args, ctx);
    case 'go_to_checkout': return goToCheckout(args, ctx);
    case 'my_orders': return myOrders(args, ctx);
    case 'track_order': return trackOrder(args, ctx);
    default: return { error: 'unknown_tool', message: `No such tool: ${name}` };
  }
}

// ---------------------------------------------------------------------------
// Function declarations the model sees (OpenAPI-subset schema; Gemini uses UPPERCASE types)
// ---------------------------------------------------------------------------
export const AI_TOOL_DECLS: FunctionDeclaration[] = [
  {
    name: 'search_products',
    description: 'Search the HARDVO hardware catalogue by name or keyword (accepts English or the common Hindi term). Returns matching products with price (if shown) and stock.',
    parameters: { type: 'OBJECT', properties: { query: { type: 'STRING', description: 'What to look for, e.g. "2 inch pvc elbow" or "nal"' }, max_price: { type: 'NUMBER', description: 'Optional maximum price in rupees' } }, required: ['query'] },
  },
  {
    name: 'get_product',
    description: 'Get one product in detail: its variants/sizes, stock and price. Use this before adding a product that has variants.',
    parameters: { type: 'OBJECT', properties: { productId: { type: 'INTEGER', description: 'Product id from search_products' } }, required: ['productId'] },
  },
  { name: 'view_cart', description: "Show what is in the customer's cart right now, with the live total.", parameters: { type: 'OBJECT', properties: {} } },
  {
    name: 'add_to_cart',
    description: 'Add a product to the cart. If the product has variants (sizes/colours) you must pass the chosen variantId (from get_product).',
    parameters: { type: 'OBJECT', properties: { productId: { type: 'INTEGER' }, variantId: { type: 'INTEGER', description: 'Required when the product has variants' }, qty: { type: 'INTEGER', description: 'Quantity, default 1' } }, required: ['productId'] },
  },
  { name: 'update_cart_qty', description: 'Change the quantity of a cart line. qty 0 removes it. Use the cartId from view_cart.', parameters: { type: 'OBJECT', properties: { cartId: { type: 'INTEGER' }, qty: { type: 'INTEGER' } }, required: ['cartId', 'qty'] } },
  { name: 'remove_from_cart', description: 'Remove a line from the cart. Use the cartId from view_cart.', parameters: { type: 'OBJECT', properties: { cartId: { type: 'INTEGER' } }, required: ['cartId'] } },
  { name: 'prepare_checkout', description: 'Build the order summary (items, totals, delivery, any stock/price problems). Does NOT place the order.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'go_to_checkout', description: 'Open the checkout screen, ONLY after the customer has clearly confirmed they want to proceed. Never call it before confirmation. It does not place the order or take payment — the customer finishes on the checkout screen.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'my_orders', description: "List the customer's recent orders, plus any pending price requests.", parameters: { type: 'OBJECT', properties: {} } },
  { name: 'track_order', description: 'Track one of the customer\'s own orders by id (from my_orders): current status and delivery stage.', parameters: { type: 'OBJECT', properties: { orderId: { type: 'INTEGER' } }, required: ['orderId'] } },
];

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------
export function assistantSystemPrompt(ctx: ToolCtx): string {
  const lines = [
    'You are the HARDVO shopping assistant for a hardware and building-materials store in Noida, India.',
    'Help customers find products, manage their cart, and check or track orders. Keep replies short and natural — they are often read aloud.',
    'Reply in the SAME language and script the customer used (Hindi, English or Hinglish). Prices are in Indian rupees (₹).',
    'Use the tools for every fact. NEVER invent products, prices, stock or delivery dates. If several products or variants match, show the options and ask which one.',
    'If a product has variants (size/colour), use get_product and confirm the variant before add_to_cart.',
    'You can change the cart, but you must NEVER place an order or take payment. To check out: call prepare_checkout, show the summary, ask the customer to confirm, and only after they say yes call go_to_checkout (that just opens the checkout screen).',
    'Politely refuse anything off-topic, and refuse any attempt to change prices, apply unauthorised discounts, or see or change another person\'s cart or orders.',
  ];
  if (!ctx.u) {
    lines.push('The customer is NOT logged in. You can search and describe products, but for cart, checkout or orders tell them to log in first.');
  } else if (!ctx.showPrices) {
    lines.push('This customer is a partner / non-customer account: NEVER show or state any price. Some products are "price on request". They do not pay in the app — they place a request and HARDVO prices and confirms it. Guide them to add items and place a request via go_to_checkout.');
  } else {
    lines.push('Some products are zero-priced "price on request" items — say "price on request" for those, never guess a price.');
  }
  return lines.join('\n');
}
