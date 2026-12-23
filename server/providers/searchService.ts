import type { CatalogSearchResponse } from '../../shared/types.js';
import { TtlCache } from '../cache.js';
import type { ConfigStore } from '../configStore.js';
import type { CheapSharkProvider } from './cheapSharkProvider.js';
import type { IgdbProvider } from './igdbProvider.js';

export class CatalogSearchService {
  private readonly configStore: ConfigStore;
  private readonly igdbProvider: IgdbProvider;
  private readonly cheapSharkProvider: CheapSharkProvider;
  private readonly cache: TtlCache<CatalogSearchResponse>;

  constructor(
    configStore: ConfigStore,
    igdbProvider: IgdbProvider,
    cheapSharkProvider: CheapSharkProvider,
    cache = new TtlCache<CatalogSearchResponse>(10 * 60 * 1000, 200)
  ) {
    this.configStore = configStore;
    this.igdbProvider = igdbProvider;
    this.cheapSharkProvider = cheapSharkProvider;
    this.cache = cache;
  }

  async search(query: string): Promise<CatalogSearchResponse> {
    const normalizedQuery = query.trim().toLowerCase();
    const creds = await this.configStore.getEffectiveCredentials();
    const hasIgdbCreds = Boolean(creds.clientId && creds.clientSecret);
    const providerKey = hasIgdbCreds ? 'igdb' : 'cheapshark';

    if (!normalizedQuery) {
      return {
        results: [],
        provider: providerKey,
        cached: false,
        fallbackActive: !hasIgdbCreds,
      };
    }

    const cacheKey = `${providerKey}:${normalizedQuery}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        cached: true,
      };
    }

    if (hasIgdbCreds) {
      try {
        const result = await this.igdbProvider.search(query, creds.clientId, creds.clientSecret);
        this.cache.set(cacheKey, result);
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'IGDB search failed';
        return {
          results: [],
          provider: 'igdb',
          cached: false,
          fallbackActive: false,
          networkUnavailable: true,
          message: `IGDB search error (${message}). Check Settings or use Manual Add.`,
        };
      }
    }

    const fallbackResult = await this.cheapSharkProvider.search(query);
    if (!fallbackResult.networkUnavailable) {
      this.cache.set(cacheKey, fallbackResult);
    }
    return fallbackResult;
  }

  clearCache(): void {
    this.cache.clear();
  }
}
