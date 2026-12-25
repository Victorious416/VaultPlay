import {
  PLATFORMS,
  type CatalogSearchResult,
  type PlatformKey,
  type PreviewMediaResponse,
  type RecommendationMode,
  type RecommendedGame,
} from './types.js';

export interface RawPlatform {
  id?: number;
  name?: string;
  abbreviation?: string;
}

export interface IgdbRawGame {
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

const CANONICAL_ORDER: PlatformKey[] = PLATFORMS.map((p) => p.key);
const RECOMMENDATION_PLATFORM_ORDER: PlatformKey[] = ['playstation', 'switch', 'pc'];
const RECOMMENDATION_PLATFORM_ID_MAP: Record<number, PlatformKey> = {
  167: 'playstation', // PlayStation 5
  130: 'switch', // Nintendo Switch
  6: 'pc', // PC (Microsoft Windows)
};
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const IGDB_HEALTH_QUERY = 'fields name; limit 1;';

/**
 * Normalizes raw IGDB or external platform entries into the app's canonical PlatformKey list.
 */
export function normalizePlatforms(rawPlatforms?: RawPlatform[]): PlatformKey[] {
  if (!Array.isArray(rawPlatforms) || rawPlatforms.length === 0) {
    return [];
  }

  const matched = new Set<PlatformKey>();

  for (const entry of rawPlatforms) {
    const combined = `${entry.name ?? ''} ${entry.abbreviation ?? ''}`.trim();
    if (!combined) continue;

    if (/steam\s*deck|steamos/i.test(combined)) {
      matched.add('steam_deck');
    }
    if (/playstation|\bps[1-5xvp]\b|psvita|psp/i.test(combined)) {
      matched.add('playstation');
    }
    if (/xbox|\bxone\b|\bxsx\b|\bx360\b|series\s*[xs]/i.test(combined)) {
      matched.add('xbox');
    }
    if (/switch|\bnsw\b/i.test(combined)) {
      matched.add('switch');
    }
    if (/\bios\b|android|iphone|ipad|mobile|windows phone/i.test(combined)) {
      matched.add('mobile');
    }
    if (/\bpc\b|windows|linux|\bmac\b|macos|\bdos\b|steam(?!\s*deck|\s*os)/i.test(combined)) {
      matched.add('pc');
    }
  }

  return CANONICAL_ORDER.filter((key) => matched.has(key));
}

export function extractRecommendationPlatforms(raw?: RawPlatform[]): PlatformKey[] {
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

export function formatUnixSecondsHuman(seconds?: number): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
  const date = new Date(seconds * 1000);
  return `${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function sanitizeApicalypseSearch(query: string): string {
  return query.replace(/\\/g, '').replace(/"/g, '').trim();
}

export function buildIgdbSearchQuery(sanitizedQuery: string): string {
  return `search "${sanitizedQuery}"; fields name, summary, videos.video_id, cover.image_id, platforms.name, platforms.abbreviation, first_release_date, release_dates.human; limit 12;`;
}

export function buildIgdbRecommendationsQuery(
  mode: Exclude<RecommendationMode, 'combined'>,
  nowMs = Date.now()
): string {
  const nowSec = Math.floor(nowMs / 1000);
  const fields =
    'fields name, summary, videos.video_id, cover.image_id, genres.name, platforms.id, platforms.name, platforms.abbreviation, first_release_date, release_dates.human, hypes, total_rating, total_rating_count;';

  if (mode === 'upcoming') {
    const next12MonthsSec = nowSec + 365 * 24 * 60 * 60;
    return `${fields} where platforms = (6, 130, 167) & cover != null & first_release_date > ${nowSec} & first_release_date <= ${next12MonthsSec} & hypes != null; sort hypes desc; limit 30;`;
  }

  const last90DaysSec = nowSec - 90 * 24 * 60 * 60;
  return `${fields} where platforms = (6, 130, 167) & cover != null & first_release_date >= ${last90DaysSec} & first_release_date <= ${nowSec} & total_rating_count > 10 & total_rating != null; sort total_rating desc; limit 30;`;
}

export function buildIgdbPreviewMediaQuery(opts: {
  title: string;
  igdbId?: number;
}): string | null {
  if (typeof opts.igdbId === 'number' && Number.isFinite(opts.igdbId)) {
    return `where id = ${Math.floor(opts.igdbId)}; fields summary, videos.video_id; limit 1;`;
  }
  const sanitized = sanitizeApicalypseSearch(opts.title);
  return sanitized
    ? `search "${sanitized}"; fields summary, videos.video_id; limit 1;`
    : null;
}

/**
 * Unwraps common IGDB proxy response shapes: raw array, `{ data: [...] }`,
 * `{ results: [...] }`, or a JSON-encoded string.
 */
export function unwrapIgdbProxyRows(raw: unknown): IgdbRawGame[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
      value = JSON.parse(trimmed) as unknown;
    } catch {
      return [];
    }
  }

  if (Array.isArray(value)) {
    return value as IgdbRawGame[];
  }
  if (value && typeof value === 'object') {
    const obj = value as { data?: unknown; results?: unknown };
    if (Array.isArray(obj.data)) return obj.data as IgdbRawGame[];
    if (Array.isArray(obj.results)) return obj.results as IgdbRawGame[];
  }
  return [];
}

export function mapIgdbSearchResults(rawGames: IgdbRawGame[]): CatalogSearchResult[] {
  return (Array.isArray(rawGames) ? rawGames : []).map((game) => {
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

    const humanCandidate = game.release_dates
      ?.find((r) => typeof r.human === 'string' && r.human.trim())
      ?.human?.trim();
    const releaseDateHuman =
      humanCandidate ?? formatUnixSecondsHuman(game.first_release_date) ?? null;

    const videoId = game.videos
      ?.find((v) => typeof v.video_id === 'string' && v.video_id.trim())
      ?.video_id?.trim();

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
}

export function mapIgdbPreviewMedia(rawGames: IgdbRawGame[]): PreviewMediaResponse {
  const match = Array.isArray(rawGames) ? rawGames[0] : undefined;
  if (!match) {
    return { summary: null, videoUrl: null };
  }
  const videoId = match.videos
    ?.find((v) => typeof v.video_id === 'string' && v.video_id.trim())
    ?.video_id?.trim();
  return {
    summary: match.summary?.trim() || null,
    videoUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : null,
  };
}

export function mapIgdbRecommendations(rawGames: IgdbRawGame[]): RecommendedGame[] {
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
