import {
  IGDB_HEALTH_QUERY,
  buildIgdbPreviewMediaQuery,
  buildIgdbRecommendationsQuery,
  buildIgdbSearchQuery,
  mapIgdbPreviewMedia,
  mapIgdbRecommendations,
  mapIgdbSearchResults,
  sanitizeApicalypseSearch,
  unwrapIgdbProxyRows,
} from '../../shared/igdbMapping';
import type {
  CatalogSearchResponse,
  IgdbStatusResponse,
  PreviewMediaResponse,
  RecommendationMode,
  RecommendationsResponse,
  RecommendedGame,
} from '../../shared/types';
import {
  callIgdbProxyCallable,
  type IgdbProxyCallableRequest,
} from '../lib/firebase';

export const IGDB_CLOUD_STATUS_EVENT = 'vaultplay:igdb-cloud-status';

const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const PREVIEW_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RECOMMENDATIONS_CACHE_TTL_MS = 18 * 60 * 60 * 1000; // 18 hours
const STATUS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MIN_CALL_INTERVAL_MS = 250; // Respect IGDB 4 req/sec limit
const REC_STORAGE_KEY = 'vaultplay_igdb_rec_cache_v2';
const REC_CACHE_SCHEMA_VERSION = 2;

export type IgdbCloudCaller = (payload: IgdbProxyCallableRequest) => Promise<unknown>;

interface TimedCacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface PersistedRecBucket {
  results: RecommendedGame[];
  fetchedAt: string;
  expiresAt: number;
}

interface PersistedRecCache {
  schemaVersion?: number;
  upcoming?: PersistedRecBucket;
  trending?: PersistedRecBucket;
}

const searchCache = new Map<string, TimedCacheEntry<CatalogSearchResponse>>();
const previewCache = new Map<string, TimedCacheEntry<PreviewMediaResponse>>();
const recMemoryCache = new Map<'upcoming' | 'trending', PersistedRecBucket>();
let recStorageLoaded = false;

let lastRequestTime = 0;
let rateLimitQueue: Promise<void> = Promise.resolve();

let cloudConnState: 'untested' | 'connected' | 'error' = 'untested';
let cloudLastError: string | null = null;
let cloudLastVerifiedAtMs = 0;
let inflightStatusProbe: Promise<IgdbStatusResponse> | null = null;

function buildCloudStatusResponse(): IgdbStatusResponse {
  return {
    igdbConfigured: true,
    credentialSource: 'cloud_function',
    maskedClientId: null,
    connectionState: cloudConnState,
    activeProvider: 'igdb',
    lastError: cloudConnState === 'error' ? cloudLastError : null,
  };
}

function emitCloudStatus(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(IGDB_CLOUD_STATUS_EVENT, {
        detail: buildCloudStatusResponse(),
      })
    );
  } catch {
    // ignore non-DOM environments
  }
}

function markCloudConnected(): void {
  const changed = cloudConnState !== 'connected' || cloudLastError !== null;
  cloudConnState = 'connected';
  cloudLastError = null;
  cloudLastVerifiedAtMs = Date.now();
  if (changed) emitCloudStatus();
}

function markCloudError(message: string): void {
  const changed = cloudConnState !== 'error' || cloudLastError !== message;
  cloudConnState = 'error';
  cloudLastError = message;
  if (changed) emitCloudStatus();
}

export function resetIgdbCloudClientState(): void {
  searchCache.clear();
  previewCache.clear();
  recMemoryCache.clear();
  recStorageLoaded = false;
  cloudConnState = 'untested';
  cloudLastError = null;
  cloudLastVerifiedAtMs = 0;
  inflightStatusProbe = null;
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function isRateLimitError(err: unknown): boolean {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code === 'functions/resource-exhausted' || err.code === 'resource-exhausted';
  }
  return false;
}

function extractCallableErrorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const obj = err as { code?: unknown; message?: unknown };
    const message = typeof obj.message === 'string' ? obj.message.trim() : '';
    const code = typeof obj.code === 'string' ? obj.code.trim() : '';
    if (code === 'functions/unauthenticated' || code === 'unauthenticated') {
      return 'Sign in to Firebase to query IGDB.';
    }
    if (code === 'functions/resource-exhausted' || code === 'resource-exhausted') {
      return message
        ? message.replace(/^Firebase:\s*/i, '').trim()
        : 'Rate limit exceeded. Please wait a moment and try again.';
    }
    if (message) return message.replace(/^Firebase:\s*/i, '').trim();
    if (code) return `igdbProxy error (${code})`;
  }
  return err instanceof Error ? err.message : 'Unable to reach igdbProxy Cloud Function.';
}

async function waitForRateLimitSlot(minIntervalMs = MIN_CALL_INTERVAL_MS): Promise<void> {
  if (minIntervalMs <= 0) return;
  const task = rateLimitQueue.then(async () => {
    const now = Date.now();
    const elapsed = now - lastRequestTime;
    if (elapsed < minIntervalMs) {
      await new Promise((resolve) => setTimeout(resolve, minIntervalMs - elapsed));
    }
    lastRequestTime = Date.now();
  });
  rateLimitQueue = task.catch(() => undefined);
  return task;
}

async function invokeProxy(
  payload: IgdbProxyCallableRequest,
  callFn?: IgdbCloudCaller,
  signal?: AbortSignal
): Promise<unknown> {
  if (signal?.aborted) {
    throw createAbortError();
  }
  await waitForRateLimitSlot(callFn ? 0 : MIN_CALL_INTERVAL_MS);
  if (signal?.aborted) {
    throw createAbortError();
  }
  const activeCaller = callFn ?? callIgdbProxyCallable;
  const data = await activeCaller(payload);
  if (signal?.aborted) {
    throw createAbortError();
  }
  return data;
}

function ensureRecStorageLoaded(): void {
  if (recStorageLoaded) return;
  recStorageLoaded = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(REC_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as PersistedRecCache;
    if (parsed?.schemaVersion !== REC_CACHE_SCHEMA_VERSION) return;
    for (const mode of ['upcoming', 'trending'] as const) {
      const bucket = parsed[mode];
      if (
        bucket &&
        Array.isArray(bucket.results) &&
        typeof bucket.fetchedAt === 'string' &&
        typeof bucket.expiresAt === 'number' &&
        Number.isFinite(bucket.expiresAt)
      ) {
        recMemoryCache.set(mode, bucket);
      }
    }
  } catch {
    // ignore corrupt cache
  }
}

function persistRecCache(): void {
  if (typeof window === 'undefined') return;
  const payload: PersistedRecCache = {
    schemaVersion: REC_CACHE_SCHEMA_VERSION,
  };
  for (const [mode, bucket] of recMemoryCache.entries()) {
    payload[mode] = bucket;
  }
  try {
    window.localStorage.setItem(REC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export async function cloudSearchCatalog(
  query: string,
  signal?: AbortSignal,
  callFn?: IgdbCloudCaller
): Promise<CatalogSearchResponse> {
  const sanitized = sanitizeApicalypseSearch(query);
  if (!sanitized) {
    return {
      results: [],
      provider: 'igdb',
      cached: false,
      fallbackActive: false,
    };
  }

  const cacheKey = sanitized.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return {
      ...cached.value,
      cached: true,
    };
  }

  const apicalypse = buildIgdbSearchQuery(sanitized);
  try {
    const raw = await invokeProxy({ endpoint: 'games', query: apicalypse }, callFn, signal);
    const rows = unwrapIgdbProxyRows(raw);
    const response: CatalogSearchResponse = {
      results: mapIgdbSearchResults(rows),
      provider: 'igdb',
      cached: false,
      fallbackActive: false,
    };
    searchCache.set(cacheKey, {
      value: response,
      expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    });
    markCloudConnected();
    return response;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw err;
    }
    const message = extractCallableErrorMessage(err);
    const rateLimited = isRateLimitError(err);
    if (!rateLimited) {
      markCloudError(message);
    }
    return {
      results: [],
      provider: 'igdb',
      cached: false,
      fallbackActive: false,
      networkUnavailable: true,
      message: rateLimited ? message : `Could not reach IGDB Cloud Proxy (${message}).`,
    };
  }
}

async function fetchSingleCloudRecMode(
  mode: 'upcoming' | 'trending',
  signal?: AbortSignal,
  callFn?: IgdbCloudCaller
): Promise<RecommendationsResponse> {
  if (!callFn) {
    ensureRecStorageLoaded();
  }

  const now = Date.now();
  const existing = !callFn ? recMemoryCache.get(mode) : undefined;
  if (existing && now < existing.expiresAt) {
    markCloudConnected();
    return {
      mode,
      results: existing.results,
      cached: true,
      fetchedAt: existing.fetchedAt,
      igdbConfigured: true,
    };
  }

  const apicalypse = buildIgdbRecommendationsQuery(mode, now);
  try {
    const raw = await invokeProxy({ endpoint: 'games', query: apicalypse }, callFn, signal);
    const results = mapIgdbRecommendations(unwrapIgdbProxyRows(raw));
    const fetchedAt = new Date(now).toISOString();

    if (!callFn) {
      recMemoryCache.set(mode, {
        results,
        fetchedAt,
        expiresAt: now + RECOMMENDATIONS_CACHE_TTL_MS,
      });
      persistRecCache();
    }

    markCloudConnected();
    return {
      mode,
      results,
      cached: false,
      fetchedAt,
      igdbConfigured: true,
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw err;
    }
    const message = extractCallableErrorMessage(err);
    const rateLimited = isRateLimitError(err);
    if (!rateLimited) {
      markCloudError(message);
    }
    return {
      mode,
      results: [],
      cached: false,
      fetchedAt: null,
      igdbConfigured: true,
      networkUnavailable: true,
      message: rateLimited
        ? message
        : `Could not reach IGDB Cloud Proxy (${message}). Try again shortly.`,
    };
  }
}

export async function cloudGetRecommendations(
  mode: RecommendationMode,
  signal?: AbortSignal,
  callFn?: IgdbCloudCaller
): Promise<RecommendationsResponse> {
  if (mode === 'upcoming' || mode === 'trending') {
    return fetchSingleCloudRecMode(mode, signal, callFn);
  }

  // Serial execution respects IGDB rate limits on cold cache
  const upcomingRes = await fetchSingleCloudRecMode('upcoming', signal, callFn);
  const trendingRes = await fetchSingleCloudRecMode('trending', signal, callFn);

  const seen = new Set<number>();
  const combined: RecommendedGame[] = [];
  for (const game of [...upcomingRes.results, ...trendingRes.results]) {
    if (seen.has(game.igdbId)) continue;
    seen.add(game.igdbId);
    combined.push(game);
  }

  if (
    combined.length === 0 &&
    upcomingRes.networkUnavailable &&
    trendingRes.networkUnavailable
  ) {
    return {
      mode: 'combined',
      results: [],
      cached: false,
      fetchedAt: null,
      igdbConfigured: true,
      networkUnavailable: true,
      message: upcomingRes.message || trendingRes.message || 'Could not reach IGDB Cloud Proxy.',
    };
  }

  return {
    mode: 'combined',
    results: combined,
    cached: upcomingRes.cached && trendingRes.cached,
    fetchedAt: upcomingRes.fetchedAt ?? trendingRes.fetchedAt,
    igdbConfigured: true,
  };
}

export async function cloudGetPreviewMedia(
  params: { title: string; igdbId?: number; externalId?: string },
  signal?: AbortSignal,
  callFn?: IgdbCloudCaller
): Promise<PreviewMediaResponse> {
  const queryBody = buildIgdbPreviewMediaQuery(params);
  if (!queryBody) {
    return { summary: null, videoUrl: null };
  }

  const cacheKey = `${params.igdbId ?? ''}:${params.title.trim().toLowerCase()}`;
  const cached = !callFn ? previewCache.get(cacheKey) : undefined;
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  try {
    const raw = await invokeProxy({ endpoint: 'games', query: queryBody }, callFn, signal);
    const mapped = mapIgdbPreviewMedia(unwrapIgdbProxyRows(raw));
    if (!callFn && (mapped.summary || mapped.videoUrl)) {
      previewCache.set(cacheKey, {
        value: mapped,
        expiresAt: Date.now() + PREVIEW_CACHE_TTL_MS,
      });
    }
    markCloudConnected();
    return mapped;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw err;
    }
    return { summary: null, videoUrl: null };
  }
}

export async function cloudCheckIgdbStatus(
  opts: { force?: boolean } = {},
  callFn?: IgdbCloudCaller
): Promise<IgdbStatusResponse> {
  const isFresh =
    !opts.force &&
    cloudConnState === 'connected' &&
    Date.now() - cloudLastVerifiedAtMs < STATUS_CACHE_TTL_MS;

  if (isFresh && !callFn) {
    return buildCloudStatusResponse();
  }

  if (!callFn && inflightStatusProbe) {
    return inflightStatusProbe;
  }

  const probe = (async () => {
    try {
      await invokeProxy({ endpoint: 'games', query: IGDB_HEALTH_QUERY }, callFn);
      markCloudConnected();
      return buildCloudStatusResponse();
    } catch (err) {
      const message = extractCallableErrorMessage(err);
      markCloudError(message);
      return buildCloudStatusResponse();
    } finally {
      if (!callFn) {
        inflightStatusProbe = null;
      }
    }
  })();

  if (!callFn) {
    inflightStatusProbe = probe;
  }

  return probe;
}

export async function cloudTestIgdbConnection(
  callFn?: IgdbCloudCaller
): Promise<{ ok: boolean; message: string; status: IgdbStatusResponse }> {
  const status = await cloudCheckIgdbStatus({ force: true }, callFn);
  if (status.connectionState === 'connected') {
    return {
      ok: true,
      message: 'Connected to IGDB v4 via Firebase Cloud Function (igdbProxy, us-central1).',
      status,
    };
  }
  return {
    ok: false,
    message: status.lastError || 'Failed to reach igdbProxy Cloud Function.',
    status,
  };
}
