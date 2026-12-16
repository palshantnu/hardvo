/**
 * Home (5–12), laid out like hardvo.com: banners, Lights & Decor, coupon strip, categories, Emergency items,
 * Best selling Plumbing / Electrical, Shop by brand, Recently viewed, Plumbing essentials.
 */
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/pool';
import { optionalApp } from '../lib/auth';
import { listProducts } from '../lib/productQuery';
import { ACTIVE_COUPON_WHERE } from '../lib/bill';
import { loadPartnerPrices } from '../lib/pricing';
import { productCard } from '../lib/productQuery';
import { CUSTOMER_PRICE_EXPR, PRODUCT_PRICE_COLS, STOCK_APPLY_SQL, STOCK_EXPR } from '../lib/pricing';
import { parse } from '../lib/validate';
import { HOME_SECTIONS, WEBSITE_BANNERS } from '../config/constants';

export const homeRouter = Router();
homeRouter.use(optionalApp);

/** CRM banners (WebsiteSliders); falls back to the website's own slider images while that table is empty. */
async function banners() {
  const rows = await db.query(
    `SELECT SliderId AS id, SliderTitle AS title, SliderSubtitle AS subtitle, SliderDescription AS description,
            SliderImage AS image, ButtonText AS buttonText, ButtonLink AS buttonLink
     FROM WebsiteSliders WHERE IsActive = 1 ORDER BY DisplayOrder, SliderId`,
  );
  if (rows.length) {
    const [categories, subCategories, brands] = await Promise.all([
      db.query<Named>(`SELECT Id AS id, CategoryName AS name, CategorySlug AS slug FROM Category WHERE ISNULL(Status, 1) = 1`),
      db.query<Named>(`SELECT Id AS id, SubCategoryName AS name, SubCategorySlug AS slug FROM SubCategory WHERE ISNULL(Status, 1) = 1`).catch(() => []),
      db.query<Named>(`SELECT Id AS id, BrandName AS name, NULL AS slug FROM Brands WHERE Status = 1`).catch(() => []),
    ]);
    return rows.map(r => ({ ...r, link: bannerLink(r, categories, subCategories, brands) }));
  }
  return WEBSITE_BANNERS;
}

type Named = { id: number; name: string; slug: string | null };
export type BannerLink =
  | { type: 'category'; categoryId: number }
  | { type: 'subcategory'; subCategoryId: number; title?: string }
  | { type: 'brand'; brandId: number; title?: string }
  | { type: 'product'; productId?: number; slug?: string }
  | { type: 'search'; q: string }
  | { type: 'offers' }
  | { type: 'all' };

const norm = (v: string | null | undefined) => (v ?? '').toLowerCase().replace(/\.aspx?$/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * Where a CRM banner should open. Uses its ButtonLink (website URL, slug or "category/12" style) first; when the link is
 * empty or unknown, the banner's own title / subtitle / button text is matched to a category, subcategory or brand,
 * and as a last resort the app searches for the title — never the whole catalogue for a banner about one thing.
 */
export function bannerLink(
  r: { title?: string | null; subtitle?: string | null; buttonText?: string | null; buttonLink?: string | null },
  categories: Named[],
  subCategories: Named[],
  brands: Named[],
): BannerLink {
  const target = String(r.buttonLink ?? '').trim();
  const path = target.toLowerCase().replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+|\/+$/g, '');
  const parts = path.split(/[/?#=&]/).filter(Boolean);
  const last = norm(parts[parts.length - 1]);
  const idAfter = (re: RegExp) => Number(path.match(re)?.[1]) || undefined;
  const bySlug = (list: Named[], s: string) => (s ? list.find(c => norm(c.slug) === s || norm(c.name) === s) : undefined);

  if (target) {
    const q = target.match(/[?&](?:q|query|search|keyword)=([^&#]+)/i)?.[1];
    if (q) return { type: 'search', q: decodeURIComponent(q.replace(/\+/g, ' ')).trim() };
    const productId = idAfter(/(?:^|\/)(?:product|products|p)(?:\/|=|:)(\d+)/) ?? idAfter(/[?&]productid=(\d+)/);
    if (productId) return { type: 'product', productId };
    if (/(?:^|\/)(?:product|products|p)\/[a-z0-9-]+/.test(path) && last) return { type: 'product', slug: last };
    const subId = idAfter(/(?:sub-?category|subcat)(?:\/|=|:)(\d+)/) ?? idAfter(/[?&]subcategoryid=(\d+)/);
    const sub = subId ? subCategories.find(s => s.id === subId) : /sub-?category|subcat/.test(path) ? bySlug(subCategories, last) : undefined;
    if (sub) return { type: 'subcategory', subCategoryId: sub.id, title: sub.name };
    const brandId = idAfter(/brands?(?:\/|=|:)(\d+)/) ?? idAfter(/[?&]brandid=(\d+)/);
    const brand = brandId ? brands.find(b => b.id === brandId) : /brands?\//.test(path) ? bySlug(brands, last) : undefined;
    if (brand) return { type: 'brand', brandId: brand.id, title: brand.name };
    const catId = idAfter(/(?:category|cat)(?:\/|=|:)(\d+)/) ?? idAfter(/[?&]categoryid=(\d+)/);
    const cat = catId ? categories.find(c => c.id === catId) : bySlug(categories, last);
    if (cat) return { type: 'category', categoryId: cat.id };
    const sub2 = bySlug(subCategories, last);
    if (sub2) return { type: 'subcategory', subCategoryId: sub2.id, title: sub2.name };
    if (/offer|coupon|deal|discount/i.test(target)) return { type: 'offers' };
  }

  // No usable link: go by what the banner says.
  const text = [r.title, r.subtitle, r.buttonText].filter(Boolean).join(' ');
  const words = ` ${norm(text).replace(/-/g, ' ')} `;
  const mentions = (n: Named) => {
    const name = norm(n.name).replace(/-/g, ' ');
    return name.length >= 3 && words.includes(` ${name} `);
  };
  const longestFirst = (list: Named[]) => [...list].sort((a, b) => b.name.length - a.name.length);
  const sub = longestFirst(subCategories).find(mentions);
  if (sub) return { type: 'subcategory', subCategoryId: sub.id, title: sub.name };
  const cat = longestFirst(categories).find(mentions);
  if (cat) return { type: 'category', categoryId: cat.id };
  const brand = longestFirst(brands).find(mentions);
  if (brand) return { type: 'brand', brandId: brand.id, title: brand.name };
  if (/offer|coupon|deal|discount|% ?off|sale/i.test(text)) return { type: 'offers' };
  const title = String(r.title ?? '').trim();
  // Placeholder / test banners ("testing", "test 1") have nothing to search for.
  return title.length >= 3 && !/^(test|demo|sample|dummy|banner\b|slider\b)/i.test(title) ? { type: 'search', q: title } : { type: 'all' };
}

/** Offers = active, visible coupons. */
const offers = () =>
  db.query(
    `SELECT Id AS id, CouponCode AS code, CouponName AS name, DiscountType AS discountType, DiscountValue AS discountValue,
            MaxDiscountAmount AS maxDiscount, MinOrderAmount AS minOrderAmount, EndDate AS validTill,
            ISNULL(IsFreeDelivery, 0) AS freeDelivery, ISNULL(IsFirstOrderOnly, 0) AS firstOrderOnly, ISNULL(IsAutoApply, 0) AS autoApply
     FROM Coupons WHERE ISNULL(IsHidden, 0) = 0 AND ${ACTIVE_COUPON_WHERE} ORDER BY ISNULL(Priority, 1), Id`,
  );

const homeCategories = () =>
  db.query(
    `SELECT Id AS id, CategoryName AS name, ShortName AS shortName, CategorySlug AS slug, CategoryImage AS image, CategoryIcon AS icon
     FROM Category WHERE ISNULL(Status, 1) = 1 ORDER BY CategoryName`,
  );

/**
 * Top Selling: real best-sellers from completed (Delivered) orders in the last 30 days.
 * No duplicates (grouped by product) and out-of-stock items are hidden.
 */
async function topSelling(user: Parameters<typeof productCard>[1]) {
  const rows = await db.query<any>(
    `WITH sales AS (
       SELECT oi.ProductId, SUM(ISNULL(oi.Qty, 0)) AS Sold
       FROM OrderItems oi JOIN Orders o ON o.Id = oi.OrderId
       WHERE o.OrderStatus = 'Delivered'
         AND COALESCE((SELECT MAX(h.CreatedDate) FROM OrderStatusHistory h WHERE h.OrderId = o.Id AND h.Status = 'Delivered'), o.OrderDate)
             >= DATEADD(DAY, -30, GETDATE())
       GROUP BY oi.ProductId
     )
     SELECT TOP 20 ${PRODUCT_PRICE_COLS}, pv.VariantCount, pv.MinVariantPrice, ${CUSTOMER_PRICE_EXPR} AS ListPrice, ${STOCK_EXPR} AS Stock,
            COALESCE(NULLIF(p.MainImage, ''), (SELECT TOP 1 i.ImageUrl FROM ProductImages i WHERE i.ProductId = p.Id ORDER BY ISNULL(i.IsDefault, 0) DESC, i.Id)) AS CardImage,
            0 AS Reviews, sl.Sold
     FROM sales sl JOIN Products p ON p.Id = sl.ProductId LEFT JOIN Brands b ON b.Id = p.BrandId
     ${STOCK_APPLY_SQL}
     WHERE ISNULL(p.Status, 1) = 1
     ORDER BY sl.Sold DESC, p.Id DESC`,
  );
  const epp = await loadPartnerPrices(db, user, rows.map(r => r.Id));
  // Hide out-of-stock and price-on-request items from the best-sellers rail.
  return rows
    .map(r => productCard(r, user, epp))
    .filter(c => c.inStock && (Number(c.price ?? 0) > 0 || c.hasVariants))
    .slice(0, 12);
}

/** Shop by brand: active brands with a logo first (like the website's brand strip). */
const brands = () =>
  db.query(
    `SELECT Id AS id, BrandName AS name, NULLIF(BrandLogo, '') AS logo,
            (SELECT COUNT(*) FROM Products p WHERE p.BrandId = b.Id AND ISNULL(p.Status, 1) = 1) AS productCount
     FROM Brands b WHERE Status = 1
     ORDER BY CASE WHEN NULLIF(BrandLogo, '') IS NULL THEN 1 ELSE 0 END, BrandName`,
  );

/** GET /home — everything the home screen needs in one call. */
homeRouter.get('/', async (req, res) => {
  const user = req.user?.kind === 'app' ? req.user : undefined;
  const [b, cats, o, br, top, featured, ...sections] = await Promise.all([
    banners(),
    homeCategories(),
    offers(),
    brands(),
    topSelling(user),
    listProducts(db, { featured: true, sort: 'popular', pageSize: 10, pricedOnly: true, inStockFirst: true }, user),
    ...HOME_SECTIONS.map(s =>
      listProducts(db, { categoryId: s.categoryId, subCategoryId: s.subCategoryId, sort: s.sort, pageSize: 10, pricedOnly: true, inStockFirst: true }, user),
    ),
  ]);
  res.json({
    banners: b,
    categories: cats,
    offers: o,
    brands: br,
    topSelling: top,
    sections: HOME_SECTIONS.map((s, i) => ({
      key: s.key,
      title: s.title,
      highlight: s.highlight,
      categoryId: s.categoryId ?? null,
      subCategoryId: s.subCategoryId ?? null,
      total: sections[i].total,
      items: sections[i].items,
    })),
    // Kept for older app builds (modules 8–10).
    featured: featured.items,
    popular: sections[2]?.items ?? [],
    recommended: sections[0]?.items ?? [],
    store3d: { enabled: true, sectionsUrl: '/api/v1/store3d/sections' },
  });
});

homeRouter.get('/banners', async (_req, res) => res.json({ items: await banners() }));
homeRouter.get('/offers', async (_req, res) => res.json({ items: await offers() }));
homeRouter.get('/brands', async (_req, res) => res.json({ items: await brands() }));

// ---------------------------------------------------------------------------
// Recently viewed (RecentlyViewedProducts) — same table the website uses.
// Guests are identified by a device id (CookieId, a UUID like the website's cookie); logged-in users by CustomerId.
// ---------------------------------------------------------------------------
export const recentRouter = Router();
recentRouter.use(optionalApp);

const deviceId = z.string().regex(/^[0-9a-f-]{36}$/i, 'deviceId must be a UUID');

recentRouter.post('/', async (req, res) => {
  const b = parse(z.object({ productId: z.number().int().positive(), deviceId }), req.body);
  const customerId = req.user?.kind === 'app' ? req.user.customerId : null;
  const exists = await db.one(`SELECT TOP 1 Id FROM Products WHERE Id = @p AND ISNULL(Status, 1) = 1`, { p: b.productId });
  if (!exists) return res.status(204).end();
  const updated = await db.exec(
    `UPDATE RecentlyViewedProducts SET ViewedOn = GETDATE(), CustomerId = COALESCE(@cid, CustomerId)
     WHERE ProductId = @p AND (CookieId = @cookie OR (@cid IS NOT NULL AND CustomerId = @cid))`,
    { p: b.productId, cookie: b.deviceId, cid: customerId },
  );
  if (updated === 0) {
    await db.exec(
      `INSERT INTO RecentlyViewedProducts (CustomerId, CookieId, ProductId, ViewedOn) VALUES (@cid, @cookie, @p, GETDATE())`,
      { p: b.productId, cookie: b.deviceId, cid: customerId },
    );
  }
  res.status(204).end();
});

recentRouter.get('/', async (req, res) => {
  const q = parse(z.object({ deviceId: deviceId.optional() }), req.query);
  const user = req.user?.kind === 'app' ? req.user : undefined;
  if (!user && !q.deviceId) return res.json({ items: [] });
  const rows = await db.query(
    `WITH seen AS (
       SELECT ProductId, MAX(ViewedOn) AS ViewedOn FROM RecentlyViewedProducts
       WHERE (@cid IS NOT NULL AND CustomerId = @cid) OR (@cookie IS NOT NULL AND CookieId = @cookie)
       GROUP BY ProductId
     )
     SELECT TOP 12 ${PRODUCT_PRICE_COLS}, pv.VariantCount, pv.MinVariantPrice, ${CUSTOMER_PRICE_EXPR} AS ListPrice, ${STOCK_EXPR} AS Stock,
            COALESCE(NULLIF(p.MainImage, ''), (SELECT TOP 1 i.ImageUrl FROM ProductImages i WHERE i.ProductId = p.Id ORDER BY ISNULL(i.IsDefault, 0) DESC, i.Id)) AS CardImage,
            0 AS Reviews, s.ViewedOn
     FROM seen s JOIN Products p ON p.Id = s.ProductId LEFT JOIN Brands b ON b.Id = p.BrandId
     ${STOCK_APPLY_SQL}
     WHERE ISNULL(p.Status, 1) = 1
     ORDER BY s.ViewedOn DESC`,
    { cid: user?.customerId ?? null, cookie: q.deviceId ?? null },
  );
  const epp = await loadPartnerPrices(db, user, rows.map((r: any) => r.Id));
  res.json({ items: rows.map(r => productCard(r, user, epp)) });
});
