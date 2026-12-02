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
  if (rows.length) return rows.map(r => ({ ...r, link: { type: 'offers' as const } }));
  return WEBSITE_BANNERS;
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
  const [b, cats, o, br, featured, ...sections] = await Promise.all([
    banners(),
    homeCategories(),
    offers(),
    brands(),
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
