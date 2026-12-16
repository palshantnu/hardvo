/**
 * Catalog (13–19), Pricing (20–21), Text Search (22–24), Image Search (25–27), 3D Store (28–31 read side).
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../db/pool';
import { optionalApp } from '../lib/auth';
import { badRequest, HttpError, notConfigured, notFound } from '../lib/errors';
import { computePrice, isAvailable, inventoryStock, loadPartnerPrices, PRODUCT_PRICE_COLS, VARIANT_COLS, variantLabel, type ProductRow, type VariantRow } from '../lib/pricing';
import { listProducts, type ListFilter } from '../lib/productQuery';
import { parse, pageQuery } from '../lib/validate';
import { env, imageSearchEnabled } from '../config/env';
import { htmlToText } from '../lib/text';
import { fuzzyProductMatch } from '../lib/fuzzySearch';
import { STORE_3D_SECTIONS } from '../config/constants';

export const catalogRouter = Router();
catalogRouter.use(optionalApp);

const boolQ = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform(v => (v === undefined ? undefined : v === 'true' || v === '1'));

const listQuery = pageQuery.extend({
  q: z.string().max(200).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  subCategoryId: z.coerce.number().int().positive().optional(),
  brandIds: z
    .string()
    .optional()
    .transform(v => (v ? v.split(',').map(Number).filter(n => Number.isInteger(n) && n > 0) : undefined)),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  inStock: boolQ,
  featured: boolQ,
  trending: boolQ,
  newArrival: boolQ,
  sort: z.enum(['relevance', 'price_asc', 'price_desc', 'newest', 'name_asc', 'popular', 'rating']).optional(),
});

// ---------------------------------------------------------------------------
// Categories & brands (13)
// ---------------------------------------------------------------------------
catalogRouter.get('/categories', async (_req, res) => {
  const cats = await db.query(
    `SELECT c.Id AS id, c.CategoryName AS name, c.ShortName AS shortName, c.CategorySlug AS slug, c.CategoryImage AS image,
            c.Hoverimage AS hoverImage, c.CategoryIcon AS icon, c.CategoryShortDescription AS description,
            -- Same rule as the website: active products whose CategoryId text contains this category
            -- (or that are linked in ProductCategories).
            (SELECT COUNT(*) FROM Products p WHERE ISNULL(p.Status, 1) = 1 AND (
               (',' + REPLACE(ISNULL(p.CategoryId, ''), ' ', '') + ',') LIKE '%,' + CAST(c.Id AS nvarchar(20)) + ',%'
               OR EXISTS (SELECT 1 FROM ProductCategories pc WHERE pc.ProductId = p.Id AND pc.CategoryId = c.Id))) AS productCount
     FROM Category c WHERE ISNULL(c.Status, 1) = 1 ORDER BY c.CategoryName`,
  );
  res.json({ items: cats });
});

catalogRouter.get('/categories/:id', async (req, res) => {
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  const cat = await db.one(
    `SELECT Id AS id, CategoryName AS name, CategorySlug AS slug, CategoryImage AS image, CategoryIcon AS icon,
            CategoryShortDescription AS shortDescription, CategoryFullDescription AS description,
            MetaTitle AS metaTitle, MetaDescription AS metaDescription
     FROM Category WHERE Id = @id AND ISNULL(Status, 1) = 1`,
    { id },
  );
  if (!cat) throw notFound('Category not found');
  const subCategories = await db.query(
    `SELECT Id AS id, SubCategoryName AS name, SubCategorySlug AS slug, SubcategoryImage AS image, Hoverimage AS hoverImage
     FROM SubCategory WHERE CategoryId = @id AND ISNULL(Status, 1) = 1 ORDER BY SubCategoryName`,
    { id },
  );
  const brands = await db.query(
    `SELECT Id AS id, BrandName AS name, BrandSlug AS slug, BrandLogo AS logo FROM Brands
     WHERE CategoryId = @id AND Status = 1 ORDER BY BrandName`,
    { id },
  );
  res.json({ ...cat, subCategories, brands });
});

catalogRouter.get('/brands', async (req, res) => {
  const { categoryId } = parse(z.object({ categoryId: z.coerce.number().int().positive().optional() }), req.query);
  const brands = await db.query(
    `SELECT Id AS id, BrandName AS name, BrandSlug AS slug, BrandLogo AS logo, CategoryId AS categoryId
     FROM Brands WHERE Status = 1 ${categoryId ? 'AND CategoryId = @categoryId' : ''} ORDER BY BrandName`,
    { categoryId },
  );
  res.json({ items: brands });
});

// ---------------------------------------------------------------------------
// Product listing + text search (14, 22–24)
// ---------------------------------------------------------------------------
catalogRouter.get('/products', async (req, res) => {
  const f = parse(listQuery, req.query) as ListFilter;
  res.json(await listProducts(db, f, req.user?.kind === 'app' ? req.user : undefined));
});

catalogRouter.get('/search', async (req, res) => {
  const f = parse(listQuery.extend({ q: z.string().trim().min(1).max(200) }), req.query) as ListFilter;
  res.json(await listProducts(db, { sort: 'relevance', ...f }, req.user?.kind === 'app' ? req.user : undefined));
});

/** Search filters (23): available brands, categories and price range. */
catalogRouter.get('/search/filters', async (_req, res) => {
  const [brands, categories, range] = await Promise.all([
    db.query(`SELECT Id AS id, BrandName AS name FROM Brands WHERE Status = 1 ORDER BY BrandName`),
    db.query(`SELECT Id AS id, CategoryName AS name FROM Category WHERE ISNULL(Status, 1) = 1 ORDER BY CategoryName`),
    db.one(`SELECT MIN(COALESCE(NULLIF(OfferPrice, 0), SalePrice)) AS minPrice, MAX(COALESCE(NULLIF(OfferPrice, 0), SalePrice)) AS maxPrice
            FROM Products WHERE ISNULL(Status, 1) = 1`),
  ]);
  res.json({
    brands,
    categories,
    price: range,
    availability: ['inStock'],
    sort: ['relevance', 'price_asc', 'price_desc', 'newest', 'name_asc', 'popular', 'rating'],
  });
});

/** Search suggestions for the search box. */
catalogRouter.get('/search/suggest', async (req, res) => {
  const { q } = parse(z.object({ q: z.string().trim().min(1).max(100) }), req.query);
  const like = `${q.replace(/[\[%_]/g, m => `[${m}]`)}%`;
  const fuzzy = fuzzyProductMatch(q, 'suggestFuzzy');
  const [products, brands, categories] = await Promise.all([
    db.query(`SELECT TOP 8 p.Id AS id, p.ProductName AS name FROM Products p
              LEFT JOIN Brands b ON b.Id = p.BrandId
              WHERE ISNULL(p.Status, 1) = 1 AND (p.ProductName LIKE @l OR p.SKU LIKE @l
                    OR ${fuzzy.sql})
              ORDER BY CASE WHEN p.ProductName LIKE @l THEN 0 ELSE 1 END, p.SearchPriority DESC, p.ProductName`, { l: like, ...fuzzy.params }),
    db.query(`SELECT TOP 5 Id AS id, BrandName AS name FROM Brands WHERE Status = 1 AND BrandName LIKE @l ORDER BY BrandName`, { l: like }),
    db.query(`SELECT TOP 5 Id AS id, CategoryName AS name FROM Category WHERE ISNULL(Status, 1) = 1 AND CategoryName LIKE @l ORDER BY CategoryName`, { l: like }),
  ]);
  res.json({ products, brands, categories });
});

// ---------------------------------------------------------------------------
// Image search (25–27)
// ---------------------------------------------------------------------------
const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
const imageSearchLimiter = rateLimit({ windowMs: 60_000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false });
catalogRouter.post('/search/image', imageSearchLimiter, imageUpload.single('image'), async (req, res) => {
  const image = req.file;
  if (!image) throw badRequest('Choose a photo to search.');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(image.mimetype)) {
    throw badRequest('Use a JPG, PNG or WebP photo.');
  }
  if (!imageSearchEnabled) {
    throw notConfigured('Photo search is not available yet. Please try text search instead.');
  }

  // Optional box around ONE product in the photo ("x,y,w,h" as fractions 0..1), so the AI ignores the rest of the frame.
  const cropParts = String(req.body?.crop ?? '').split(',').map(Number);
  const crop =
    cropParts.length === 4 && cropParts.every(n => Number.isFinite(n) && n >= 0 && n <= 1) && cropParts[2] > 0.02 && cropParts[3] > 0.02
      ? cropParts.map(n => n.toFixed(4)).join(',')
      : null;

  let upstream: Response;
  try {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(image.buffer)], { type: image.mimetype }), image.originalname || 'photo');
    if (crop) form.append('crop', crop);
    upstream = await fetch(`${env.PYTHON_VISION_URL!.replace(/\/$/, '')}/caption`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.PYTHON_VISION_TOKEN}` },
      signal: AbortSignal.timeout(60_000),
      body: form,
    });
  } catch {
    throw new HttpError(502, 'VISION_UNAVAILABLE', 'Photo search is temporarily unavailable. Please try again.');
  }
  if (!upstream.ok) {
    // Do not return service error details or the submitted image to the client.
    console.error(`[POST /search/image] Python vision service returned ${upstream.status}`);
    throw new HttpError(502, 'VISION_UNAVAILABLE', 'Photo search is temporarily unavailable. Please try again.');
  }

  const result: any = await upstream.json().catch(() => null);
  const query = typeof result?.query === 'string' ? result.query.trim().replace(/^['"`]|['"`]$/g, '').trim().slice(0, 120) : '';
  if (!query) {
    throw badRequest('We could not identify a product in that photo. Try a clearer photo.');
  }
  res.json({ query });
});

// ---------------------------------------------------------------------------
// Product details (15), variants (16), related (17), similar (18), pricing (20–21)
// ---------------------------------------------------------------------------
catalogRouter.get('/products/:idOrSlug', async (req, res) => {
  const key = String(req.params.idOrSlug);
  const byId = /^\d+$/.test(key);
  const p = await db.one<ProductRow & Record<string, any>>(
    `SELECT ${PRODUCT_PRICE_COLS}, p.ShortDescription, p.FullDescription, p.ProductVideoUrl, p.WarrantyInfo, p.WarrantyPeriod,
            p.Material, p.FinishType, p.HSNCode, p.productWeight, p.CountryOfOrigin, p.ManufacturerName, p.ManufacturerAddress,
            p.CompatibilityInfo, p.LowStockAlert, p.IsFeatured, p.IsTrending, p.IsNewArrival, b.BrandLogo,
            (SELECT MIN(COALESCE(NULLIF(v.OfferPrice, 0), v.Price)) FROM ProductVariants v WHERE v.ProductId = p.Id AND ISNULL(v.Status, 1) = 1) AS MinVariantPrice
     FROM Products p LEFT JOIN Brands b ON b.Id = p.BrandId
     WHERE ${byId ? 'p.Id = @key' : 'p.ProductSlug = @key'} AND ISNULL(p.Status, 1) = 1`,
    { key: byId ? Number(key) : key },
  );
  if (!p) throw notFound('Product not found');
  const id = p.Id;
  const user = req.user?.kind === 'app' ? req.user : undefined;

  const [images, variants, variantImages, attributes, tags, seo, categories, rating, reviews, wholesale] = await Promise.all([
    db.query(`SELECT ImageUrl AS url, AltText AS alt, TitleText AS title, ISNULL(IsDefault, 0) AS isDefault
              FROM ProductImages WHERE ProductId = @id ORDER BY ISNULL(IsDefault, 0) DESC, Id`, { id }),
    db.query<VariantRow>(`SELECT ${VARIANT_COLS} FROM ProductVariants v WHERE v.ProductId = @id AND ISNULL(v.Status, 1) = 1 ORDER BY v.Id`, { id }),
    db.query<{ VariantId: number; ImageUrl: string }>(
      `SELECT vi.VariantId, vi.ImageUrl FROM ProductVariantImages vi JOIN ProductVariants v ON v.Id = vi.VariantId WHERE v.ProductId = @id ORDER BY vi.Id`, { id }),
    db.query<{ name: string; value: string }>(
      `SELECT a.AttributeName AS name, pav.AttributeValue AS value FROM ProductAttributeValues pav
       JOIN Attributes a ON a.Id = pav.AttributeId WHERE pav.ProductId = @id ORDER BY a.AttributeName`, { id }),
    db.query<{ TagName: string }>(`SELECT TagName FROM ProductTags WHERE ProductId = @id ORDER BY Id`, { id }),
    db.one(`SELECT TOP 1 MetaTitle AS metaTitle, MetaKeywords AS metaKeywords, MetaDescription AS metaDescription FROM ProductSEO WHERE ProductId = @id ORDER BY Id DESC`, { id }),
    db.query(`SELECT c.Id AS id, c.CategoryName AS name FROM ProductCategories pc JOIN Category c ON c.Id = pc.CategoryId WHERE pc.ProductId = @id`, { id }),
    db.one<{ avg: number | null; count: number }>(
      `SELECT CAST(AVG(CAST(Rating AS decimal(5, 2))) AS decimal(3, 1)) AS avg, COUNT(*) AS count FROM ProductReviews WHERE ProductId = @id AND Status = 1`, { id }),
    // Reviewer first name only — no other customer data leaves the API.
    db.query(`SELECT TOP 5 r.Rating AS rating, r.ReviewText AS text, r.ReviewDate AS date,
                     LEFT(ISNULL(c.FullName, 'HARDVO customer'), CHARINDEX(' ', ISNULL(c.FullName, 'HARDVO customer') + ' ') - 1) AS author
              FROM ProductReviews r LEFT JOIN Customer c ON c.Id = r.CustomerId
              WHERE r.ProductId = @id AND r.Status = 1 ORDER BY r.ReviewDate DESC`, { id }),
    db.query(`SELECT MinQty AS minQty, MaxQty AS maxQty, Price AS price FROM ProductWholesalePricing WHERE ProductId = @id ORDER BY MinQty`, { id }),
  ]);

  const epp = await loadPartnerPrices(db, user, [id]);
  const inv = variants.length ? new Map<number, number>() : await inventoryStock(db, [id]);
  const productStock = variants.length ? variants.reduce((s, v) => s + Number(v.Quantity ?? 0), 0) : inv.has(id) ? inv.get(id)! : null;

  const specs: [string, string][] = attributes.map(a => [a.name, a.value]);
  const extra: [string, unknown][] = [
    ['Brand', p.BrandName], ['SKU', p.SKU], ['Material', p.Material], ['Finish', p.FinishType], ['Weight', p.productWeight],
    ['Warranty', p.WarrantyPeriod ?? p.WarrantyInfo], ['Country of origin', p.CountryOfOrigin], ['Manufacturer', p.ManufacturerName], ['HSN code', p.HSNCode],
  ];
  for (const [k, v] of extra) if (v && !specs.some(s => s[0].toLowerCase() === k.toLowerCase())) specs.push([k, String(v)]);

  res.json({
    id,
    name: p.ProductName,
    slug: p.ProductSlug,
    sku: p.SKU,
    brand: p.BrandId ? { id: p.BrandId, name: p.BrandName, logo: p.BrandLogo } : null,
    categories,
    images: images.length ? images : p.MainImage ? [{ url: p.MainImage, alt: p.ProductName, isDefault: true }] : [],
    videoUrl: p.ProductVideoUrl,
    shortDescription: htmlToText(p.ShortDescription),
    description: htmlToText(p.FullDescription),
    compatibility: htmlToText(p.CompatibilityInfo),
    warranty: p.WarrantyInfo,
    manufacturer: p.ManufacturerName ? { name: p.ManufacturerName, address: p.ManufacturerAddress } : null,
    specs,
    tags: tags.map(t => t.TagName),
    ...computePrice(p, null, user, epp),
    // Availability flag only — the exact quantity is kept internal (never sent to the app).
    inStock: isAvailable(productStock, 1),
    variants: variants.map(v => {
      const stock = Number(v.Quantity ?? 0);
      return {
        id: v.Id,
        label: variantLabel(v),
        name: v.VariantName,
        value: v.VariantValue,
        color: v.Color,
        size: v.Size,
        sku: v.SKU,
        images: variantImages.filter(i => i.VariantId === v.Id).map(i => i.ImageUrl),
        ...computePrice(p, v, user, epp),
        inStock: stock > 0,
      };
    }),
    wholesalePricing: wholesale,
    rating: { average: rating?.avg === null || rating?.avg === undefined ? null : Number(rating.avg), count: rating?.count ?? 0 },
    reviews,
    delivery: { fee: env.DELIVERY_FEE, freeAbove: env.FREE_DELIVERY_AT },
    seo,
  });
});

catalogRouter.get('/products/:id/related', async (req, res) => {
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  res.json(await listProducts(db, { relatedTo: id, sort: 'popular', pageSize: 12 }, req.user?.kind === 'app' ? req.user : undefined));
});

catalogRouter.get('/products/:id/similar', async (req, res) => {
  const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
  res.json(await listProducts(db, { similarTo: id, sort: 'popular', pageSize: 12 }, req.user?.kind === 'app' ? req.user : undefined));
});

// ---------------------------------------------------------------------------
// 3D Store (28–30). Add-to-cart from 3D uses the same /cart endpoints (31).
// ---------------------------------------------------------------------------
async function store3dSections() {
  const cats = await db.query<{ Id: number; CategoryName: string; CategoryImage: string | null; CategoryIcon: string | null }>(
    `SELECT Id, CategoryName, CategoryImage, CategoryIcon FROM Category WHERE ISNULL(Status, 1) = 1 ORDER BY Id`,
  );
  const name = (c: { CategoryName: string }) => (c.CategoryName ?? '').toLowerCase();
  const matches = (k: string) => [
    ...cats.filter(c => name(c) === k),
    ...cats.filter(c => name(c).startsWith(k)),
    ...cats.filter(c => name(c).includes(k)),
  ];
  const used = new Set<number>();
  return STORE_3D_SECTIONS.map(section => {
    const all = section.keywords.flatMap(matches);
    // Prefer a category no earlier section took; fall back to a shared one (e.g. Plumbing + Bathroom live in one category).
    const cat = all.find(c => !used.has(c.Id)) ?? all[0];
    if (cat) used.add(cat.Id);
    return { key: section.name.toLowerCase(), name: section.name, categoryId: cat?.Id ?? null, categoryName: cat?.CategoryName ?? null, image: cat?.CategoryImage ?? null, icon: cat?.CategoryIcon ?? null };
  });
}

catalogRouter.get('/store3d/sections', async (_req, res) => {
  res.json({ items: await store3dSections() });
});

catalogRouter.get('/store3d/sections/:key/products', async (req, res) => {
  const key = String(req.params.key).toLowerCase();
  const section = (await store3dSections()).find(s => s.key === key);
  if (!section) throw notFound('3D store section not found');
  if (!section.categoryId) return res.json({ section, page: 1, pageSize: 0, total: 0, items: [] });
  const q = parse(pageQuery, req.query);
  res.json({ section, ...(await listProducts(db, { categoryId: section.categoryId, sort: 'popular', ...q }, req.user?.kind === 'app' ? req.user : undefined)) });
});
