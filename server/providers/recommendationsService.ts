import fs from 'node:fs/promises';
import path from 'node:path';
import { isWithinRecommendationReleaseWindow } from '../../shared/igdbMapping.js';
import type {
  RecommendationMode,
  RecommendationsResponse,
  RecommendedGame,
} from '../../shared/types.js';
import type { ConfigStore } from '../configStore.js';
import type { IgdbProvider } from './igdbProvider.js';

export const DEFAULT_RECOMMENDATIONS_TTL_MS = 18 * 60 * 60 * 1000; // 18 hours
export const ACCLAIMED_RECOMMENDATIONS_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CACHE_SCHEMA_VERSION = 4;

type SingleRecommendationMode = 'upcoming' | 'trending' | 'acclaimed';

interface CachedBucket {
  results: RecommendedGame[];
  fetchedAt: string;
  expiresAt: number;
}

interface PersistedCacheFile {
  schemaVersion?: number;
  upcoming?: CachedBucket;
  trending?: CachedBucket;
  acclaimed?: CachedBucket;
}

export interface RecommendationsServiceOptions {
  ttlMs?: number;
  nowFn?: () => number;
  canPersistToDisk?: () => boolean;
}

/**
 * Fetches and caches IGDB v4 discovery recommendations (upcoming & trending) in memory
 * and on disk for 18 hours so refreshes stay well inside IGDB rate limits.
 */
export class RecommendationsService {
  private readonly configStore: ConfigStore;
  private readonly igdbProvider: IgdbProvider;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;
  private readonly canPersistToDisk: () => boolean;
  private filePath: string;
  private memoryCache = new Map<SingleRecommendationMode, CachedBucket>();
  private diskLoaded = false;

  constructor(
    configStore: ConfigStore,
    igdbProvider: IgdbProvider,
    dataDir: string,
    options: RecommendationsServiceOptions = {}
  ) {
    this.configStore = configStore;
    this.igdbProvider = igdbProvider;
    this.filePath = path.join(dataDir, 'recommendations-cache.json');
    this.ttlMs = options.ttlMs ?? DEFAULT_RECOMMENDATIONS_TTL_MS;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.canPersistToDisk = options.canPersistToDisk ?? (() => true);
  }

  setDataDir(dataDir: string): void {
    const nextPath = path.join(dataDir, 'recommendations-cache.json');
    if (nextPath !== this.filePath) {
      this.filePath = nextPath;
      this.memoryCache.clear();
      this.diskLoaded = false;
    }
  }

  clearCache(): void {
    this.memoryCache.clear();
    this.diskLoaded = false;
  }

  private async ensureDiskCacheLoaded(): Promise<void> {
    if (this.diskLoaded || !this.canPersistToDisk()) return;
    this.diskLoaded = true;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as PersistedCacheFile;
      if (parsed?.schemaVersion !== CACHE_SCHEMA_VERSION) {
        return;
      }
      for (const mode of ['upcoming', 'trending', 'acclaimed'] as const) {
        const bucket = parsed?.[mode];
        if (
          bucket &&
          Array.isArray(bucket.results) &&
          typeof bucket.fetchedAt === 'string' &&
          typeof bucket.expiresAt === 'number' &&
          Number.isFinite(bucket.expiresAt)
        ) {
          this.memoryCache.set(mode, bucket);
        }
      }
    } catch {
      // Missing or invalid cache file is fine; we'll refresh lazily.
    }
  }

  private async persistCacheToDisk(): Promise<void> {
    if (!this.canPersistToDisk()) return;
    const payload: PersistedCacheFile = {
      schemaVersion: CACHE_SCHEMA_VERSION,
    };
    for (const [mode, bucket] of this.memoryCache.entries()) {
      payload[mode] = bucket;
    }
    try {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      await fs.writeFile(this.filePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // Non-fatal; in-memory cache still protects rate limits.
    }
  }

  private async getSingleMode(
    mode: SingleRecommendationMode,
    clientId: string,
    clientSecret: string
  ): Promise<RecommendationsResponse> {
    await this.ensureDiskCacheLoaded();

    const now = this.nowFn();
    const requireReleaseDate = mode === 'acclaimed';
    const existing = this.memoryCache.get(mode);
    if (existing && now < existing.expiresAt) {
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

    try {
      const rawResults = await this.igdbProvider.fetchRecommendations(
        mode,
        clientId,
        clientSecret,
        now
      );
      const results = rawResults.filter((g) =>
        isWithinRecommendationReleaseWindow(g, { nowMs: now, requireReleaseDate })
      );
      const fetchedAt = new Date(now).toISOString();
      const ttlMs = mode === 'acclaimed' ? ACCLAIMED_RECOMMENDATIONS_TTL_MS : this.ttlMs;
      this.memoryCache.set(mode, {
        results,
        fetchedAt,
        expiresAt: now + ttlMs,
      });
      await this.persistCacheToDisk();

      return {
        mode,
        results,
        cached: false,
        fetchedAt,
        igdbConfigured: true,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load IGDB recommendations';
      return {
        mode,
        results: [],
        cached: false,
        fetchedAt: null,
        igdbConfigured: true,
        networkUnavailable: true,
        message: `Could not reach IGDB (${message}). Try again shortly.`,
      };
    }
  }

  async getRecommendations(mode: RecommendationMode): Promise<RecommendationsResponse> {
    const creds = await this.configStore.getEffectiveCredentials();
    if (!creds.clientId || !creds.clientSecret) {
      return {
        mode,
        results: [],
        cached: false,
        fetchedAt: null,
        igdbConfigured: false,
        message: 'Configure IGDB_CLIENT_ID and IGDB_CLIENT_SECRET in .env to unlock IGDB recommendations.',
      };
    }

    if (mode === 'upcoming' || mode === 'trending' || mode === 'acclaimed') {
      return this.getSingleMode(mode, creds.clientId, creds.clientSecret);
    }

    const [upcomingRes, trendingRes] = await Promise.all([
      this.getSingleMode('upcoming', creds.clientId, creds.clientSecret),
      this.getSingleMode('trending', creds.clientId, creds.clientSecret),
    ]);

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
        message: upcomingRes.message || trendingRes.message || 'Could not reach IGDB.',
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
}
