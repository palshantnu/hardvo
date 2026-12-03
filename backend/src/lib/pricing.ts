/**
 * Pricing & stock rules (modules 20, 21, 35, 40).
 *
 * Customer price  = OfferPrice (if > 0) else SalePrice/Price          (variant first, then product)
 * MRP             = variant Price (when an offer applies) / Products.MarketPrice, never below the selling price
 * Partner price   = EmployeeProductPrice (variant → product) → ProductVariants.EmployeePrice
 *                   → Products.PartnerPrice → Products.EmployeePrice → customer price
 * Stock           = ProductVariants.Quantity for a variant;
 *                   for a product without variants: latest Inventory.BalanceQty per warehouse, summed.
 *                   No inventory rows at all → "untracked" (stock = null), treated as available.
 */
import type { Db } from '../db/pool';
import { inList } from '../db/pool';
import type { AppPrincipal } from './auth';
import { env } from '../config/env';
import { round2 } from './validate';

export const UNTRACKED_STOCK_IS_AVAILABLE = true;

const pos = (v: unknown): number | null => {
  const n = v === null || v === undefined ? NaN : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export type ProductRow = {
  Id: number;
  ProductName: string | null;
  ProductSlug: string | null;
  SKU: string | null;
  BrandId: number | null;
  BrandName: string | null;
  MainImage: string | null;
  Status: boolean | null;
  SalePrice: number | null;
  OfferPrice: number | null;
  MarketPrice: number | null;
  PartnerPrice: number | null;
  EmployeePrice: number | null;
  GSTPercent: number | null;
  MinVariantPrice?: number | null;
};

export type VariantRow = {
  Id: number;
  ProductId: number | null;
  Color: string | null;
  Size: string | null;
  VariantName: string | null;
  VariantValue: string | null;
  SKU: string | null;
  Price: number | null;
  OfferPrice: number | null;
  EmployeePrice: number | null;
  Quantity: number | null;
  Status: boolean | null;
};

/** Columns needed to price a product. `p` = Products alias, `b` = Brands alias. */
export const PRODUCT_PRICE_COLS = `p.Id, p.ProductName, p.ProductSlug, p.SKU, p.BrandId, b.BrandName, p.MainImage, p.Status,
  p.SalePrice, p.OfferPrice, p.MarketPrice, p.PartnerPrice, p.EmployeePrice, p.GSTPercent`;

export const VARIANT_COLS = `v.Id, v.ProductId, v.Color, v.Size, v.VariantName, v.VariantValue, v.SKU,
  v.Price, v.OfferPrice, v.EmployeePrice, v.Quantity, v.Status`;

export type PartnerPriceMap = Map<string, number>;
const eppKey = (productId: number, variantId: number | null) => `${productId}:${variantId ?? ''}`;

export async function loadPartnerPrices(dbx: Db, user: AppPrincipal | undefined, productIds: number[]): Promise<PartnerPriceMap> {
  const map: PartnerPriceMap = new Map();
  if (user?.userType !== 'partner' || !user.employeeId || productIds.length === 0) return map;
  const params: Record<string, unknown> = { emp: user.employeeId };
  const rows = await dbx.query<{ ProductId: number; VariantId: number | null; EmployeePrice: number }>(
    `SELECT ProductId, VariantId, EmployeePrice FROM (
       SELECT ProductId, VariantId, EmployeePrice,
              ROW_NUMBER() OVER (PARTITION BY ProductId, ISNULL(VariantId, 0) ORDER BY CreatedDate DESC, Id DESC) rn
       FROM EmployeeProductPrice
       WHERE EmployeeId = @emp AND EmployeePrice > 0 AND ProductId IN (${inList('p', productIds, params)})
     ) x WHERE rn = 1`,
    params,
  );
  for (const r of rows) map.set(eppKey(r.ProductId, r.VariantId), Number(r.EmployeePrice));
  return map;
}

export type Price = {
  /** Price this user pays (partner price for partners). */
  price: number | null;
  customerPrice: number | null;
  /** Present only for partner logins. */
  partnerPrice?: number | null;
  mrp: number | null;
  discountPercent: number;
  gstPercent: number;
};

export function computePrice(p: ProductRow, v: VariantRow | null, user: AppPrincipal | undefined, epp: PartnerPriceMap): Price {
  const productCustomer = pos(p.OfferPrice) ?? pos(p.SalePrice) ?? pos(p.MinVariantPrice);
  const customer = v ? pos(v.OfferPrice) ?? pos(v.Price) ?? productCustomer : productCustomer;

  let mrp = v && pos(v.OfferPrice) ? pos(v.Price) : null;
  mrp = mrp ?? pos(p.MarketPrice) ?? pos(p.SalePrice) ?? customer;
  if (mrp !== null && customer !== null && mrp < customer) mrp = customer;

  const out: Price = {
    price: customer,
    customerPrice: customer,
    mrp,
    discountPercent: mrp && customer && mrp > customer ? Math.round(((mrp - customer) / mrp) * 100) : 0,
    gstPercent: pos(p.GSTPercent) ?? env.DEFAULT_GST_PERCENT,
  };

  if (user?.userType === 'partner') {
    const partner =
      (v ? epp.get(eppKey(p.Id, v.Id)) : undefined) ??
      epp.get(eppKey(p.Id, null)) ??
      pos(v?.EmployeePrice) ??
      pos(p.PartnerPrice) ??
      pos(p.EmployeePrice) ??
      customer;
    const effective = partner !== null && customer !== null ? Math.min(partner, customer) : partner;
    out.partnerPrice = effective;
    out.price = effective;
    if (mrp && effective && mrp > effective) out.discountPercent = Math.round(((mrp - effective) / mrp) * 100);
  }
  return out;
}

/** Inventory balance for products WITHOUT a variant: latest row per warehouse, summed. */
export async function inventoryStock(dbx: Db, productIds: number[]): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (productIds.length === 0) return map;
  const params: Record<string, unknown> = {};
  const rows = await dbx.query<{ ProductId: number; Qty: number }>(
    `SELECT ProductId, SUM(ISNULL(BalanceQty, 0)) AS Qty FROM (
       SELECT ProductId, BalanceQty,
              ROW_NUMBER() OVER (PARTITION BY ProductId, ISNULL(WarehouseId, 0) ORDER BY TransactionDate DESC, Id DESC) rn
       FROM Inventory WHERE VariantId IS NULL AND ProductId IN (${inList('p', productIds, params)})
     ) x WHERE rn = 1 GROUP BY ProductId`,
    params,
  );
  for (const r of rows) map.set(r.ProductId, Number(r.Qty));
  return map;
}

/** SQL fragment (OUTER APPLY) that yields `pv.VariantCount`, `pv.VariantQty`, `pv.MinVariantPrice`, `inv.InvRows`, `inv.InvQty` for alias `p`. */
export const STOCK_APPLY_SQL = `
  OUTER APPLY (
    SELECT COUNT(*) AS VariantCount, SUM(ISNULL(v.Quantity, 0)) AS VariantQty,
           MIN(COALESCE(NULLIF(v.OfferPrice, 0), v.Price)) AS MinVariantPrice
    FROM ProductVariants v WHERE v.ProductId = p.Id AND ISNULL(v.Status, 1) = 1
  ) pv
  OUTER APPLY (
    SELECT COUNT(*) AS InvRows, SUM(ISNULL(x.BalanceQty, 0)) AS InvQty FROM (
      SELECT i.BalanceQty, ROW_NUMBER() OVER (PARTITION BY ISNULL(i.WarehouseId, 0) ORDER BY i.TransactionDate DESC, i.Id DESC) rn
      FROM Inventory i WHERE i.ProductId = p.Id AND i.VariantId IS NULL
    ) x WHERE x.rn = 1
  ) inv`;

/** SQL expression for listing stock (null = untracked). */
export const STOCK_EXPR = `CASE WHEN pv.VariantCount > 0 THEN pv.VariantQty WHEN inv.InvRows > 0 THEN inv.InvQty ELSE NULL END`;
/** SQL expression for the customer list price. */
export const CUSTOMER_PRICE_EXPR = `COALESCE(NULLIF(p.OfferPrice, 0), NULLIF(p.SalePrice, 0), NULLIF(pv.MinVariantPrice, 0))`;

export const isAvailable = (stock: number | null, qty = 1) =>
  stock === null ? UNTRACKED_STOCK_IS_AVAILABLE : stock >= qty;

// ---------------------------------------------------------------------------
// Line resolution: shared by cart, checkout, buy-now and order placement.
// ---------------------------------------------------------------------------
export type LineInput = { productId: number; variantId?: number | null; qty: number; cartId?: number };

export type ResolvedLine = {
  cartId?: number;
  productId: number;
  variantId: number | null;
  qty: number;
  name: string;
  sku: string | null;
  brand: string | null;
  image: string | null;
  variantLabel: string | null;
  stock: number | null;
  inStock: boolean;
  /** Set when the line can't be bought as-is. */
  problem?: 'PRODUCT_UNAVAILABLE' | 'VARIANT_UNAVAILABLE' | 'VARIANT_REQUIRED' | 'OUT_OF_STOCK' | 'INSUFFICIENT_STOCK' | 'NO_PRICE';
} & Price & { lineTotal: number; lineMrp: number };

/** Remove server-only inventory counts before returning resolved cart lines to customers. */
export function publicLine(line: ResolvedLine) {
  const { stock: _serverOnlyStock, ...safe } = line;
  void _serverOnlyStock;
  return safe;
}

export const variantLabel = (v: VariantRow | null) =>
  v ? [v.VariantName, v.VariantValue, v.Color, v.Size].filter(Boolean).join(' · ') || null : null;

export async function resolveLines(dbx: Db, lines: LineInput[], user: AppPrincipal | undefined): Promise<ResolvedLine[]> {
  if (lines.length === 0) return [];
  const productIds = [...new Set(lines.map(l => l.productId))];
  const variantIds = [...new Set(lines.map(l => l.variantId).filter((v): v is number => !!v))];

  const pp: Record<string, unknown> = {};
  const products = await dbx.query<ProductRow & { VariantCount: number }>(
    `SELECT ${PRODUCT_PRICE_COLS},
            (SELECT COUNT(*) FROM ProductVariants v WHERE v.ProductId = p.Id AND ISNULL(v.Status, 1) = 1) AS VariantCount
     FROM Products p LEFT JOIN Brands b ON b.Id = p.BrandId
     WHERE p.Id IN (${inList('p', productIds, pp)})`,
    pp,
  );
  const pmap = new Map(products.map(p => [p.Id, p]));

  const vmap = new Map<number, VariantRow>();
  if (variantIds.length) {
    const vp: Record<string, unknown> = {};
    const vs = await dbx.query<VariantRow>(`SELECT ${VARIANT_COLS} FROM ProductVariants v WHERE v.Id IN (${inList('v', variantIds, vp)})`, vp);
    for (const v of vs) vmap.set(v.Id, v);
  }

  const inv = await inventoryStock(dbx, productIds);
  const epp = await loadPartnerPrices(dbx, user, productIds);

  return lines.map(l => {
    const p = pmap.get(l.productId);
    const v = l.variantId ? vmap.get(l.variantId) ?? null : null;
    const base = {
      cartId: l.cartId,
      productId: l.productId,
      variantId: l.variantId ?? null,
      qty: l.qty,
      name: p?.ProductName ?? 'Unavailable product',
      sku: v?.SKU ?? p?.SKU ?? null,
      brand: p?.BrandName ?? null,
      image: p?.MainImage ?? null,
      variantLabel: variantLabel(v),
    };
    if (!p || p.Status === false) {
      return { ...base, stock: 0, inStock: false, problem: 'PRODUCT_UNAVAILABLE' as const, price: null, customerPrice: null, mrp: null, discountPercent: 0, gstPercent: env.DEFAULT_GST_PERCENT, lineTotal: 0, lineMrp: 0 };
    }
    const price = computePrice(p, v, user, epp);
    const stock = v ? Number(v.Quantity ?? 0) : p.VariantCount > 0 ? null : inv.has(p.Id) ? inv.get(p.Id)! : null;

    let problem: ResolvedLine['problem'];
    if (l.variantId && (!v || v.ProductId !== p.Id || v.Status === false)) problem = 'VARIANT_UNAVAILABLE';
    else if (!l.variantId && p.VariantCount > 0) problem = 'VARIANT_REQUIRED';
    else if (price.price === null) problem = 'NO_PRICE';
    else if (stock !== null && stock <= 0) problem = 'OUT_OF_STOCK';
    else if (!isAvailable(stock, l.qty)) problem = 'INSUFFICIENT_STOCK';

    const unit = price.price ?? 0;
    return {
      ...base,
      ...price,
      stock,
      inStock: isAvailable(stock, 1) && !problem?.startsWith('PRODUCT') && problem !== 'VARIANT_UNAVAILABLE',
      problem,
      lineTotal: round2(unit * l.qty),
      lineMrp: round2((price.mrp ?? unit) * l.qty),
    };
  });
}
