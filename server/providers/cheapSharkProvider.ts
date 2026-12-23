import type {
  CatalogSearchResponse,
  CatalogSearchResult,
  PreviewMediaResponse,
} from '../../shared/types.js';
import type { FetchLike } from '../twitchAuth.js';

interface CheapSharkGameRaw {
  gameID: string;
  steamAppID?: string | null;
  external: string;
  thumb?: string;
}

function stripHtml(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export class CheapSharkProvider {
  private readonly fetchFn: FetchLike;

  constructor(fetchFn: FetchLike = fetch) {
    this.fetchFn = fetchFn;
  }

  async search(query: string): Promise<CatalogSearchResponse> {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        results: [],
        provider: 'cheapshark',
        cached: false,
        fallbackActive: true,
      };
    }

    try {
      const url = `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(trimmed)}&limit=12`;
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(7000),
      });

      if (!response.ok) {
        return {
          results: [],
          provider: 'cheapshark',
          cached: false,
          fallbackActive: true,
          networkUnavailable: true,
          message: `Catalog search returned HTTP ${response.status} — use the Manual Add tab.`,
        };
      }

      const items = (await response.json()) as CheapSharkGameRaw[];
      const results: CatalogSearchResult[] = (Array.isArray(items) ? items : []).map((item) => {
        const steamAppId = item.steamAppID ? String(item.steamAppID).trim() : '';
        const coverUrl = steamAppId
          ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamAppId}/library_600x900.jpg`
          : item.thumb || null;

        return {
          externalId: `cheapshark:${item.gameID}`,
          provider: 'cheapshark',
          title: item.external?.trim() || 'Untitled Game',
          coverUrl,
          fallbackCoverUrl: item.thumb || null,
          platforms: ['pc'],
          firstReleaseTimestamp: null,
          releaseDateHuman: null,
          releaseYear: null,
        };
      });

      return {
        results,
        provider: 'cheapshark',
        cached: false,
        fallbackActive: true,
      };
    } catch {
      return {
        results: [],
        provider: 'cheapshark',
        cached: false,
        fallbackActive: true,
        networkUnavailable: true,
        message: 'Catalog unreachable offline — use the Manual Add tab.',
      };
    }
  }

  async fetchPreviewMedia(title: string, externalId?: string): Promise<PreviewMediaResponse> {
    const trimmedTitle = title.trim();
    if (!trimmedTitle && !externalId) {
      return { summary: null, videoUrl: null };
    }

    try {
      let steamAppId: string | null = null;
      if (externalId && /^\d+$/.test(externalId)) {
        steamAppId = externalId;
      } else if (trimmedTitle) {
        const searchUrl = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(
          trimmedTitle
        )}&l=english&cc=US`;
        const searchRes = await this.fetchFn(searchUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(6000),
        });
        if (searchRes.ok) {
          const searchData = (await searchRes.json()) as {
            items?: Array<{ id?: number }>;
          };
          const firstId = searchData.items?.[0]?.id;
          if (typeof firstId === 'number' && Number.isFinite(firstId)) {
            steamAppId = String(firstId);
          }
        }
      }

      if (!steamAppId) {
        return { summary: null, videoUrl: null };
      }

      const detailUrl = `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(
        steamAppId
      )}&l=english`;
      const detailRes = await this.fetchFn(detailUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });
      if (!detailRes.ok) {
        return { summary: null, videoUrl: null };
      }

      const detailJson = (await detailRes.json()) as Record<
        string,
        {
          success?: boolean;
          data?: {
            short_description?: string;
            movies?: Array<{
              mp4?: { '480'?: string; max?: string };
              webm?: { '480'?: string; max?: string };
            }>;
          };
        }
      >;
      const entry = detailJson[steamAppId];
      if (!entry?.success || !entry.data) {
        return { summary: null, videoUrl: null };
      }

      const rawSummary = entry.data.short_description;
      const summary = typeof rawSummary === 'string' && rawSummary.trim() ? stripHtml(rawSummary) : null;
      const firstMovie = entry.data.movies?.[0];
      const videoUrl =
        firstMovie?.mp4?.['480'] ??
        firstMovie?.webm?.['480'] ??
        firstMovie?.mp4?.max ??
        firstMovie?.webm?.max ??
        null;

      return { summary, videoUrl };
    } catch {
      return { summary: null, videoUrl: null };
    }
  }
}
