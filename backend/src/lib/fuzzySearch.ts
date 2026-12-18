/** Hinglish / English filler people type or say around a product name ("toilet seat dikhao", "bhai ek jet spray chahiye"). */
const FILLER = new Set([
  'bhai', 'bhaiya', 'ji', 'yaar', 'kya', 'hai', 'hain', 'ek', 'koi', 'kuch', 'mujhe', 'mereko', 'chahiye', 'chaiye', 'chahie',
  'dikhao', 'dikha', 'dikhaiye', 'batao', 'dedo', 'do', 'please', 'plz', 'show', 'me', 'want', 'need', 'i', 'a', 'an', 'the',
  'milega', 'milegi', 'available', 'ka', 'ki', 'ke', 'ko', 'se', 'mein',
]);

/** Words that only describe ("blue colour wala") and never name a product on their own. */
const DESCRIBER = new Set(['color', 'colour', 'colours', 'colors', 'rang', 'shade', 'wala', 'wali', 'wale', 'waala', 'waali', 'type', 'model', 'size', 'design', 'quality']);

/** The search text without filler / describer words (falls back to the original if nothing is left). */
export function cleanSearchText(q: string): string {
  const kept = q
    .trim()
    .split(/\s+/)
    .filter(w => {
      const k = w.toLowerCase().replace(/[^a-z0-9]/g, '');
      return !FILLER.has(k) && !DESCRIBER.has(k);
    });
  return (kept.join(' ') || q).trim();
}

/** Attribute words: colours, finishes, sizes / units and numbers. They refine a search, they don't define it. */
const COLORS = new Set([
  'red', 'blue', 'green', 'yellow', 'white', 'black', 'grey', 'gray', 'brown', 'pink', 'orange', 'purple', 'violet', 'cream',
  'ivory', 'silver', 'golden', 'gold', 'beige', 'maroon', 'navy', 'sky', 'teal', 'chrome', 'matt', 'matte', 'glossy', 'steel',
  'transparent', 'clear', 'dark', 'light', 'off', 'teracota', 'terracotta', 'lal', 'neela', 'nila', 'hara', 'peela', 'pila', 'safed', 'kala',
]);
const UNITS = /^(\d+([./]\d+)?(mm|cm|m|mtr|meter|inch|in|ft|feet|ltr|l|litre|liter|ml|kg|g|gm|w|watt|v|amp|a)?|mm|cm|mtr|meter|inch|ft|feet|ltr|litre|liter|ml|kg|gm|watt|amp)$/;
/** Hindi colour words → the English word used in product names. */
const COLOR_HI: Record<string, string> = { lal: 'red', neela: 'blue', nila: 'blue', hara: 'green', peela: 'yellow', pila: 'yellow', safed: 'white', kala: 'black' };

/** "taps" → "tap", "pipes" → "pipe", "brushes" → "brush" (LIKE '%tap%' then also finds "taps" in names). */
const stem = (w: string) => (w.length > 4 && /(ss|us)$/.test(w) ? w : w.length > 5 && /(shes|ches|xes)$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

/** Each attribute is a list of spellings, any of which counts ("9 watt" = 9watt / 9 watt / 9w). */
export type QueryWords = { core: string[]; attrs: string[][] };

/** How a unit is written in product names. */
const UNIT_FORMS: Record<string, string[]> = {
  watt: ['watt', 'w'], w: ['w', 'watt'], ltr: ['ltr', 'l', 'litre', 'liter'], l: ['l', 'ltr', 'litre'], litre: ['ltr', 'l', 'litre'], liter: ['ltr', 'l', 'litre'],
  kg: ['kg'], ml: ['ml'], mm: ['mm'], cm: ['cm'], inch: ['inch', 'in', '"'], in: ['inch', 'in'], ft: ['ft', 'feet'], feet: ['ft', 'feet'],
  mtr: ['mtr', 'meter', 'm'], meter: ['mtr', 'meter', 'm'], m: ['m', 'mtr', 'meter'], amp: ['amp', 'a'], a: ['a', 'amp'], gm: ['gm', 'g'], g: ['g', 'gm'],
};

/**
 * Splits the search into CORE words (what the product is: "paint", "toilet seat", "jet spray") and
 * ATTRIBUTES (blue, 20 ltr, 15 mm). Results must match the core; attributes only lift the better matches.
 * A number followed by its unit is one attribute ("9 watt" matches "9W" and "9Watt").
 * With no core word ("blue") the attributes are treated as core.
 */
export function analyzeQuery(q: string): QueryWords {
  const words = [...new Set(q.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}./]*/gu) ?? [])]
    .map(w => w.replace(/[./]+$/, ''))
    .filter(w => w.length >= 2 || /\d/.test(w))
    .slice(0, 8);
  const attrs: string[][] = [];
  const core: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    const joined = w.match(/^(\d+(?:[./]\d+)?)([a-z]+)$/); // "9w", "20ltr"
    if (/^\d+([./]\d+)?$/.test(w) && next && UNIT_FORMS[next]) {
      attrs.push(UNIT_FORMS[next].flatMap(u => [`${w}${u}`, `${w} ${u}`]));
      i++;
    } else if (joined && UNIT_FORMS[joined[2]]) {
      attrs.push(UNIT_FORMS[joined[2]].flatMap(u => [`${joined[1]}${u}`, `${joined[1]} ${u}`]));
    } else if (COLORS.has(w)) {
      attrs.push([COLOR_HI[w] ?? w]);
    } else if (UNITS.test(w)) {
      attrs.push([w]);
    } else {
      core.push(stem(w));
    }
  }
  return core.length ? { core, attrs } : { core: attrs.map(a => a[0]), attrs: [] };
}

/**
 * Parts and accessories: "Paint Brush" is not what someone searching "paint" wants first, nor "Tap Connector"
 * for "tap". Products named with one of these (and the word wasn't searched) rank below the main item.
 */
export const ACCESSORY_WORDS = [
  'brush', 'roller', 'connector', 'cover', 'hinge', 'holder', 'stand', 'nut', 'filter', 'jali', 'washer', 'clip', 'clamp',
  'bracket', 'adapter', 'adaptor', 'cap', 'plug', 'spare', 'cartridge', 'key', 'box', 'plate', 'spindle', 'seal', 'tape',
  'remover', 'stainer', 'sand', 'putty', 'primer', 'thinner', 'socket', 'reducer', 'elbow', 'tee', 'bend', 'coupler', 'union',
];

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
