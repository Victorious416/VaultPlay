import type {
  CatalogSearchResponse,
  CatalogSearchResult,
  PlatformKey,
  PreviewMediaResponse,
  RecommendationMode,
  RecommendedGame,
} from '../../shared/types.js';
import { normalizePlatforms, type RawPlatform } from '../platformNormalizer.js';
import type { FetchLike, TwitchTokenManager } from '../twitchAuth.js';

interface IgdbRawGame {
  id: number;
  name?: string;
  summary?: string;
  videos?: Array<{
    video_id?: string;
  }>;
  cover?: {
    image_id?: string;
  };
  genres?: Array<{
    name?: string;
  }>;
  platforms?: RawPlatform[];
  first_release_date?: number;
  release_dates?: Array<{
    human?: string;
  }>;
  hypes?: number;
  total_rating?: number;
  total_rating_count?: number;
}

const RECOMMENDATION_PLATFORM_ORDER: PlatformKey[] = ['playstation', 'switch', 'pc'];
const RECOMMENDATION_PLATFORM_ID_MAP: Record<number, PlatformKey> = {
  167: 'playstation', // PlayStation 5
  130: 'switch', // Nintendo Switch
  6: 'pc', // PC (Microsoft Windows)
};

function extractRecommendationPlatforms(raw?: RawPlatform[]): PlatformKey[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return ['pc'];
  }

  const matched = new Set<PlatformKey>();
  const hasAnyId = raw.some((entry) => typeof entry.id === 'number');

  if (hasAnyId) {
    for (const entry of raw) {
      if (typeof entry.id === 'number' && RECOMMENDATION_PLATFORM_ID_MAP[entry.id]) {
        matched.add(RECOMMENDATION_PLATFORM_ID_MAP[entry.id]);
      }
    }
  } else {
    for (const key of normalizePlatforms(raw)) {
      if (key === 'playstation' || key === 'switch' || key === 'pc') {
        matched.add(key);
      }
    }
  }

  const ordered = RECOMMENDATION_PLATFORM_ORDER.filter((key) => matched.has(key));
  return ordered.length > 0 ? ordered : ['pc'];
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatUnixSecondsHuman(seconds?: number): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
  const date = new Date(seconds * 1000);
  return `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

function sanitizeApicalypseSearch(query: string): string {
  return query.replace(/\\/g, '').replace(/"/g, '').trim();
}

export class IgdbProvider {
  private readonly tokenManager: TwitchTokenManager;
  private readonly fetchFn: FetchLike;
  private readonly minIntervalMs: number;
  private lastRequestTime = 0;
  private rateLimitQueue: Promise<void> = Promise.resolve();

  constructor(
    tokenManager: TwitchTokenManager,
    fetchFn: FetchLike = fetch,
    minIntervalMs = 260
  ) {
    this.tokenManager = tokenManager;
    this.fetchFn = fetchFn;
    this.minIntervalMs = minIntervalMs;
  }

  private async waitForRateLimitSlot(): Promise<void> {
    const task = this.rateLimitQueue.then(async () => {
      const now = Date.now();
      const elapsed = now - this.lastRequestTime;
      if (elapsed < this.minIntervalMs) {
        await new Promise((resolve) => setTimeout(resolve, this.minIntervalMs - elapsed));
      }
      this.lastRequestTime = Date.now();
    });
    this.rateLimitQueue = task.catch(() => undefined);
    return task;
  }

  private async queryIgdb(
    clientId: string,
    clientSecret: string,
    bodyText: string
  ): Promise<Response> {
    await this.waitForRateLimitSlot();

    let token = await this.tokenManager.getAccessToken(clientId, clientSecret);
    let response = await this.fetchFn('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        'Client-ID': clientId,
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'text/plain',
      },
      body: bodyText,
      signal: AbortSignal.timeout(8000),
    });

    // Retry once automatically if IGDB returns HTTP 401
    if (response.status === 401) {
      this.tokenManager.invalidateToken();
      token = await this.tokenManager.getAccessToken(clientId, clientSecret);
      await this.waitForRateLimitSlot();
      response = await this.fetchFn('https://api.igdb.com/v4/games', {
        method: 'POST',
        headers: {
          'Client-ID': clientId,
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'text/plain',
        },
        body: bodyText,
        signal: AbortSignal.timeout(8000),
      });
    }

    return response;
  }

  async search(
    query: string,
    clientId: string,
    clientSecret: string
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

    const apicalypse = `search "${sanitized}"; fields name, summary, videos.video_id, cover.image_id, platforms.name, platforms.abbreviation, first_release_date, release_dates.human; limit 12;`;

    try {
      const response = await this.queryIgdb(clientId, clientSecret, apicalypse);
      if (!response.ok) {
        const msg = `IGDB API error: HTTP ${response.status}`;
        this.tokenManager.markError(msg);
        throw new Error(msg);
      }

      const rawGames = (await response.json()) as IgdbRawGame[];
      this.tokenManager.markHealthy();

      const results: CatalogSearchResult[] = (Array.isArray(rawGames) ? rawGames : []).map((game) => {
        const imageId = game.cover?.image_id;
        const coverUrl = imageId
          ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${imageId}.jpg`
          : null;

        const firstReleaseTimestamp =
          typeof game.first_release_date === 'number' && Number.isFinite(game.first_release_date)
            ? game.first_release_date * 1000
            : null;

        const releaseYear =
          firstReleaseTimestamp !== null
            ? new Date(firstReleaseTimestamp).getUTCFullYear()
            : null;

        const humanCandidate = game.release_dates?.find((r) => typeof r.human === 'string' && r.human.trim())?.human?.trim();
        const releaseDateHuman =
          humanCandidate ?? formatUnixSecondsHuman(game.first_release_date) ?? null;

        const videoId = game.videos?.find((v) => typeof v.video_id === 'string' && v.video_id.trim())?.video_id?.trim();

        return {
          externalId: `igdb:${game.id}`,
          igdbId: game.id,
          provider: 'igdb',
          title: game.name?.trim() || 'Untitled Game',
          coverUrl,
          platforms: normalizePlatforms(game.platforms),
          firstReleaseTimestamp,
          releaseDateHuman,
          releaseYear,
          summary: game.summary?.trim() || null,
          videoUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : null,
        };
      });

      return {
        results,
        provider: 'igdb',
        cached: false,
        fallbackActive: false,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'IGDB request failed';
      this.tokenManager.markError(message);
      throw err;
    }
  }

  async fetchPreviewMedia(
    opts: { title: string; igdbId?: number },
    clientId: string,
    clientSecret: string
  ): Promise<PreviewMediaResponse> {
    const queryBody =
      typeof opts.igdbId === 'number' && Number.isFinite(opts.igdbId)
        ? `where id = ${Math.floor(opts.igdbId)}; fields summary, videos.video_id; limit 1;`
        : (() => {
            const sanitized = sanitizeApicalypseSearch(opts.title);
            return sanitized
              ? `search "${sanitized}"; fields summary, videos.video_id; limit 1;`
              : null;
          })();

    if (!queryBody) {
      return { summary: null, videoUrl: null };
    }

    try {
      const response = await this.queryIgdb(clientId, clientSecret, queryBody);
      if (!response.ok) {
        return { summary: null, videoUrl: null };
      }
      const rawGames = (await response.json()) as IgdbRawGame[];
      const match = Array.isArray(rawGames) ? rawGames[0] : undefined;
      if (!match) {
        return { summary: null, videoUrl: null };
      }
      const videoId = match.videos?.find((v) => typeof v.video_id === 'string' && v.video_id.trim())?.video_id?.trim();
      return {
        summary: match.summary?.trim() || null,
        videoUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : null,
      };
    } catch {
      return { summary: null, videoUrl: null };
    }
  }

  async fetchRecommendations(
    mode: Exclude<RecommendationMode, 'combined'>,
    clientId: string,
    clientSecret: string,
    nowMs = Date.now()
  ): Promise<RecommendedGame[]> {
    const nowSec = Math.floor(nowMs / 1000);
    const fields =
      'fields name, summary, videos.video_id, cover.image_id, genres.name, platforms.id, platforms.name, platforms.abbreviation, first_release_date, release_dates.human, hypes, total_rating, total_rating_count;';

    const apicalypse =
      mode === 'upcoming'
        ? (() => {
            const next12MonthsSec = nowSec + 365 * 24 * 60 * 60;
            return `${fields} where platforms = (6, 130, 167) & cover != null & first_release_date > ${nowSec} & first_release_date <= ${next12MonthsSec} & hypes != null; sort hypes desc; limit 30;`;
          })()
        : (() => {
            const last90DaysSec = nowSec - 90 * 24 * 60 * 60;
            return `${fields} where platforms = (6, 130, 167) & cover != null & first_release_date >= ${last90DaysSec} & first_release_date <= ${nowSec} & total_rating_count > 10 & total_rating != null; sort total_rating desc; limit 30;`;
          })();

    const response = await this.queryIgdb(clientId, clientSecret, apicalypse);
    if (!response.ok) {
      const msg = `IGDB API error: HTTP ${response.status}`;
      this.tokenManager.markError(msg);
      throw new Error(msg);
    }

    const rawGames = (await response.json()) as IgdbRawGame[];
    this.tokenManager.markHealthy();

    const mapped: RecommendedGame[] = [];
    for (const game of Array.isArray(rawGames) ? rawGames : []) {
      const imageId = game.cover?.image_id?.trim();
      if (!imageId || typeof game.id !== 'number') continue;

      const firstReleaseTimestamp =
        typeof game.first_release_date === 'number' && Number.isFinite(game.first_release_date)
          ? game.first_release_date * 1000
          : null;
      const releaseYear =
        firstReleaseTimestamp !== null
          ? new Date(firstReleaseTimestamp).getUTCFullYear()
          : null;
      const humanCandidate = game.release_dates
        ?.find((r) => typeof r.human === 'string' && r.human.trim())
        ?.human?.trim();
      const releaseDateHuman =
        humanCandidate ?? formatUnixSecondsHuman(game.first_release_date) ?? null;
      const videoId = game.videos
        ?.find((v) => typeof v.video_id === 'string' && v.video_id.trim())
        ?.video_id?.trim();
      const genres = Array.from(
        new Set(
          (game.genres ?? [])
            .map((g) => g?.name?.trim() ?? '')
            .filter(Boolean)
        )
      );

      mapped.push({
        igdbId: game.id,
        externalId: `igdb:${game.id}`,
        title: game.name?.trim() || 'Untitled Game',
        coverUrl: `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${imageId}.jpg`,
        platforms: extractRecommendationPlatforms(game.platforms),
        genres,
        firstReleaseTimestamp,
        releaseDateHuman,
        releaseYear,
        hypes: typeof game.hypes === 'number' && Number.isFinite(game.hypes) ? game.hypes : null,
        totalRating:
          typeof game.total_rating === 'number' && Number.isFinite(game.total_rating)
            ? Math.round(game.total_rating)
            : null,
        totalRatingCount:
          typeof game.total_rating_count === 'number' && Number.isFinite(game.total_rating_count)
            ? game.total_rating_count
            : null,
        summary: game.summary?.trim() || null,
        videoUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : null,
      });
    }

    return mapped;
  }

  async testConnection(clientId: string, clientSecret: string): Promise<{ ok: boolean; message: string }> {
    try {
      this.tokenManager.invalidateToken();
      const response = await this.queryIgdb(clientId, clientSecret, 'fields name; limit 1;');
      if (!response.ok) {
        const msg = `IGDB returned HTTP ${response.status}. Verify Client ID and Client Secret.`;
        this.tokenManager.markError(msg);
        return { ok: false, message: msg };
      }
      await response.json();
      this.tokenManager.markHealthy();
      return { ok: true, message: 'Connected to Twitch OAuth & IGDB v4 successfully.' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to IGDB';
      this.tokenManager.markError(msg);
      return { ok: false, message: msg };
    }
  }
}
