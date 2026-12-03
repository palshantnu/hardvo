/**
 * HARDVO theme: matte black + logo yellow.
 * Brand yellow is sampled from the official logo (#F6B500). Blacks are soft charcoals
 * (never pure #000) with low-contrast borders and no gloss, for a matte finish.
 * Every screen reads colours from here, so the theme can be changed in this one file.
 */
export const C = {
  // Surfaces
  bg: '#141414',
  /** Secondary screen background (account, wallet, success) */
  black: '#101010',
  card: '#1C1C1C',
  card2: '#181818',
  input: '#181818',
  /** Neutral backdrop behind product illustrations */
  tile: '#202020',
  raised: '#333333',
  border: '#2B2B2B',
  line: '#242424',
  faint: '#4A4A4A',

  // Brand
  yellow: '#F6B500',
  /** Tinted surface behind brand icons */
  yellowDim: '#2B2410',
  /** Body text on tinted yellow surfaces */
  yellowSoft: '#E6CB80',
  /** Yellow used for text and icons */
  accent: '#F6B500',
  tint: '#1F1A0C',
  tintBorder: '#3F3416',
  tintStrong: '#6B5520',

  // Text
  text: '#F3F3EF',
  textSoft: '#D9D9D3',
  muted: '#A1A19A',
  dim: '#6C6C66',
  /** Text on yellow */
  dark: '#111111',

  // Status
  green: '#4ADE80',
  red: '#F87171',
  okBg: '#11241A',
  errBg: '#261313',
  errBorder: '#5A2020',

  // Maps & overlays
  map: '#1A1A1A',
  road: '#262626',
  roadMain: '#2E2E2E',
  overlay: 'rgba(24,24,24,0.94)',
  overlaySoft: 'rgba(16,16,16,0.7)',
  statusBar: 'light-content' as 'light-content' | 'dark-content',
};

export const rupee = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
