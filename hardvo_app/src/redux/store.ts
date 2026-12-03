/**
 * Redux store: an API response cache, saved on the device.
 *
 * Screens render the last saved response straight away (no loader), then refresh it in the background;
 * the store is only updated when the server sends something different, so nothing re-renders otherwise.
 * Responses are stored raw (as the API sent them) and mapped on read, so the shapes stay JSON-safe.
 *
 * Keys: "<audience>:..." for catalog data whose prices depend on who is looking (g = guest,
 * c = customer, p = partner), "me:..." for the signed-in user's own data (cleared on logout).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { configureStore, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { TypedUseSelectorHook, useDispatch, useSelector } from 'react-redux';

const STORAGE_KEY = 'hardvo.cache.v1';
/** Most recently fetched entries kept on the device. */
const MAX_ENTRIES = 150;

export type CacheEntry = { raw: unknown; at: number; json: string };
type CacheState = { entries: Record<string, CacheEntry>; hydrated: boolean };

const initialState: CacheState = { entries: {}, hydrated: false };

const cacheSlice = createSlice({
  name: 'cache',
  initialState,
  reducers: {
    hydrate(state, a: PayloadAction<Record<string, CacheEntry>>) {
      // Anything fetched before hydration finished is newer — keep it.
      state.entries = { ...a.payload, ...state.entries };
      state.hydrated = true;
    },
    put(state, a: PayloadAction<{ key: string; raw: unknown; json: string }>) {
      state.entries[a.payload.key] = { raw: a.payload.raw, json: a.payload.json, at: Date.now() };
    },
    remove(state, a: PayloadAction<string>) {
      delete state.entries[a.payload];
    },
    clearPrefix(state, a: PayloadAction<string>) {
      for (const k of Object.keys(state.entries)) if (k.startsWith(a.payload)) delete state.entries[k];
    },
  },
});

export const cacheActions = cacheSlice.actions;

export const store = configureStore({
  reducer: { cache: cacheSlice.reducer },
  // Entries hold large API payloads; the dev-only checks would deep-walk them on every action.
  middleware: gdm => gdm({ serializableCheck: false, immutableCheck: false }),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export const useAppDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;

/** Last saved response for a key (or undefined). */
export const cached = <T = any>(key: string) => store.getState().cache.entries[key]?.raw as T | undefined;

/** Save a response — skipped (no re-render) when it is identical to what is already stored. Returns true if it changed. */
export function saveResponse(key: string, raw: unknown) {
  const json = JSON.stringify(raw);
  if (store.getState().cache.entries[key]?.json === json) return false;
  store.dispatch(cacheActions.put({ key, raw, json }));
  return true;
}

/** Load the saved cache from the device (call once before the first screen renders). */
export async function hydrateCache() {
  let saved: Record<string, CacheEntry> = {};
  try {
    const text = await AsyncStorage.getItem(STORAGE_KEY);
    if (text) {
      const parsed = JSON.parse(text) as Record<string, { raw: unknown; at: number }>;
      for (const [k, v] of Object.entries(parsed)) saved[k] = { raw: v.raw, at: v.at, json: JSON.stringify(v.raw) };
    }
  } catch {
    saved = {};
  }
  store.dispatch(cacheActions.hydrate(saved));
}

// Persist (debounced) — newest entries only, so the saved file stays small.
let timer: ReturnType<typeof setTimeout> | null = null;
let lastEntries: CacheState['entries'] | null = null;
store.subscribe(() => {
  const { entries, hydrated } = store.getState().cache;
  if (!hydrated || entries === lastEntries) return;
  lastEntries = entries;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    const keep = Object.entries(store.getState().cache.entries)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, MAX_ENTRIES)
      .map(([k, v]) => [k, { raw: v.raw, at: v.at }]);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(keep))).catch(() => undefined);
  }, 800);
});
