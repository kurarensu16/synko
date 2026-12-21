import { useQuery } from 'convex/react';
import { getFunctionName, type FunctionReference, type FunctionReturnType } from 'convex/server';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';

interface CacheEntry {
  value: unknown;
  updatedAt: number;
}

interface QueryCacheContextValue {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
  clear: () => void;
  namespace: string;
}

const MAX_ENTRIES = 120;
const TTL_MS = 5 * 60 * 1000; // 5 minutes in-memory SWR window

const QueryCacheContext = createContext<QueryCacheContextValue | null>(null);

/**
 * In-memory Stale-While-Revalidate cache for Convex queries.
 * - Eliminates "Loading..." flicker when switching between project tabs (Tasks <-> Docs <-> Planning).
 * - Always live-revalidates via Convex WebSocket subscription immediately upon mount.
 * - Strictly memory-only (never persists tenant data to localStorage) and auto-flushes on sign-out or org switch.
 */
export function QueryCacheProvider({
  namespace,
  children,
}: {
  namespace: string;
  children: ReactNode;
}) {
  const storeRef = useRef<Map<string, CacheEntry>>(new Map());
  const prevNamespaceRef = useRef<string>(namespace);

  // Immediately wipe cached query entries whenever authenticated user or workspace changes
  if (prevNamespaceRef.current !== namespace) {
    storeRef.current.clear();
    prevNamespaceRef.current = namespace;
  }

  const get = useCallback((key: string): unknown => {
    const map = storeRef.current;
    const entry = map.get(key);
    if (!entry) return undefined;
    if (Date.now() - entry.updatedAt > TTL_MS) {
      map.delete(key);
      return undefined;
    }
    // Refresh LRU order
    map.delete(key);
    map.set(key, entry);
    return entry.value;
  }, []);

  const set = useCallback((key: string, value: unknown) => {
    const map = storeRef.current;
    if (map.has(key)) {
      map.delete(key);
    } else if (map.size >= MAX_ENTRIES) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) map.delete(oldestKey);
    }
    map.set(key, { value, updatedAt: Date.now() });
  }, []);

  const clear = useCallback(() => {
    storeRef.current.clear();
  }, []);

  return (
    <QueryCacheContext.Provider value={{ get, set, clear, namespace }}>
      {children}
    </QueryCacheContext.Provider>
  );
}

export function useQueryCacheControl() {
  const ctx = useContext(QueryCacheContext);
  return { clearCache: ctx?.clear ?? (() => {}) };
}

function stableArgsKey(args: unknown): string {
  if (!args || typeof args !== 'object') return String(args);
  const sorted = Object.keys(args as Record<string, unknown>)
    .sort()
    .reduce<Record<string, unknown>>((acc, k) => {
      const v = (args as Record<string, unknown>)[k];
      if (v !== undefined) acc[k] = v;
      return acc;
    }, {});
  return JSON.stringify(sorted);
}

/**
 * Drop-in replacement for Convex `useQuery` that serves the last fresh value in 0ms
 * while the live WebSocket subscription reconnects after tab switches.
 */
export function useCachedQuery<Query extends FunctionReference<'query'>>(
  query: Query,
  args: Query['_args'] | 'skip',
): FunctionReturnType<Query> | undefined {
  const cache = useContext(QueryCacheContext);
  const live = useQuery(query, args as never);

  const cacheKey =
    args === 'skip' || !cache
      ? null
      : `${cache.namespace}::${getFunctionName(query)}::${stableArgsKey(args)}`;

  useEffect(() => {
    if (cacheKey && cache && live !== undefined) {
      cache.set(cacheKey, live);
    }
  }, [cacheKey, cache, live]);

  if (args === 'skip') return undefined;
  if (live !== undefined) return live;
  if (cacheKey && cache) {
    return cache.get(cacheKey) as FunctionReturnType<Query> | undefined;
  }
  return undefined;
}
