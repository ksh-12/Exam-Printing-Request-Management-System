/**
 * Tiny in-memory cache for GET responses.
 *
 * - a fresh hit (within ttlMs) resolves instantly with no network call
 * - concurrent callers with the same key share one in-flight request
 * - the whole cache is cleared whenever any mutation (POST/PUT/PATCH/DELETE)
 *   succeeds, so screens never show stale data after an action
 */

type CacheEntry = { data?: unknown; ts: number; inflight?: Promise<unknown> };

const store = new Map<string, CacheEntry>();

export function invalidateApiCache() {
  store.clear();
}

/** Synchronous read used to seed the first render — no spinner flash. */
export function peekApiCache<T>(key: string): T | undefined {
  const entry = store.get(key);
  return entry && entry.data !== undefined ? (entry.data as T) : undefined;
}

export function cachedFetch<T>(key: string, loader: () => Promise<T>, ttlMs = 30_000): Promise<T> {
  const entry = store.get(key);
  if (entry?.inflight) return entry.inflight as Promise<T>;
  if (entry && entry.data !== undefined && Date.now() - entry.ts < ttlMs) {
    return Promise.resolve(entry.data as T);
  }

  const inflight = loader()
    .then((data) => {
      store.set(key, { data, ts: Date.now() });
      return data;
    })
    .finally(() => {
      const cur = store.get(key);
      if (cur?.inflight === inflight) delete cur.inflight;
    });

  store.set(key, { data: entry?.data, ts: entry?.ts ?? 0, inflight });
  return inflight;
}
