import {
  IGDB_HEALTH_QUERY,
  SIMILAR_GAMES_BATCH_LIMIT,
  buildIgdbGamesByIdsQuery,
  buildIgdbPreviewMediaQuery,
  buildIgdbRecommendationsQuery,
  buildIgdbSearchQuery,
  buildIgdbSeedMetadataQuery,
  isWithinRecommendationReleaseWindow,
  mapIgdbPreviewMedia,
  mapIgdbRecommendations,
  mapIgdbSearchResults,
  sanitizeApicalypseSearch,
  unwrapIgdbProxyRows,
} from '../../shared/igdbMapping';
import type {
  CatalogSearchResponse,
  GameItem,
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
const ACCLAIMED_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const STATUS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MIN_CALL_INTERVAL_MS = 250; // Respect IGDB 4 req/sec limit
const REC_STORAGE_KEY = 'vaultplay_igdb_rec_cache_v4';
const REC_CACHE_SCHEMA_VERSION = 4;

export const SIMILAR_CACHE_STORAGE_KEY = 'vaultplay:recommended:similarCache:v2';
export const SIMILAR_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type IgdbCloudCaller = (payload: IgdbProxyCallableRequest) => Promise<unknown>;

export interface PersonalizedSignalsResult {
  similarGames: RecommendedGame[];
  anchorBySimilarId: Record<number, { title: string; loved: boolean }>;
  libraryGenresByIgdbId: Record<number, string[]>;
  cached: boolean;
}

interface TimedCacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface PersistedRecBucket {
  results: RecommendedGame[];
  fetchedAt: string;
  expiresAt: number;
}

type SingleCloudRecMode = 'upcoming' | 'trending' | 'acclaimed';

interface PersistedRecCache {
  schemaVersion?: number;
  upcoming?: PersistedRecBucket;
  trending?: PersistedRecBucket;
  acclaimed?: PersistedRecBucket;
}

interface PersistedSimilarCache {
  fingerprint: string;
  expiresAt: number;
  similarGames: RecommendedGame[];
  anchorBySimilarId: Record<number, { title: string; loved: boolean }>;
  libraryGenresByIgdbId: Record<number, string[]>;
}

const searchCache = new Map<string, TimedCacheEntry<CatalogSearchResponse>>();
const previewCache = new Map<string, TimedCacheEntry<PreviewMediaResponse>>();
const recMemoryCache = new Map<SingleCloudRecMode, PersistedRecBucket>();
let recStorageLoaded = false;
let similarMemoryCache: PersistedSimilarCache | null = null;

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
  similarMemoryCache = null;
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
    for (const mode of ['upcoming', 'trending', 'acclaimed'] as const) {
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
  mode: SingleCloudRecMode,
  signal?: AbortSignal,
  callFn?: IgdbCloudCaller
): Promise<RecommendationsResponse> {
  if (!callFn) {
    ensureRecStorageLoaded();
  }

  const now = Date.now();
  const requireReleaseDate = mode === 'acclaimed';
  const existing = !callFn ? recMemoryCache.get(mode) : undefined;
  if (existing && now < existing.expiresAt) {
    markCloudConnected();
    return {
      mode,
      results: existing.results.filter((g) =>
        isWithinRecommendationReleaseWindow(g, { nowMs: now, requireReleaseDate })
      ),
      cached: true,
      fetchedAt: existing.fetchedAt,
      igdbConfigured: true,
    };
  }

  const apicalypse = buildIgdbRecommendationsQuery(mode, now);
  try {
    const raw = await invokeProxy({ endpoint: 'games', query: apicalypse }, callFn, signal);
    const results = mapIgdbRecommendations(unwrapIgdbProxyRows(raw)).filter((g) =>
      isWithinRecommendationReleaseWindow(g, { nowMs: now, requireReleaseDate })
    );
    const fetchedAt = new Date(now).toISOString();
    const ttlMs = mode === 'acclaimed' ? ACCLAIMED_CACHE_TTL_MS : RECOMMENDATIONS_CACHE_TTL_MS;

    if (!callFn) {
      recMemoryCache.set(mode, {
        results,
        fetchedAt,
        expiresAt: now + ttlMs,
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
  if (mode === 'upcoming' || mode === 'trending' || mode === 'acclaimed') {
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

function extractGameIgdbId(game: GameItem): number | null {
  if (typeof game.igdbId === 'number' && Number.isInteger(game.igdbId) && game.igdbId > 0) {
    return game.igdbId;
  }
  if (game.externalId) {
    const match = game.externalId.match(/^igdb:(\d+)$/);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return null;
}

/**
 * Selects up to `maxAnchors` top-rated library games (falling back to Completed/Now Playing)
 * that carry a valid IGDB ID to drive the lightweight batched `similar_games` lookup.
 */
export function selectTopAnchorLibraryGames(
  libraryGames: readonly GameItem[],
  maxAnchors = 4
): Array<{ igdbId: number; title: string; loved: boolean }> {
  const scored: Array<{ igdbId: number; title: string; loved: boolean; priority: number }> = [];
  const seen = new Set<number>();

  for (const game of libraryGames) {
    const igdbId = extractGameIgdbId(game);
    if (!igdbId || seen.has(igdbId)) continue;

    // Skip negatively rated or dropped games as positive similarity anchors
    if (
      game.sentiment === 'dislike' ||
      (typeof game.starRating === 'number' && game.starRating <= 2) ||
      (typeof game.scoreRating === 'number' && game.scoreRating <= 4) ||
      game.status === 'paused_dropped'
    ) {
      continue;
    }

    const isLoved =
      game.sentiment === 'love' ||
      (typeof game.starRating === 'number' && game.starRating >= 5) ||
      (typeof game.scoreRating === 'number' && game.scoreRating >= 9);
    const isStrongLike =
      game.sentiment === 'like' ||
      (typeof game.starRating === 'number' && game.starRating === 4) ||
      (typeof game.scoreRating === 'number' && game.scoreRating >= 8);

    let priority = 0;
    if (isLoved) {
      priority = 100 + (game.platinumed ? 10 : 0);
    } else if (isStrongLike) {
      priority = 70 + (game.status === 'completed' ? 5 : 0);
    } else if (game.status === 'completed') {
      priority = 45 + (game.platinumed ? 10 : 0);
    } else if (game.status === 'now_playing') {
      priority = 40;
    } else {
      continue;
    }

    seen.add(igdbId);
    scored.push({ igdbId, title: game.title, loved: isLoved, priority });
  }

  return scored
    .sort((a, b) => b.priority - a.priority || a.igdbId - b.igdbId)
    .slice(0, maxAnchors)
    .map(({ igdbId, title, loved }) => ({ igdbId, title, loved }));
}

function readPersistedSimilarCache(nowMs: number): PersistedSimilarCache | null {
  if (similarMemoryCache && similarMemoryCache.expiresAt > nowMs) {
    return similarMemoryCache;
  }
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(SIMILAR_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSimilarCache | null;
    if (
      !parsed ||
      typeof parsed.fingerprint !== 'string' ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= nowMs ||
      !Array.isArray(parsed.similarGames)
    ) {
      return null;
    }
    similarMemoryCache = parsed;
    return parsed;
  } catch {
    return null;
  }
}

function writePersistedSimilarCache(entry: PersistedSimilarCache): void {
  similarMemoryCache = entry;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SIMILAR_CACHE_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // ignore storage quota errors
  }
}

const EMPTY_PERSONALIZED_SIGNALS: PersonalizedSignalsResult = {
  similarGames: [],
  anchorBySimilarId: {},
  libraryGenresByIgdbId: {},
  cached: false,
};

/**
 * Fetches optional `similar_games` candidates and library genre metadata using
 * at most one seed-metadata lookup + one batched `where id = (...); limit 25;` call,
 * cached in localStorage for 7 days keyed by anchor IDs fingerprint.
 */
export async function cloudGetPersonalizedSignals(
  params: {
    libraryGames: readonly GameItem[];
    dismissedIds: readonly number[];
    knownPoolGames?: readonly RecommendedGame[];
  },
  signal?: AbortSignal,
  callFn?: IgdbCloudCaller,
  nowMs = Date.now()
): Promise<PersonalizedSignalsResult> {
  const anchors = selectTopAnchorLibraryGames(params.libraryGames, 4);
  if (anchors.length === 0) {
    return EMPTY_PERSONALIZED_SIGNALS;
  }

  const fingerprint = anchors
    .map((a) => a.igdbId)
    .sort((a, b) => a - b)
    .join(',');

  const excludedIds = new Set<number>(params.dismissedIds);
  const excludedTitles = new Set<string>();
  for (const game of params.libraryGames) {
    const id = extractGameIgdbId(game);
    if (id) excludedIds.add(id);
    const normTitle = game.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (normTitle) excludedTitles.add(normTitle);
  }

  const cached = readPersistedSimilarCache(nowMs);
  if (cached && cached.fingerprint === fingerprint) {
    const filteredSimilar = cached.similarGames.filter((g) => {
      const normTitle = g.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      return (
        !excludedIds.has(g.igdbId) &&
        (!normTitle || !excludedTitles.has(normTitle)) &&
        isWithinRecommendationReleaseWindow(g, { nowMs, requireReleaseDate: true })
      );
    });
    return {
      similarGames: filteredSimilar,
      anchorBySimilarId: cached.anchorBySimilarId,
      libraryGenresByIgdbId: cached.libraryGenresByIgdbId,
      cached: true,
    };
  }

  const knownById = new Map<number, RecommendedGame>();
  for (const g of params.knownPoolGames ?? []) {
    knownById.set(g.igdbId, g);
  }

  const libraryGenresByIgdbId: Record<number, string[]> = {};
  const similarIdsByAnchor = new Map<number, number[]>();

  for (const g of params.libraryGames) {
    const id = extractGameIgdbId(g);
    if (!id) continue;
    const known = knownById.get(id);
    if (known?.genres?.length) {
      libraryGenresByIgdbId[id] = known.genres;
    }
    if (known?.similarGameIds?.length) {
      similarIdsByAnchor.set(id, known.similarGameIds);
    }
  }

  const missingAnchorIds = anchors
    .map((a) => a.igdbId)
    .filter((id) => !similarIdsByAnchor.has(id) || !libraryGenresByIgdbId[id]);

  // Also enrich up to 16 additional library IDs' genres inside the same single metadata batch
  const extraGenreIds = params.libraryGames
    .map(extractGameIgdbId)
    .filter((id): id is number => id !== null && !libraryGenresByIgdbId[id] && !missingAnchorIds.includes(id))
    .slice(0, Math.max(0, SIMILAR_GAMES_BATCH_LIMIT - missingAnchorIds.length));

  const seedQueryIds = Array.from(new Set([...missingAnchorIds, ...extraGenreIds])).slice(
    0,
    SIMILAR_GAMES_BATCH_LIMIT
  );

  try {
    if (seedQueryIds.length > 0) {
      const seedQuery = buildIgdbSeedMetadataQuery(seedQueryIds);
      if (seedQuery) {
        const rawSeed = await invokeProxy({ endpoint: 'games', query: seedQuery }, callFn, signal);
        const rows = unwrapIgdbProxyRows(rawSeed);
        for (const row of rows) {
          if (typeof row.id !== 'number') continue;
          if (Array.isArray(row.genres)) {
            const genres = Array.from(
              new Set(row.genres.map((g) => g?.name?.trim() ?? '').filter(Boolean))
            );
            if (genres.length > 0) {
              libraryGenresByIgdbId[row.id] = genres;
            }
          }
          if (Array.isArray(row.similar_games)) {
            const simIds: number[] = [];
            for (const entry of row.similar_games) {
              const numId =
                typeof entry === 'number'
                  ? entry
                  : entry && typeof entry === 'object' && typeof entry.id === 'number'
                    ? entry.id
                    : null;
              if (typeof numId === 'number' && Number.isInteger(numId) && numId > 0) {
                if (!simIds.includes(numId)) simIds.push(numId);
              }
            }
            if (simIds.length > 0) {
              similarIdsByAnchor.set(row.id, simIds);
            }
          }
        }
      }
    }

    // Round-robin pick up to 25 unique similar candidate IDs across the top anchors
    const anchorBySimilarId: Record<number, { title: string; loved: boolean }> = {};
    const candidateIds: number[] = [];
    const candidateSet = new Set<number>();

    let maxLen = 0;
    for (const anchor of anchors) {
      maxLen = Math.max(maxLen, similarIdsByAnchor.get(anchor.igdbId)?.length ?? 0);
    }

    for (let idx = 0; idx < maxLen && candidateIds.length < SIMILAR_GAMES_BATCH_LIMIT; idx += 1) {
      for (const anchor of anchors) {
        if (candidateIds.length >= SIMILAR_GAMES_BATCH_LIMIT) break;
        const list = similarIdsByAnchor.get(anchor.igdbId);
        const candId = list?.[idx];
        if (!candId || excludedIds.has(candId) || candidateSet.has(candId)) continue;
        candidateSet.add(candId);
        candidateIds.push(candId);
        anchorBySimilarId[candId] = { title: anchor.title, loved: anchor.loved };
      }
    }

    let similarGames: RecommendedGame[] = [];
    if (candidateIds.length > 0) {
      const batchQuery = buildIgdbGamesByIdsQuery(candidateIds, nowMs);
      if (batchQuery) {
        const rawBatch = await invokeProxy({ endpoint: 'games', query: batchQuery }, callFn, signal);
        similarGames = mapIgdbRecommendations(unwrapIgdbProxyRows(rawBatch)).filter((g) => {
          const normTitle = g.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
          return (
            !excludedIds.has(g.igdbId) &&
            (!normTitle || !excludedTitles.has(normTitle)) &&
            isWithinRecommendationReleaseWindow(g, { nowMs, requireReleaseDate: true })
          );
        });
      }
    }

    writePersistedSimilarCache({
      fingerprint,
      expiresAt: nowMs + SIMILAR_CACHE_TTL_MS,
      similarGames,
      anchorBySimilarId,
      libraryGenresByIgdbId,
    });

    markCloudConnected();
    return {
      similarGames,
      anchorBySimilarId,
      libraryGenresByIgdbId,
      cached: false,
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw err;
    }
    return EMPTY_PERSONALIZED_SIGNALS;
  }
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
