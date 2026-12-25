import {
  IGDB_HEALTH_QUERY,
  buildIgdbPreviewMediaQuery,
  buildIgdbRecommendationsQuery,
  buildIgdbSearchQuery,
  mapIgdbPreviewMedia,
  mapIgdbRecommendations,
  mapIgdbSearchResults,
  sanitizeApicalypseSearch,
  type IgdbRawGame,
} from '../../shared/igdbMapping.js';
import type {
  CatalogSearchResponse,
  PreviewMediaResponse,
  RecommendationMode,
  RecommendedGame,
} from '../../shared/types.js';
import type { FetchLike, TwitchTokenManager } from '../twitchAuth.js';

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

    const apicalypse = buildIgdbSearchQuery(sanitized);

    try {
      const response = await this.queryIgdb(clientId, clientSecret, apicalypse);
      if (!response.ok) {
        const msg = `IGDB API error: HTTP ${response.status}`;
        this.tokenManager.markError(msg);
        throw new Error(msg);
      }

      const rawGames = (await response.json()) as IgdbRawGame[];
      this.tokenManager.markHealthy();

      return {
        results: mapIgdbSearchResults(rawGames),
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
    const queryBody = buildIgdbPreviewMediaQuery(opts);
    if (!queryBody) {
      return { summary: null, videoUrl: null };
    }

    try {
      const response = await this.queryIgdb(clientId, clientSecret, queryBody);
      if (!response.ok) {
        return { summary: null, videoUrl: null };
      }
      const rawGames = (await response.json()) as IgdbRawGame[];
      return mapIgdbPreviewMedia(rawGames);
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
    const apicalypse = buildIgdbRecommendationsQuery(mode, nowMs);
    const response = await this.queryIgdb(clientId, clientSecret, apicalypse);
    if (!response.ok) {
      const msg = `IGDB API error: HTTP ${response.status}`;
      this.tokenManager.markError(msg);
      throw new Error(msg);
    }

    const rawGames = (await response.json()) as IgdbRawGame[];
    this.tokenManager.markHealthy();
    return mapIgdbRecommendations(rawGames);
  }

  async testConnection(
    clientId: string,
    clientSecret: string
  ): Promise<{ ok: boolean; message: string }> {
    try {
      this.tokenManager.invalidateToken();
      const response = await this.queryIgdb(clientId, clientSecret, IGDB_HEALTH_QUERY);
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
