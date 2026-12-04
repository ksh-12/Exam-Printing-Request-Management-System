import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { errorMessage } from '@/services/api';
import { cachedFetch, peekApiCache } from '@/services/requestCache';

type Options = {
  /** Shared cache key — pass the same string for identical queries. */
  key?: string;
  /** How long a cached response counts as fresh (ms). Default 30s. */
  ttlMs?: number;
};

/**
 * Loads data from the API and exposes loading, error, and reload state.
 *
 * With `key`, revisiting a screen renders the cached data instantly — no
 * spinner — and only refetches when the entry is stale. `reload()` (pull to
 * refresh, polling, post-action) always goes to the network.
 */
export function useApiData<T>(loader: () => Promise<T>, deps: unknown[] = [], opts?: Options) {
  const key = opts?.key;
  const ttlMs = opts?.ttlMs ?? 30_000;
  const seeded = key !== undefined && peekApiCache(key) !== undefined;
  const [data, setData] = useState<T | null>(() => (seeded ? (peekApiCache<T>(key as string) as T) : null));
  const [loading, setLoading] = useState(!seeded);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps);

  const run = useCallback(
    async (force: boolean) => {
      const current = ++requestId.current;
      setError(null);
      try {
        const result = key ? await cachedFetch<T>(key, load, force ? 0 : ttlMs) : await load();
        if (current === requestId.current) setData(result);
      } catch (e) {
        if (current === requestId.current) setError(errorMessage(e));
      } finally {
        if (current === requestId.current) setLoading(false);
      }
    },
    [key, ttlMs, load],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    await run(true);
  }, [run]);

  // Loads on mount and soft-revalidates whenever the screen regains focus.
  // Fresh cache hits resolve instantly; a mutation clears the cache so
  // returning from a detail/action screen shows updated rows.
  useFocusEffect(
    useCallback(() => {
      void run(false);
    }, [run]),
  );

  return { data, loading, error, reload };
}
