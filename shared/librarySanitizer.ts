import {
  CATEGORY_SORT_OPTIONS,
  GAME_STATUSES,
  PLATFORMS,
  RATING_SYSTEMS,
  type CategorySortMode,
  type GameItem,
  type GameStatus,
  type LayoutMode,
  type LibraryState,
  type PlatformKey,
  type RatingSystem,
  type Sentiment,
  type UserPreferences,
} from './types.js';

const VALID_STATUSES = new Set<GameStatus>(GAME_STATUSES.map((s) => s.key));
const VALID_PLATFORMS = new Set<PlatformKey>(PLATFORMS.map((p) => p.key));
const VALID_SORT_MODES = new Set<CategorySortMode>(CATEGORY_SORT_OPTIONS.map((o) => o.key));
const VALID_RATING_SYSTEMS = new Set<RatingSystem>(RATING_SYSTEMS.map((r) => r.key));

export const MIN_UI_ZOOM = 70;
export const MAX_UI_ZOOM = 150;
export const UI_ZOOM_STEP = 10;
export const DEFAULT_UI_ZOOM = 100;

/**
 * Normalizes any saved layout mode value. Migrates legacy/removed modes
 * cleanly to `'hybrid'`.
 */
export function normalizeLayoutMode(input: unknown): LayoutMode {
  return input === 'covers' ? 'covers' : 'hybrid';
}

export function sanitizeStarRating(input: unknown): number | undefined {
  if (typeof input !== 'number' || !Number.isFinite(input)) return undefined;
  const rounded = Math.round(input);
  return rounded >= 1 && rounded <= 5 ? rounded : undefined;
}

export function sanitizeScoreRating(input: unknown): number | undefined {
  if (typeof input !== 'number' || !Number.isFinite(input)) return undefined;
  const rounded = Math.round(input);
  return rounded >= 1 && rounded <= 10 ? rounded : undefined;
}

export function sanitizeUiZoomPercent(input: unknown): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) return DEFAULT_UI_ZOOM;
  const snapped = Math.round(input / UI_ZOOM_STEP) * UI_ZOOM_STEP;
  return Math.min(MAX_UI_ZOOM, Math.max(MIN_UI_ZOOM, snapped));
}

export function createEmptyLibraryState(): LibraryState {
  return {
    version: 1,
    seeded: false,
    games: [],
    preferences: {
      pausedColumnCollapsed: false,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function sanitizePlatforms(input: unknown): PlatformKey[] {
  if (!Array.isArray(input)) return ['pc'];
  const filtered = input.filter(
    (item): item is PlatformKey =>
      typeof item === 'string' && VALID_PLATFORMS.has(item as PlatformKey)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : ['pc'];
}

export function sanitizeSentiment(input: unknown): Sentiment {
  if (input === 'love' || input === 'like' || input === 'dislike') return input;
  return null;
}

export function sanitizeStatus(input: unknown): GameStatus {
  if (typeof input === 'string' && VALID_STATUSES.has(input as GameStatus)) {
    return input as GameStatus;
  }
  return 'in_queue';
}

export function normalizeColumnOrders(games: GameItem[]): GameItem[] {
  const result: GameItem[] = [];
  for (const statusMeta of GAME_STATUSES) {
    const columnGames = games
      .filter((g) => g.status === statusMeta.key)
      .sort((a, b) => a.order - b.order);
    columnGames.forEach((game, index) => {
      result.push({
        ...game,
        order: index,
      });
    });
  }
  return result;
}

export function sanitizeGame(raw: unknown, fallbackIndex: number): GameItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) return null;

  const nowIso = new Date().toISOString();
  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim()
      : `game-${Date.now()}-${fallbackIndex}`;

  const supported = Array.isArray(obj.supportedPlatforms)
    ? obj.supportedPlatforms.filter(
        (p): p is PlatformKey =>
          typeof p === 'string' && VALID_PLATFORMS.has(p as PlatformKey)
      )
    : undefined;

  return {
    id,
    igdbId: typeof obj.igdbId === 'number' ? obj.igdbId : undefined,
    externalId: typeof obj.externalId === 'string' ? obj.externalId : undefined,
    title,
    status: sanitizeStatus(obj.status),
    order:
      typeof obj.order === 'number' && Number.isFinite(obj.order)
        ? obj.order
        : fallbackIndex,
    platforms: sanitizePlatforms(obj.platforms),
    supportedPlatforms:
      supported && supported.length > 0 ? Array.from(new Set(supported)) : undefined,
    coverUrl:
      typeof obj.coverUrl === 'string' && obj.coverUrl.trim() ? obj.coverUrl.trim() : null,
    customCoverUrl:
      typeof obj.customCoverUrl === 'string' && obj.customCoverUrl.trim()
        ? obj.customCoverUrl.trim()
        : null,
    firstReleaseTimestamp:
      typeof obj.firstReleaseTimestamp === 'number' &&
      Number.isFinite(obj.firstReleaseTimestamp)
        ? obj.firstReleaseTimestamp
        : null,
    releaseDateHuman:
      typeof obj.releaseDateHuman === 'string' && obj.releaseDateHuman.trim()
        ? obj.releaseDateHuman.trim()
        : null,
    sentiment: sanitizeSentiment(obj.sentiment),
    starRating: sanitizeStarRating(obj.starRating),
    scoreRating: sanitizeScoreRating(obj.scoreRating),
    platinumed: obj.platinumed === true ? true : undefined,
    summary:
      typeof obj.summary === 'string' && obj.summary.trim() ? obj.summary.trim() : null,
    videoUrl:
      typeof obj.videoUrl === 'string' && obj.videoUrl.trim() ? obj.videoUrl.trim() : null,
    notes: typeof obj.notes === 'string' ? obj.notes : '',
    isSample: obj.isSample === true ? true : undefined,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : nowIso,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : nowIso,
  };
}

export function sanitizePreferences(raw: unknown): UserPreferences {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const categorySorts: Partial<Record<GameStatus, CategorySortMode>> = {};

  if (obj.categorySorts && typeof obj.categorySorts === 'object') {
    for (const [k, v] of Object.entries(obj.categorySorts as Record<string, unknown>)) {
      if (
        VALID_STATUSES.has(k as GameStatus) &&
        typeof v === 'string' &&
        VALID_SORT_MODES.has(v as CategorySortMode)
      ) {
        categorySorts[k as GameStatus] = v as CategorySortMode;
      }
    }
  }

  const dismissedRecommendationIds = Array.isArray(obj.dismissedRecommendationIds)
    ? Array.from(
        new Set(
          obj.dismissedRecommendationIds.filter(
            (id): id is number =>
              typeof id === 'number' && Number.isInteger(id) && id > 0
          )
        )
      )
    : [];

  const hiddenCategories = Array.isArray(obj.hiddenCategories)
    ? Array.from(
        new Set(
          obj.hiddenCategories.filter(
            (status): status is GameStatus =>
              typeof status === 'string' && VALID_STATUSES.has(status as GameStatus)
          )
        )
      )
    : [];

  const layoutMode: LayoutMode | undefined =
    typeof obj.layoutMode === 'string' && obj.layoutMode.trim()
      ? normalizeLayoutMode(obj.layoutMode)
      : undefined;

  const ratingSystem: RatingSystem | undefined =
    typeof obj.ratingSystem === 'string' &&
    VALID_RATING_SYSTEMS.has(obj.ratingSystem as RatingSystem)
      ? (obj.ratingSystem as RatingSystem)
      : undefined;

  const uiZoomPercent =
    typeof obj.uiZoomPercent === 'number' && Number.isFinite(obj.uiZoomPercent)
      ? sanitizeUiZoomPercent(obj.uiZoomPercent)
      : undefined;

  return {
    pausedColumnCollapsed: Boolean(obj.pausedColumnCollapsed),
    ...(Object.keys(categorySorts).length > 0 ? { categorySorts } : {}),
    ...(typeof obj.recommendedCollapsed === 'boolean'
      ? { recommendedCollapsed: obj.recommendedCollapsed }
      : {}),
    ...(dismissedRecommendationIds.length > 0 ? { dismissedRecommendationIds } : {}),
    ...(layoutMode ? { layoutMode } : {}),
    ...(ratingSystem ? { ratingSystem } : {}),
    ...(hiddenCategories.length > 0 ? { hiddenCategories } : {}),
    ...(typeof obj.autoHideEmptyCategories === 'boolean'
      ? { autoHideEmptyCategories: obj.autoHideEmptyCategories }
      : {}),
    ...(typeof obj.showRecommendations === 'boolean'
      ? { showRecommendations: obj.showRecommendations }
      : {}),
    ...(typeof obj.rightPanelOpen === 'boolean'
      ? { rightPanelOpen: obj.rightPanelOpen }
      : {}),
    ...(uiZoomPercent !== undefined ? { uiZoomPercent } : {}),
  };
}

export function sanitizeLibraryPayload(raw: unknown): LibraryState {
  const nowIso = new Date().toISOString();
  if (Array.isArray(raw)) {
    const games = raw
      .map((item, idx) => sanitizeGame(item, idx))
      .filter((g): g is GameItem => g !== null);
    return {
      version: 1,
      seeded: false,
      games: normalizeColumnOrders(games),
      preferences: { pausedColumnCollapsed: false },
      updatedAt: nowIso,
    };
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error(
      'Invalid library JSON payload. Expected a library object or array of games.'
    );
  }

  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.games)) {
    throw new Error('Invalid library JSON payload: missing "games" array.');
  }

  const games = obj.games
    .map((item, idx) => sanitizeGame(item, idx))
    .filter((g): g is GameItem => g !== null);

  return {
    version: 1,
    seeded: typeof obj.seeded === 'boolean' ? obj.seeded : false,
    games: normalizeColumnOrders(games),
    preferences: sanitizePreferences(obj.preferences),
    updatedAt: nowIso,
  };
}
