import fs from 'node:fs/promises';
import path from 'node:path';
import {
  CATEGORY_SORT_OPTIONS,
  GAME_STATUSES,
  PLATFORMS,
  type CategorySortMode,
  type GameItem,
  type GameStatus,
  type LibraryState,
  type PlatformKey,
  type Sentiment,
  type UserPreferences,
} from '../shared/types.js';
import { createInitialLibraryState, createSeedGames } from './seedData.js';

const VALID_STATUSES = new Set<GameStatus>(GAME_STATUSES.map((s) => s.key));
const VALID_PLATFORMS = new Set<PlatformKey>(PLATFORMS.map((p) => p.key));
const VALID_SORT_MODES = new Set<CategorySortMode>(CATEGORY_SORT_OPTIONS.map((o) => o.key));

function sanitizePlatforms(input: unknown): PlatformKey[] {
  if (!Array.isArray(input)) return ['pc'];
  const filtered = input.filter(
    (item): item is PlatformKey => typeof item === 'string' && VALID_PLATFORMS.has(item as PlatformKey)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : ['pc'];
}

function sanitizeSentiment(input: unknown): Sentiment {
  if (input === 'love' || input === 'like' || input === 'dislike') return input;
  return null;
}

function sanitizeStatus(input: unknown): GameStatus {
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

function sanitizeGame(raw: unknown, fallbackIndex: number): GameItem | null {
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
        (p): p is PlatformKey => typeof p === 'string' && VALID_PLATFORMS.has(p as PlatformKey)
      )
    : undefined;

  return {
    id,
    igdbId: typeof obj.igdbId === 'number' ? obj.igdbId : undefined,
    externalId: typeof obj.externalId === 'string' ? obj.externalId : undefined,
    title,
    status: sanitizeStatus(obj.status),
    order: typeof obj.order === 'number' && Number.isFinite(obj.order) ? obj.order : fallbackIndex,
    platforms: sanitizePlatforms(obj.platforms),
    supportedPlatforms: supported && supported.length > 0 ? Array.from(new Set(supported)) : undefined,
    coverUrl: typeof obj.coverUrl === 'string' && obj.coverUrl.trim() ? obj.coverUrl.trim() : null,
    customCoverUrl:
      typeof obj.customCoverUrl === 'string' && obj.customCoverUrl.trim()
        ? obj.customCoverUrl.trim()
        : null,
    firstReleaseTimestamp:
      typeof obj.firstReleaseTimestamp === 'number' && Number.isFinite(obj.firstReleaseTimestamp)
        ? obj.firstReleaseTimestamp
        : null,
    releaseDateHuman:
      typeof obj.releaseDateHuman === 'string' && obj.releaseDateHuman.trim()
        ? obj.releaseDateHuman.trim()
        : null,
    sentiment: sanitizeSentiment(obj.sentiment),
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

function sanitizePreferences(raw: unknown): UserPreferences {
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

  return {
    pausedColumnCollapsed: Boolean(obj.pausedColumnCollapsed),
    ...(Object.keys(categorySorts).length > 0 ? { categorySorts } : {}),
    ...(typeof obj.recommendedCollapsed === 'boolean'
      ? { recommendedCollapsed: obj.recommendedCollapsed }
      : {}),
    ...(dismissedRecommendationIds.length > 0 ? { dismissedRecommendationIds } : {}),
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
    throw new Error('Invalid library JSON payload. Expected a library object or array of games.');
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

/**
 * Local JSON persistence with serialized write queue so concurrent mutations never race.
 */
export class LibraryStorage {
  private filePath: string;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'library.json');
  }

  setDataDir(dataDir: string): void {
    this.filePath = path.join(dataDir, 'library.json');
  }

  getDataDir(): string {
    return path.dirname(this.filePath);
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(fn, fn);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private async writeStateToDisk(state: LibraryState): Promise<LibraryState> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const normalized: LibraryState = {
      ...state,
      version: 1,
      games: normalizeColumnOrders(state.games),
      updatedAt: new Date().toISOString(),
    };
    await fs.writeFile(this.filePath, JSON.stringify(normalized, null, 2), 'utf8');
    return normalized;
  }

  async getLibrary(): Promise<LibraryState> {
    return this.enqueue(async () => {
      try {
        const raw = await fs.readFile(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as unknown;
        return sanitizeLibraryPayload(parsed);
      } catch {
        const initial = createInitialLibraryState();
        return this.writeStateToDisk(initial);
      }
    });
  }

  async saveLibrary(rawPayload: unknown): Promise<LibraryState> {
    return this.enqueue(async () => {
      const sanitized = sanitizeLibraryPayload(rawPayload);
      return this.writeStateToDisk(sanitized);
    });
  }

  async clearSampleData(): Promise<LibraryState> {
    return this.enqueue(async () => {
      let current: LibraryState;
      try {
        const raw = await fs.readFile(this.filePath, 'utf8');
        current = sanitizeLibraryPayload(JSON.parse(raw));
      } catch {
        current = createInitialLibraryState();
      }
      const remaining = current.games.filter((g) => !g.isSample);
      return this.writeStateToDisk({
        ...current,
        seeded: true,
        games: remaining,
      });
    });
  }

  async restoreSampleData(): Promise<LibraryState> {
    return this.enqueue(async () => {
      let current: LibraryState;
      try {
        const raw = await fs.readFile(this.filePath, 'utf8');
        current = sanitizeLibraryPayload(JSON.parse(raw));
      } catch {
        current = createInitialLibraryState();
      }
      const existingIds = new Set(current.games.map((g) => g.id));
      const seedsToAdd = createSeedGames().filter((s) => !existingIds.has(s.id));
      const merged = [...current.games];
      for (const seed of seedsToAdd) {
        const maxOrder = merged
          .filter((g) => g.status === seed.status)
          .reduce((max, g) => Math.max(max, g.order), -1);
        merged.push({ ...seed, order: maxOrder + 1 });
      }
      return this.writeStateToDisk({
        ...current,
        seeded: true,
        games: merged,
      });
    });
  }

  async importLibrary(rawPayload: unknown): Promise<LibraryState> {
    return this.enqueue(async () => {
      const imported = sanitizeLibraryPayload(rawPayload);
      return this.writeStateToDisk(imported);
    });
  }
}
