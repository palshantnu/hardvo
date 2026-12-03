/** Token-level fuzzy product matching. Product aliases belong in Products.SearchKeywords. */
export function fuzzyTerms(query: string): string[] {
  const normalized = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return [...new Set(normalized.match(/[a-z0-9]{3,}/g) ?? [])].slice(0, 8);
}

/** Match every query token against a product name, brand, or searchable alias. */
export function fuzzyProductMatch(query: string, prefix = 'fuzzy') {
  const terms = fuzzyTerms(query);
  const params: Record<string, string> = {};
  const matches = terms.map((term, index) => {
    const key = `${prefix}${index}`;
    const alias = `${prefix}word${index}`;
    params[key] = term;
    return `EXISTS (
      SELECT 1 FROM STRING_SPLIT(CONCAT(
        ISNULL(p.ProductName, ''), ' ', ISNULL(b.BrandName, ''), ' ',
        REPLACE(REPLACE(ISNULL(p.SearchKeywords, ''), ',', ' '), '|', ' '), ' ',
        REPLACE(REPLACE(ISNULL(p.Tags, ''), ',', ' '), '|', ' '), ' ',
        REPLACE(REPLACE(ISNULL(p.AISearchLabels, ''), ',', ' '), '|', ' ')
      ), ' ') ${alias}
      WHERE LEN(${alias}.value) >= 3 AND DIFFERENCE(${alias}.value, @${key}) >= 3
    )`;
  });
  return { sql: matches.length ? `(${matches.join(' AND ')})` : '(1 = 0)', params };
}
