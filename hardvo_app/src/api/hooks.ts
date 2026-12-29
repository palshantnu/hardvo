import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { errorMessage } from './client';
import { saveResponse, useAppSelector } from '../redux/store';
import { useStore } from '../store';

/** Runs `fn` when `deps` change; exposes data / loading / error / reload. Stale responses are ignored. Not cached — for live values (prices at checkout). */
export function useApi<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; loading: boolean; error?: string }>({ loading: true });
  const [tick, reload] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    let alive = true;
    setState(s => ({ data: s.data, loading: true }));
    fn().then(
      data => alive && setState({ data, loading: false }),
      e => alive && setState({ loading: false, error: errorMessage(e) }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload };
}

/** Whose prices the catalog shows: g = guest, c = customer, p = partner. Prefix for catalog cache keys. */
export function useAudience() {
  const { loggedIn, isPartner } = useStore();
  return isPartner ? 'p' : loggedIn ? 'c' : 'g';
}

/**
 * Cached API data (Redux, saved on the device):
 * - shows the last saved response immediately — `loading` is true only when nothing is saved yet;
 * - fetches in the background every time the key is used; Redux changes only if the response differs.
 * `fetchRaw` returns the API's JSON as-is; `map` turns it into what the screen uses.
 * `key: null` skips loading.
 */
export function useCachedApi<R, T>(key: string | null, fetchRaw: () => Promise<R>, map: (raw: R) => T) {
  const raw = useAppSelector(s => (key ? s.cache.entries[key]?.raw : undefined)) as R | undefined;
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string>();
  const [tick, reload] = useReducer((x: number) => x + 1, 0);
  const fns = useRef({ fetchRaw, map });
  fns.current = { fetchRaw, map };

  // A saved response the mapper can't read (null body, old shape) counts as "nothing saved" instead of crashing the screen.
  const data = useMemo(() => {
    if (raw == null) return undefined;
    try {
      return fns.current.map(raw);
    } catch {
      return undefined;
    }
  }, [raw]);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    setFetching(true);
    setError(undefined);
    fns.current
      .fetchRaw()
      .then(
        r => {
          // Empty body (204 / unparsable JSON): keep what is saved rather than overwrite it with null.
          if (r != null) saveResponse(key, r);
        },
        e => alive && setError(errorMessage(e)),
      )
      .finally(() => alive && setFetching(false));
    return () => {
      alive = false;
    };
  }, [key, tick]);

  return {
    data,
    /** Nothing to show yet and a request is in flight. */
    loading: fetching && raw === undefined,
    /** A background refresh is running (data may be on screen). */
    refreshing: fetching,
    /** Only reported when there is nothing saved to show instead. */
    error: raw === undefined ? error : undefined,
    reload,
  };
}
