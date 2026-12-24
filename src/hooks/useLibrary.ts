import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GAME_STATUSES,
  type CategorySortMode,
  type GameItem,
  type GameStatus,
  type LibraryState,
  type PlatformKey,
  type Sentiment,
} from '../../shared/types';
import { apiClient } from '../api/client';

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function getSortableReleaseTimestamp(game: GameItem): number | null {
  if (game.firstReleaseTimestamp !== null && Number.isFinite(game.firstReleaseTimestamp)) {
    return game.firstReleaseTimestamp;
  }

  if (game.releaseDateHuman) {
    const trimmed = game.releaseDateHuman.trim();
    const yearMatch = trimmed.match(/\b(19|20)\d{2}\b/);
    if (yearMatch) {
      const year = Number(yearMatch[0]);
      const monthMatch = trimmed.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
      const month = monthMatch ? MONTH_INDEX[monthMatch[1]] ?? 0 : 0;
      return Date.UTC(year, month, 1);
    }
  }

  return null;
}

/**
 * Pure helper to sort games within a single status category.
 * Items without a parseable release date/year always sort last for year modes.
 */
export function sortGamesForCategory(
  games: GameItem[],
  sortMode: CategorySortMode = 'manual'
): GameItem[] {
  const copy = [...games];

  if (sortMode === 'name_asc') {
    return copy.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  }

  if (sortMode === 'name_desc') {
    return copy.sort((a, b) => b.title.localeCompare(a.title, undefined, { sensitivity: 'base' }));
  }

  if (sortMode === 'year_desc' || sortMode === 'year_asc') {
    const dir = sortMode === 'year_desc' ? -1 : 1;
    return copy.sort((a, b) => {
      const ta = getSortableReleaseTimestamp(a);
      const tb = getSortableReleaseTimestamp(b);
      if (ta === null && tb === null) {
        return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
      }
      if (ta === null) return 1;
      if (tb === null) return -1;
      if (ta !== tb) return (ta - tb) * dir;
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
    });
  }

  return copy.sort((a, b) => a.order - b.order);
}

const LOCAL_STORAGE_KEY = 'game_tracker_library_v1';

export const SAVE_DEBOUNCE_MS = 400;

const DEFAULT_LIBRARY_STATE: LibraryState = {
  version: 1,
  seeded: false,
  games: [],
  preferences: {
    pausedColumnCollapsed: false,
  },
  updatedAt: new Date().toISOString(),
};

function normalizeOrders(games: GameItem[]): GameItem[] {
  const normalized: GameItem[] = [];
  for (const status of GAME_STATUSES) {
    const bucket = games
      .filter((g) => g.status === status.key)
      .sort((a, b) => a.order - b.order);
    bucket.forEach((game, index) => {
      normalized.push({ ...game, order: index });
    });
  }
  return normalized;
}

/**
 * Pure helper to move or reorder a game inside or across status columns.
 * Works accurately even when UI filters hide some cards, because it operates on the full column list.
 */
export function moveOrReorderGames(
  games: GameItem[],
  activeId: string,
  targetStatus: GameStatus,
  overGameId?: string | null,
  insertAfter = false
): GameItem[] {
  const activeGame = games.find((g) => g.id === activeId);
  if (!activeGame) return games;

  const nowIso = new Date().toISOString();
  const remaining = games.filter((g) => g.id !== activeId);

  const targetList = remaining
    .filter((g) => g.status === targetStatus)
    .sort((a, b) => a.order - b.order);

  let insertIndex = targetList.length;
  if (overGameId && overGameId !== activeId) {
    const foundIndex = targetList.findIndex((g) => g.id === overGameId);
    if (foundIndex !== -1) {
      insertIndex = insertAfter ? foundIndex + 1 : foundIndex;
    }
  }

  const movedGame: GameItem = {
    ...activeGame,
    status: targetStatus,
    updatedAt: nowIso,
  };

  targetList.splice(insertIndex, 0, movedGame);
  const reindexedTarget = targetList.map((game, index) => ({
    ...game,
    order: index,
  }));

  const otherGames = remaining.filter((g) => g.status !== targetStatus);
  return normalizeOrders([...otherGames, ...reindexedTarget]);
}

function readLocalStorageState(): LibraryState | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LibraryState;
    if (!parsed || !Array.isArray(parsed.games)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLocalStorageState(state: LibraryState): void {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export interface AddGameInput {
  igdbId?: number;
  externalId?: string;
  title: string;
  status: GameStatus;
  platforms: PlatformKey[];
  supportedPlatforms?: PlatformKey[];
  coverUrl: string | null;
  customCoverUrl?: string | null;
  firstReleaseTimestamp?: number | null;
  releaseDateHuman?: string | null;
  summary?: string | null;
  videoUrl?: string | null;
  notes?: string;
}

export function useLibrary(enabled = true) {
  const [library, setLibrary] = useState<LibraryState>(() => {
    return readLocalStorageState() ?? DEFAULT_LIBRARY_STATE;
  });
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  const pendingSaveRef = useRef<LibraryState | null>(null);
  const isSavingRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMigratedRef = useRef(false);

  const cancelPendingSave = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingSaveRef.current = null;
  }, []);

  const flushSaveQueue = useCallback(async () => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    try {
      while (pendingSaveRef.current) {
        const nextToSave = pendingSaveRef.current;
        pendingSaveRef.current = null;
        try {
          const saved = await apiClient.saveLibrary(nextToSave);
          if (pendingSaveRef.current === null) {
            writeLocalStorageState(saved);
          }
          setSyncError(null);
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : 'Offline — saved locally in browser');
        }
      }
    } finally {
      isSavingRef.current = false;
    }
  }, []);

  const persistState = useCallback(
    (updater: (prev: LibraryState) => LibraryState) => {
      setLibrary((prev) => {
        const next = updater(prev);
        const normalized: LibraryState = {
          ...next,
          games: normalizeOrders(next.games),
          updatedAt: new Date().toISOString(),
        };
        writeLocalStorageState(normalized);
        pendingSaveRef.current = normalized;
        if (debounceTimerRef.current !== null) {
          clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          void flushSaveQueue();
        }, SAVE_DEBOUNCE_MS);
        return normalized;
      });
    },
    [flushSaveQueue]
  );

  useEffect(() => {
    const flushOnUnload = () => {
      if (!pendingSaveRef.current) return;
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const payload = JSON.stringify(pendingSaveRef.current);
      pendingSaveRef.current = null;

      let queued = false;
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        try {
          const blob = new Blob([payload], { type: 'application/json' });
          queued = navigator.sendBeacon('/api/library', blob);
        } catch {
          queued = false;
        }
      }
      if (!queued && typeof fetch === 'function') {
        void fetch('/api/library', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    };

    window.addEventListener('pagehide', flushOnUnload);
    window.addEventListener('beforeunload', flushOnUnload);
    return () => {
      window.removeEventListener('pagehide', flushOnUnload);
      window.removeEventListener('beforeunload', flushOnUnload);
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let active = true;
    const cachedLocal = readLocalStorageState();

    apiClient
      .getLibrary()
      .then(async (serverState) => {
        if (!active || pendingSaveRef.current !== null) return;

        if (
          serverState.games.length === 0 &&
          cachedLocal &&
          cachedLocal.games.length > 0 &&
          !hasMigratedRef.current
        ) {
          hasMigratedRef.current = true;
          setLibrary(cachedLocal);
          try {
            const migrated = await apiClient.saveLibrary(cachedLocal);
            if (!active || pendingSaveRef.current !== null) return;
            setLibrary(migrated);
            writeLocalStorageState(migrated);
            setSyncError(null);
          } catch (err) {
            if (!active) return;
            setSyncError(
              err instanceof Error
                ? `Could not migrate local library (${err.message}) — kept safely in browser storage.`
                : 'Could not migrate local library — kept safely in browser storage.'
            );
          }
          return;
        }

        setLibrary(serverState);
        writeLocalStorageState(serverState);
        setSyncError(null);
      })
      .catch(() => {
        if (!active) return;
        if (cachedLocal) {
          setLibrary(cachedLocal);
        }
        setSyncError('Backend unreachable — using local browser storage.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [enabled]);

  const addGame = useCallback(
    (input: AddGameInput): GameItem => {
      const nowIso = new Date().toISOString();
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `game-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const newGame: GameItem = {
        id,
        igdbId: input.igdbId,
        externalId: input.externalId,
        title: input.title.trim(),
        status: input.status,
        order: 9999,
        platforms: input.platforms.length > 0 ? input.platforms : ['pc'],
        supportedPlatforms: input.supportedPlatforms,
        coverUrl: input.coverUrl,
        customCoverUrl: input.customCoverUrl ?? null,
        firstReleaseTimestamp: input.firstReleaseTimestamp ?? null,
        releaseDateHuman: input.releaseDateHuman ?? null,
        sentiment: null,
        summary: input.summary ?? null,
        videoUrl: input.videoUrl ?? null,
        notes: input.notes ?? '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      persistState((prev) => ({
        ...prev,
        games: [...prev.games, newGame],
      }));

      return newGame;
    },
    [persistState]
  );

  const updateGame = useCallback(
    (gameId: string, patch: Partial<Omit<GameItem, 'id' | 'createdAt'>>) => {
      const nowIso = new Date().toISOString();
      persistState((prev) => {
        const target = prev.games.find((g) => g.id === gameId);
        if (!target) return prev;

        let updatedGames = prev.games.map((g) =>
          g.id === gameId
            ? {
                ...g,
                ...patch,
                updatedAt: nowIso,
              }
            : g
        );

        if (patch.status && patch.status !== target.status) {
          updatedGames = moveOrReorderGames(updatedGames, gameId, patch.status);
        }

        return {
          ...prev,
          games: updatedGames,
        };
      });
    },
    [persistState]
  );

  const deleteGame = useCallback(
    (gameId: string) => {
      persistState((prev) => ({
        ...prev,
        games: prev.games.filter((g) => g.id !== gameId),
      }));
    },
    [persistState]
  );

  const toggleSentiment = useCallback(
    (gameId: string, clicked: Exclude<Sentiment, null>) => {
      const nowIso = new Date().toISOString();
      persistState((prev) => ({
        ...prev,
        games: prev.games.map((g) =>
          g.id === gameId
            ? {
                ...g,
                sentiment: g.sentiment === clicked ? null : clicked,
                updatedAt: nowIso,
              }
            : g
        ),
      }));
    },
    [persistState]
  );

  const togglePlatinum = useCallback(
    (gameId: string) => {
      const nowIso = new Date().toISOString();
      persistState((prev) => ({
        ...prev,
        games: prev.games.map((g) =>
          g.id === gameId
            ? {
                ...g,
                platinumed: !g.platinumed,
                updatedAt: nowIso,
              }
            : g
        ),
      }));
    },
    [persistState]
  );

  const moveGameToStatus = useCallback(
    (gameId: string, targetStatus: GameStatus) => {
      persistState((prev) => ({
        ...prev,
        games: moveOrReorderGames(prev.games, gameId, targetStatus),
      }));
    },
    [persistState]
  );

  const moveGameBoundary = useCallback(
    (gameId: string, boundary: 'top' | 'bottom') => {
      persistState((prev) => {
        const target = prev.games.find((g) => g.id === gameId);
        if (!target) return prev;
        const activeSort = prev.preferences.categorySorts?.[target.status] ?? 'manual';
        const baseSorted = sortGamesForCategory(
          prev.games.filter((g) => g.status === target.status),
          activeSort
        ).map((g, idx) => ({ ...g, order: idx }));
        const workingGames = [
          ...prev.games.filter((g) => g.status !== target.status),
          ...baseSorted,
        ];
        const columnGames = baseSorted.filter((g) => g.id !== gameId);

        const nextPreferences =
          activeSort !== 'manual'
            ? {
                ...prev.preferences,
                categorySorts: {
                  ...prev.preferences.categorySorts,
                  [target.status]: 'manual' as CategorySortMode,
                },
              }
            : prev.preferences;

        if (boundary === 'top') {
          const first = columnGames[0];
          return {
            ...prev,
            preferences: nextPreferences,
            games: moveOrReorderGames(workingGames, gameId, target.status, first?.id ?? null, false),
          };
        }

        const last = columnGames[columnGames.length - 1];
        return {
          ...prev,
          preferences: nextPreferences,
          games: moveOrReorderGames(workingGames, gameId, target.status, last?.id ?? null, true),
        };
      });
    },
    [persistState]
  );

  const commitReorderedGames = useCallback(
    (nextGames: GameItem[]) => {
      persistState((prev) => ({
        ...prev,
        games: nextGames,
      }));
    },
    [persistState]
  );

  const togglePausedCollapsed = useCallback(() => {
    persistState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        pausedColumnCollapsed: !prev.preferences.pausedColumnCollapsed,
      },
    }));
  }, [persistState]);

  const toggleRecommendedCollapsed = useCallback(() => {
    persistState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        recommendedCollapsed: !prev.preferences.recommendedCollapsed,
      },
    }));
  }, [persistState]);

  const dismissRecommendation = useCallback(
    (igdbId: number) => {
      if (!Number.isInteger(igdbId) || igdbId <= 0) return;
      persistState((prev) => {
        const existing = prev.preferences.dismissedRecommendationIds ?? [];
        if (existing.includes(igdbId)) return prev;
        return {
          ...prev,
          preferences: {
            ...prev.preferences,
            dismissedRecommendationIds: [...existing, igdbId],
          },
        };
      });
    },
    [persistState]
  );

  const resetDismissedRecommendations = useCallback(() => {
    persistState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        dismissedRecommendationIds: [],
      },
    }));
  }, [persistState]);

  const setCategorySort = useCallback(
    (status: GameStatus, sortMode: CategorySortMode) => {
      persistState((prev) => ({
        ...prev,
        preferences: {
          ...prev.preferences,
          categorySorts: {
            ...prev.preferences.categorySorts,
            [status]: sortMode,
          },
        },
      }));
    },
    [persistState]
  );

  const clearSampleData = useCallback(async () => {
    cancelPendingSave();
    try {
      const updated = await apiClient.clearSampleData();
      setLibrary(updated);
      writeLocalStorageState(updated);
      setSyncError(null);
    } catch {
      persistState((prev) => ({
        ...prev,
        games: prev.games.filter((g) => !g.isSample),
      }));
    }
  }, [cancelPendingSave, persistState]);

  const restoreSampleData = useCallback(async () => {
    cancelPendingSave();
    const updated = await apiClient.restoreSampleData();
    setLibrary(updated);
    writeLocalStorageState(updated);
    setSyncError(null);
  }, [cancelPendingSave]);

  const importLibraryJson = useCallback(async (payload: unknown) => {
    cancelPendingSave();
    const updated = await apiClient.saveLibrary(payload);
    setLibrary(updated);
    writeLocalStorageState(updated);
    setSyncError(null);
    return updated;
  }, [cancelPendingSave]);

  const exportLibraryJson = useCallback(() => {
    const dataStr = JSON.stringify(library, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vaultplay-library-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [library]);

  return {
    library,
    loading,
    syncError,
    addGame,
    updateGame,
    deleteGame,
    toggleSentiment,
    togglePlatinum,
    moveGameToStatus,
    moveGameBoundary,
    commitReorderedGames,
    togglePausedCollapsed,
    toggleRecommendedCollapsed,
    dismissRecommendation,
    resetDismissedRecommendations,
    setCategorySort,
    clearSampleData,
    restoreSampleData,
    importLibraryJson,
    exportLibraryJson,
  };
}
