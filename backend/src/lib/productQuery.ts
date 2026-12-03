/**
 * One listing query for every product grid: category listing (14), home sections (8–10), search (22–24),
 * related / similar (17–18), 3D store sections (29).
 */
import type { Db } from '../db/pool';
import { inList } from '../db/pool';
import type { AppPrincipal } from './auth';
import { computePrice, CUSTOMER_PRICE_EXPR, isAvailable, loadPartnerPrices, PRODUCT_PRICE_COLS, STOCK_APPLY_SQL, STOCK_EXPR, type ProductRow } from './pricing';
import { fuzzyProductMatch } from './fuzzySearch';

export type ListFilter = {
  q?: string;
  categoryId?: number;
  subCategoryId?: number;
  brandIds?: number[];
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  featured?: boolean;
  trending?: boolean;
  newArrival?: boolean;
  relatedTo?: number;
  /** Only products that can be added to cart (price > 0) — used for home sections. */
  pricedOnly?: boolean;
  /** Put in-stock (or untracked) products before out-of-stock ones — home rails. */
  inStockFirst?: boolean;
  similarTo?: number;
  sort?: 'relevance' | 'price_asc' | 'price_desc' | 'newest' | 'name_asc' | 'popular' | 'rating';
  page?: number;
  pageSize?: number;
};

/** Escape LIKE wildcards. */
const likeEscape = (s: string) => s.replace(/[\[%_]/g, m => `[${m}]`);

/** Matches a numeric id inside a comma-separated nvarchar column (Products.CategoryId / SubCategoryId). */
const csvHas = (col: string, param: string) =>
  `(',' + REPLACE(ISNULL(${col}, ''), ' ', '') + ',') LIKE '%,' + CAST(${param} AS nvarchar(20)) + ',%'`;

export async function listProducts(dbx: Db, f: ListFilter, user: AppPrincipal | undefined) {
  const params: Record<string, unknown> = {};
  const where: string[] = ['ISNULL(p.Status, 1) = 1'];

  if (f.q?.trim()) {
    params.q = `%${likeEscape(f.q.trim())}%`;
    params.qStart = `${likeEscape(f.q.trim())}%`;
    const fuzzy = fuzzyProductMatch(f.q);
    Object.assign(params, fuzzy.params);
    where.push(`(p.ProductName LIKE @q OR p.SKU LIKE @q OR p.SearchKeywords LIKE @q OR p.Tags LIKE @q
      OR p.AISearchLabels LIKE @q OR b.BrandName LIKE @q
      OR EXISTS (SELECT 1 FROM ProductVariants sv WHERE sv.ProductId = p.Id AND sv.SKU LIKE @q)
      OR EXISTS (SELECT 1 FROM ProductTags t WHERE t.ProductId = p.Id AND t.TagName LIKE @q)
      OR EXISTS (SELECT 1 FROM ProductCategories pc JOIN Category c ON c.Id = pc.CategoryId
                 WHERE pc.ProductId = p.Id AND c.CategoryName LIKE @q)
      OR ${fuzzy.sql})`);
  }
  if (f.categoryId) {
    params.cat = f.categoryId;
    where.push(`(EXISTS (SELECT 1 FROM ProductCategories pc WHERE pc.ProductId = p.Id AND pc.CategoryId = @cat) OR ${csvHas('p.CategoryId', '@cat')})`);
  }
  if (f.subCategoryId) {
    params.sub = f.subCategoryId;
    where.push(csvHas('p.SubCategoryId', '@sub'));
  }
  if (f.brandIds?.length) where.push(`p.BrandId IN (${inList('br', f.brandIds, params)})`);
  if (f.featured) where.push('p.IsFeatured = 1');
  if (f.trending) where.push('p.IsTrending = 1');
  if (f.newArrival) where.push('p.IsNewArrival = 1');
  if (f.relatedTo) {
    params.rel = f.relatedTo;
    where.push(`p.Id <> @rel AND EXISTS (SELECT 1 FROM ProductCategories a JOIN ProductCategories o ON o.CategoryId = a.CategoryId
                                         WHERE a.ProductId = @rel AND o.ProductId = p.Id)`);
  }
  if (f.similarTo) {
    params.sim = f.similarTo;
    where.push(`p.Id <> @sim AND EXISTS (SELECT 1 FROM Products s WHERE s.Id = @sim AND (
                  (s.BrandId IS NOT NULL AND s.BrandId = p.BrandId) OR
                  (NULLIF(s.SubCategoryId, '') IS NOT NULL AND s.SubCategoryId = p.SubCategoryId)))`);
  }

  // Zero-price products (ProductsType 'Offline') are listed like on the website and shown as "Price on request".
  const outer: string[] = [];
  if (f.pricedOnly) outer.push('ListPrice > 0');
  if (f.minPrice !== undefined) (params.minP = f.minPrice), outer.push('ListPrice >= @minP');
  if (f.maxPrice !== undefined) (params.maxP = f.maxPrice), outer.push('ListPrice <= @maxP');
  if (f.inStock) outer.push('(Stock IS NULL OR Stock > 0)');

  const order = {
    relevance: f.q ? `CASE WHEN ProductName LIKE @qStart THEN 0 WHEN ProductName LIKE @q THEN 1 ELSE 2 END, SearchPriority DESC, Id DESC` : `SearchPriority DESC, Id DESC`,
    price_asc: 'CASE WHEN ListPrice > 0 THEN 0 ELSE 1 END, ListPrice ASC, Id DESC',
    price_desc: 'CASE WHEN ListPrice > 0 THEN 0 ELSE 1 END, ListPrice DESC, Id DESC',
    newest: 'CreatedDate DESC, Id DESC',
    name_asc: 'ProductName ASC, Id',
    popular: 'IsTrending DESC, SearchPriority DESC, Id DESC',
    rating: 'Rating DESC, Reviews DESC, Id DESC',
  }[f.sort ?? 'relevance'];

  const orderBy = f.inStockFirst ? `CASE WHEN Stock IS NULL OR Stock > 0 THEN 0 ELSE 1 END, ${order}` : order;
  const page = f.page ?? 1;
  const pageSize = f.pageSize ?? 20;
  params.off = (page - 1) * pageSize;
  params.ps = pageSize;

  const rows = await dbx.query<ProductRow & { ListPrice: number | null; Stock: number | null; VariantCount: number; Rating: number | null; Reviews: number; Total: number }>(
    `WITH base AS (
       SELECT ${PRODUCT_PRICE_COLS}, p.SearchPriority, p.CreatedDate, p.IsFeatured, p.IsTrending, p.IsNewArrival,
              pv.VariantCount, pv.MinVariantPrice,
              ${CUSTOMER_PRICE_EXPR} AS ListPrice, ${STOCK_EXPR} AS Stock,
              rv.Rating, ISNULL(rv.Reviews, 0) AS Reviews,
              COALESCE(NULLIF(p.MainImage, ''), img.ImageUrl) AS CardImage
       FROM Products p
       LEFT JOIN Brands b ON b.Id = p.BrandId
       ${STOCK_APPLY_SQL}
       OUTER APPLY (SELECT CAST(AVG(CAST(r.Rating AS decimal(5, 2))) AS decimal(3, 1)) AS Rating, COUNT(*) AS Reviews
                    FROM ProductReviews r WHERE r.ProductId = p.Id AND r.Status = 1) rv
       OUTER APPLY (SELECT TOP 1 i.ImageUrl FROM ProductImages i WHERE i.ProductId = p.Id ORDER BY ISNULL(i.IsDefault, 0) DESC, i.Id) img
       WHERE ${where.join(' AND ')}
     )
     SELECT *, COUNT(*) OVER () AS Total FROM base
     ${outer.length ? `WHERE ${outer.join(' AND ')}` : ''}
     ORDER BY ${orderBy}
     OFFSET @off ROWS FETCH NEXT @ps ROWS ONLY`,
    params,
  );

  const epp = await loadPartnerPrices(dbx, user, rows.map(r => r.Id));
  return {
    page,
    pageSize,
    total: rows[0]?.Total ?? 0,
    items: rows.map(r => productCard(r, user, epp)),
  };
}

export function productCard(r: any, user: AppPrincipal | undefined, epp: Map<string, number>) {
  const price = computePrice(r, null, user, epp);
  const stock = r.Stock === null || r.Stock === undefined ? null : Number(r.Stock);
  return {
    id: r.Id,
    name: r.ProductName,
    slug: r.ProductSlug,
    sku: r.SKU,
    brand: r.BrandName ? { id: r.BrandId, name: r.BrandName } : null,
    image: r.CardImage ?? r.MainImage ?? null,
    ...price,
    hasVariants: Number(r.VariantCount ?? 0) > 0,
    priceFrom: Number(r.VariantCount ?? 0) > 0 && !r.SalePrice,
    // Only an availability flag leaves the API — the exact quantity stays on the server.
    inStock: isAvailable(stock, 1),
    rating: r.Rating === null || r.Rating === undefined ? null : Number(r.Rating),
    reviews: Number(r.Reviews ?? 0),
    tags: [r.IsFeatured && 'featured', r.IsTrending && 'popular', r.IsNewArrival && 'recommended'].filter(Boolean),
  };
}
