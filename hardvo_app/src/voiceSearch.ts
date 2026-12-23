import { NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

type VoiceSearchNative = {
  startListening: (locale: string) => Promise<void>;
  stopListening: () => Promise<void> | void;
  destroy: () => void;
};

export type VoiceResult = { transcript: string; isFinal: boolean };
export type VoiceError = { message: string };

const native = NativeModules.VoiceSearch as VoiceSearchNative | undefined;
export const voiceSearchEvents = native ? new NativeEventEmitter(native as any) : null;

export async function startVoiceSearch(locale: string = 'en-IN') {
  if (!native) throw new Error('Voice search is unavailable. Rebuild the app and try again.');
  if (Platform.OS === 'android') {
    const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: 'Microphone access',
      message: 'HARDVO uses your microphone to search for products when you speak.',
      buttonPositive: 'Allow',
      buttonNegative: 'Cancel',
    });
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
      throw new Error('Allow microphone access to use voice search.');
    }
  }
  await native.startListening(locale);
}

export const stopVoiceSearch = () => native?.stopListening();
export const destroyVoiceSearch = () => native?.destroy();

/**
 * Conversational filler / stop words to drop from a spoken query (Hinglish + English), so a sentence like
 * "bhaiya tape hain kya" becomes just "tape" before searching.
 */
const STOP = new Set([
  'bhaiya', 'bhai', 'bhaai', 'ji', 'yaar', 'yr', 'suno', 'sun', 'arre', 'are', 'accha', 'acha', 'achha',
  'hello', 'hi', 'haan', 'han', 'ha', 'haanji',
  'kya', 'hai', 'hain', 'he', 'ho', 'h', 'hoga', 'hogi', 'hona', 'honge',
  'chahiye', 'chaiye', 'chahie', 'mangta', 'manga', 'milega', 'milegi', 'milta', 'available',
  'dikhao', 'dikha', 'dikhaiye', 'dekhna', 'dekho', 'batao', 'bata', 'bataiye', 'dedo', 'de', 'do', 'dena', 'dedena',
  'mujhe', 'muje', 'mereko', 'mere', 'liye', 'ko', 'ka', 'ke', 'ki', 'se', 'me', 'mein', 'par', 'pe', 'pr',
  'ye', 'yeh', 'wo', 'woh', 'is', 'us', 'ek', 'koi', 'kuch', 'thoda', 'zara', 'jara',
  'please', 'plz', 'pls', 'i', 'want', 'need', 'you', 'have', 'got', 'any', 'some', 'a', 'an', 'the', 'show', 'for', 'of', 'are',
  'price', 'rate', 'kitne', 'kitna', 'kaise',
]);

/** Common Hindi / spoken hardware words → the English word the catalogue actually uses. */
const SYNONYMS: Record<string, string> = {
  nal: 'tap', nall: 'tap', nul: 'tap', tooti: 'tap', toti: 'tap', tuti: 'tap',
  batti: 'bulb', bati: 'bulb',
  taar: 'wire', tar: 'wire',
  paana: 'spanner', pana: 'spanner', panna: 'spanner',
  pech: 'screw', pecha: 'screw', pecc: 'screw',
  kabza: 'hinge', kabja: 'hinge',
  taala: 'lock', tala: 'lock',
  paip: 'pipe',
  rangai: 'paint', rang: 'paint',
  // Android's Hindi speech recognizer often answers in Devanagari.
  'नल': 'tap', 'टोटी': 'tap', 'बत्ती': 'bulb', 'बल्ब': 'bulb', 'तार': 'wire', 'पाइप': 'pipe', 'पेंच': 'screw',
  'ताला': 'lock', 'कब्जा': 'hinge', 'रंग': 'paint', 'पेंट': 'paint', 'टेप': 'tape', 'स्विच': 'switch', 'पंखा': 'fan',
};

/** Devanagari filler words (same idea as STOP). */
const STOP_HI = new Set([
  'भैया', 'भाई', 'जी', 'यार', 'क्या', 'है', 'हैं', 'हो', 'चाहिए', 'चाहिये', 'मिलेगा', 'मिलेगी', 'दिखाओ', 'बताओ',
  'दे', 'दो', 'दीजिए', 'मुझे', 'मेरे', 'लिए', 'को', 'का', 'के', 'की', 'से', 'में', 'पर', 'ये', 'यह', 'वो', 'एक', 'कोई', 'कुछ',
]);

/** True when a and b differ by at most one inserted, deleted, changed or swapped-adjacent letter. */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const diff = [...a].map((c, k) => (c === b[k] ? -1 : k)).filter(k => k >= 0);
    // "dikaho" vs "dikhao": two neighbouring letters swapped
    if (diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]) return true;
  }
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * Filler words that speech recognition often mishears ("dikhao" → "dihao", "chahiye" → "chahye").
 * Hand-picked: words like "hello", "price" or "honge" are left out because one letter away are real
 * products / brands ("cello", "prince", "hinge"). Checked against every word in the live catalogue.
 */
const FUZZY_STOP = [
  'dikhao', 'dikhaiye', 'dikhana', 'dikhado', 'chahiye', 'chahie', 'chaiye', 'bhaiya', 'bhaiyya',
  'milega', 'milegi', 'bataiye', 'batao', 'mangta', 'available', 'please', 'dekhna', 'mereko', 'haanji',
];

/**
 * Filler word, or a slightly misheard long filler word. Short words are matched exactly only, so product
 * words like "gate", "line" or "seat" are never mistaken for filler.
 */
const isFiller = (w: string) =>
  STOP.has(w) || STOP_HI.has(w) || (!SYNONYMS[w] && w.length >= 5 && !/\d/.test(w) && FUZZY_STOP.some(s => oneEditApart(w, s)));

/**
 * Pulls the product keyword(s) out of a spoken sentence.
 *  "bhaiya tape hain kya"  -> "tape"
 *  "nal hai kya"           -> "tap"
 *  "mujhe 15 mm pipe chahiye" -> "15 mm pipe"
 * Falls back to the raw text if nothing meaningful is left.
 */
export function cleanVoiceQuery(raw: string): string {
  const words = (raw || '')
    .toLowerCase()
    // Drop punctuation but keep letters, numbers, Devanagari vowel signs (\p{M}) and decimals like "1.5".
    .replace(/(\d)[.,](?=\d)/g, '$1\u0000')
    .replace(/[^\p{L}\p{M}\p{N}\s\u0000]/gu, ' ')
    .replace(/\u0000/g, '.')
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter(w => !isFiller(w)).map(w => SYNONYMS[w] ?? w);
  const cleaned = kept.join(' ').trim();
  return cleaned || raw.trim();
}
