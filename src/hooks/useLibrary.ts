import {
  collection,
  doc,
  onSnapshot,
  type Firestore,
} from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  normalizeColumnOrders,
  sanitizeLibraryPayload,
  sanitizeScoreRating,
  sanitizeStarRating,
  sanitizeUiZoomPercent,
} from '../../shared/librarySanitizer';
import { createSeedGames } from '../../shared/seedData';
import {
  type CategorySortMode,
  type GameItem,
  type GameStatus,
  type LayoutMode,
  type LibraryState,
  type PlatformKey,
  type RatingSystem,
  type Sentiment,
  type UserPreferences,
} from '../../shared/types';
import {
  API_BASE_URL_CHANGED_EVENT,
  apiClient,
  getStoredApiBaseUrl,
  isNativeCapacitorApp,
  resolveApiUrl,
} from '../api/client';
import { db, isFirebaseConfigured } from '../lib/firebase';
import {
  commitFirestoreSyncBatch,
  computeFirestoreSyncBatch,
  deserializeGameFromFirestore,
  deserializeUserDocFromFirestore,
  mergeGamesIntoFirestoreLibrary,
  replaceFirestoreLibrary,
  serializeComparableUserDoc,
  serializeGameForFirestore,
} from '../lib/firestoreLibrary';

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
      const monthMatch = trimmed
        .toLowerCase()
        .match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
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
const CLOUD_MIGRATED_KEY_PREFIX = 'vaultplay_cloud_migrated_';

export const SAVE_DEBOUNCE_MS = 400;
const CLOUD_SAVE_DEBOUNCE_MS = 250;

const DEFAULT_LIBRARY_STATE: LibraryState = {
  version: 1,
  seeded: false,
  games: [],
  preferences: {
    pausedColumnCollapsed: false,
  },
  updatedAt: new Date().toISOString(),
};

function getCacheKey(userUid: string | null): string {
  return userUid ? `${LOCAL_STORAGE_KEY}_${userUid}` : LOCAL_STORAGE_KEY;
}

function normalizeOrders(games: GameItem[]): GameItem[] {
  return normalizeColumnOrders(games);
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

/**
 * Pure helper to swap a game one position up or down inside its current status lane.
 * Gracefully no-ops at the top or bottom boundary and reports when an auto-sorted
 * lane switches back to manual order.
 */
export function moveGameStepInCategory(
  games: GameItem[],
  gameId: string,
  direction: 'up' | 'down',
  categorySorts?: Partial<Record<GameStatus, CategorySortMode>>
): {
  games: GameItem[];
  status: GameStatus | null;
  switchedToManual: boolean;
  changed: boolean;
} {
  const target = games.find((g) => g.id === gameId);
  if (!target) {
    return { games, status: null, switchedToManual: false, changed: false };
  }

  const activeSort = categorySorts?.[target.status] ?? 'manual';
  const laneGames = sortGamesForCategory(
    games.filter((g) => g.status === target.status),
    activeSort
  );
  const idx = laneGames.findIndex((g) => g.id === gameId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;

  if (idx === -1 || swapIdx < 0 || swapIdx >= laneGames.length) {
    return { games, status: target.status, switchedToManual: false, changed: false };
  }

  const nowIso = new Date().toISOString();
  const nextLane = [...laneGames];
  const movedGame = { ...nextLane[idx], updatedAt: nowIso };
  nextLane[idx] = nextLane[swapIdx];
  nextLane[swapIdx] = movedGame;

  const reindexedLane = nextLane.map((game, index) => ({
    ...game,
    order: index,
  }));
  const otherGames = games.filter((g) => g.status !== target.status);

  return {
    games: normalizeOrders([...otherGames, ...reindexedLane]),
    status: target.status,
    switchedToManual: activeSort !== 'manual',
    changed: true,
  };
}

function readLocalStorageState(key = LOCAL_STORAGE_KEY): LibraryState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LibraryState;
    if (!parsed || !Array.isArray(parsed.games)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLocalStorageState(state: LibraryState, key = LOCAL_STORAGE_KEY): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function markMigrationPromptDismissed(userUid: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${CLOUD_MIGRATED_KEY_PREFIX}${userUid}`, '1');
  } catch {
    // ignore
  }
}

function isMigrationPromptDismissed(userUid: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(`${CLOUD_MIGRATED_KEY_PREFIX}${userUid}`) === '1';
  } catch {
    return false;
  }
}

async function discoverLocalLibrarySource(): Promise<{
  source: 'server' | 'localStorage';
  payload: LibraryState;
} | null> {
  // Prefer local Express server (`GET /api/library`) when reachable
  if (!isNativeCapacitorApp() || Boolean(getStoredApiBaseUrl())) {
    try {
      const serverState = await apiClient.getLibrary();
      if (serverState.games.length > 0) {
        return {
          source: 'server',
          payload: sanitizeLibraryPayload(serverState),
        };
      }
    } catch {
      // Server offline/unreachable; fall back to legacy browser cache
    }
  }

  const legacyLocal = readLocalStorageState(LOCAL_STORAGE_KEY);
  if (legacyLocal && legacyLocal.games.length > 0) {
    try {
      return {
        source: 'localStorage',
        payload: sanitizeLibraryPayload(legacyLocal),
      };
    } catch {
      return null;
    }
  }

  return null;
}

export interface LocalMigrationCandidate {
  count: number;
  source: 'server' | 'localStorage';
  payload: LibraryState;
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

export function useLibrary(enabled = true, userUid: string | null = null) {
  const cloudMode = Boolean(isFirebaseConfigured && db && userUid);
  const cacheKey = getCacheKey(cloudMode ? userUid : null);

  const [library, setLibrary] = useState<LibraryState>(() => {
    return readLocalStorageState(cacheKey) ?? DEFAULT_LIBRARY_STATE;
  });
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [backendUrlVersion, setBackendUrlVersion] = useState(0);
  const [localMigrationCandidate, setLocalMigrationCandidate] =
    useState<LocalMigrationCandidate | null>(null);

  useEffect(() => {
    const handleBackendUrlChange = () => {
      setBackendUrlVersion((v) => v + 1);
    };
    window.addEventListener(API_BASE_URL_CHANGED_EVENT, handleBackendUrlChange);
    return () => {
      window.removeEventListener(API_BASE_URL_CHANGED_EVENT, handleBackendUrlChange);
    };
  }, []);

  // Legacy HTTP mode refs
  const pendingSaveRef = useRef<LibraryState | null>(null);
  const isSavingRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMigratedRef = useRef(false);

  // Cloud Firestore mode refs
  const remoteGamesMapRef = useRef<Map<string, GameItem>>(new Map());
  const remoteGamesSerializedRef = useRef<Map<string, string>>(new Map());
  const remoteUserMetaRef = useRef<{
    seeded: boolean;
    preferences: UserPreferences;
    updatedAt: string;
  }>({
    seeded: false,
    preferences: { pausedColumnCollapsed: false },
    updatedAt: DEFAULT_LIBRARY_STATE.updatedAt,
  });
  const remotePrefsSerializedRef = useRef<string | null>(null);
  const dirtyLocalGamesRef = useRef<Map<string, GameItem>>(new Map());
  const pendingDeletedIdsRef = useRef<Set<string>>(new Set());
  const prefsDirtyRef = useRef(false);
  const localPrefsRef = useRef<Pick<LibraryState, 'seeded' | 'preferences'>>({
    seeded: false,
    preferences: { pausedColumnCollapsed: false },
  });
  const cloudFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudSavingRef = useRef(false);
  const cloudDirtyPendingRef = useRef(false);
  const hasCheckedMigrationRef = useRef(false);
  const latestLibraryRef = useRef<LibraryState>(library);
  latestLibraryRef.current = library;

  const cancelPendingSave = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingSaveRef.current = null;

    if (cloudFlushTimerRef.current !== null) {
      clearTimeout(cloudFlushTimerRef.current);
      cloudFlushTimerRef.current = null;
    }
  }, []);

  const flushCloudQueue = useCallback(async () => {
    if (!cloudMode || !db || !userUid) return;
    if (cloudSavingRef.current) {
      cloudDirtyPendingRef.current = true;
      return;
    }

    cloudSavingRef.current = true;
    const firestore: Firestore = db;
    const uid = userUid;

    try {
      do {
        cloudDirtyPendingRef.current = false;

        const snapshotState = latestLibraryRef.current;
        const plan = computeFirestoreSyncBatch({
          remoteGamesSerialized: remoteGamesSerializedRef.current,
          nextGames: snapshotState.games,
          explicitDeletedIds: pendingDeletedIdsRef.current,
          remotePrefsSerialized: remotePrefsSerializedRef.current,
          nextState: snapshotState,
        });

        if (plan.upserts.length === 0 && plan.deletes.length === 0 && !plan.userDoc) {
          break;
        }

        const flushedGameSerialized = new Map<string, string>();
        for (const item of plan.upserts) {
          flushedGameSerialized.set(item.id, item.serialized);
        }
        const flushedDeletes = [...plan.deletes];
        const flushedUserDoc = plan.userDoc;

        try {
          await commitFirestoreSyncBatch(firestore, uid, plan);

          for (const [id, serialized] of flushedGameSerialized.entries()) {
            remoteGamesSerializedRef.current.set(id, serialized);
            const dirtyGame = dirtyLocalGamesRef.current.get(id);
            if (dirtyGame && JSON.stringify(serializeGameForFirestore(dirtyGame)) === serialized) {
              dirtyLocalGamesRef.current.delete(id);
            }
          }
          for (const delId of flushedDeletes) {
            remoteGamesSerializedRef.current.delete(delId);
            remoteGamesMapRef.current.delete(delId);
            pendingDeletedIdsRef.current.delete(delId);
          }
          if (flushedUserDoc) {
            remotePrefsSerializedRef.current = flushedUserDoc.serialized;
            if (
              serializeComparableUserDoc(localPrefsRef.current) === flushedUserDoc.serialized
            ) {
              prefsDirtyRef.current = false;
            }
          }
          setSyncError(null);
        } catch (err) {
          setSyncError(
            err instanceof Error
              ? `Cloud sync error: ${err.message}`
              : 'Offline — changes cached locally and will sync when back online.'
          );
          break;
        }
      } while (cloudDirtyPendingRef.current);
    } finally {
      cloudSavingRef.current = false;
    }
  }, [cloudMode, userUid]);

  const flushSaveQueue = useCallback(async () => {
    if (cloudMode) {
      await flushCloudQueue();
      return;
    }

    if (isSavingRef.current) return;
    isSavingRef.current = true;
    try {
      while (pendingSaveRef.current) {
        const nextToSave = pendingSaveRef.current;
        pendingSaveRef.current = null;
        try {
          const saved = await apiClient.saveLibrary(nextToSave);
          if (pendingSaveRef.current === null) {
            writeLocalStorageState(saved, LOCAL_STORAGE_KEY);
          }
          setSyncError(null);
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : 'Offline — saved locally in browser');
        }
      }
    } finally {
      isSavingRef.current = false;
    }
  }, [cloudMode, flushCloudQueue]);

  const persistState = useCallback(
    (updater: (prev: LibraryState) => LibraryState) => {
      setLibrary((prev) => {
        const next = updater(prev);
        const normalized: LibraryState = {
          ...next,
          games: normalizeOrders(next.games),
          updatedAt: new Date().toISOString(),
        };
        latestLibraryRef.current = normalized;
        writeLocalStorageState(normalized, cacheKey);

        if (cloudMode) {
          const prevIds = new Set(prev.games.map((g) => g.id));
          const nextIds = new Set(normalized.games.map((g) => g.id));

          for (const id of prevIds) {
            if (!nextIds.has(id)) {
              pendingDeletedIdsRef.current.add(id);
              dirtyLocalGamesRef.current.delete(id);
            }
          }

          const prevSerialized = new Map<string, string>();
          for (const g of prev.games) {
            prevSerialized.set(g.id, JSON.stringify(serializeGameForFirestore(g)));
          }
          for (const g of normalized.games) {
            pendingDeletedIdsRef.current.delete(g.id);
            const nextSer = JSON.stringify(serializeGameForFirestore(g));
            if (prevSerialized.get(g.id) !== nextSer || remoteGamesSerializedRef.current.get(g.id) !== nextSer) {
              dirtyLocalGamesRef.current.set(g.id, g);
            }
          }

          localPrefsRef.current = {
            seeded: normalized.seeded,
            preferences: normalized.preferences,
          };
          if (
            serializeComparableUserDoc(localPrefsRef.current) !==
            remotePrefsSerializedRef.current
          ) {
            prefsDirtyRef.current = true;
          }

          if (cloudFlushTimerRef.current !== null) {
            clearTimeout(cloudFlushTimerRef.current);
          }
          cloudFlushTimerRef.current = setTimeout(() => {
            cloudFlushTimerRef.current = null;
            void flushCloudQueue();
          }, CLOUD_SAVE_DEBOUNCE_MS);
        } else {
          pendingSaveRef.current = normalized;
          if (debounceTimerRef.current !== null) {
            clearTimeout(debounceTimerRef.current);
          }
          debounceTimerRef.current = setTimeout(() => {
            debounceTimerRef.current = null;
            void flushSaveQueue();
          }, SAVE_DEBOUNCE_MS);
        }

        return normalized;
      });
    },
    [cacheKey, cloudMode, flushCloudQueue, flushSaveQueue]
  );

  // Flush legacy local HTTP saves on tab close
  useEffect(() => {
    const flushOnUnload = () => {
      if (cloudMode || !pendingSaveRef.current) return;
      if (isNativeCapacitorApp() && !getStoredApiBaseUrl()) return;
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const payload = JSON.stringify(pendingSaveRef.current);
      pendingSaveRef.current = null;
      const targetUrl = resolveApiUrl('/api/library');

      let queued = false;
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        try {
          const blob = new Blob([payload], { type: 'application/json' });
          queued = navigator.sendBeacon(targetUrl, blob);
        } catch {
          queued = false;
        }
      }
      if (!queued && typeof fetch === 'function') {
        void fetch(targetUrl, {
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
      if (cloudFlushTimerRef.current !== null) {
        clearTimeout(cloudFlushTimerRef.current);
        cloudFlushTimerRef.current = null;
      }
    };
  }, [cloudMode]);

  // Cloud Firestore real-time subscription (`users/{uid}` + `users/{uid}/games`)
  useEffect(() => {
    if (!enabled || !cloudMode || !db || !userUid) {
      return;
    }

    let active = true;
    const firestore: Firestore = db;
    const uid = userUid;
    const userCacheKey = getCacheKey(uid);

    // Reset per-account sync tracking state
    remoteGamesMapRef.current = new Map();
    remoteGamesSerializedRef.current = new Map();
    dirtyLocalGamesRef.current = new Map();
    pendingDeletedIdsRef.current = new Set();
    prefsDirtyRef.current = false;
    remotePrefsSerializedRef.current = null;
    hasCheckedMigrationRef.current = false;
    setLocalMigrationCandidate(null);
    setSyncError(null);

    const cached = readLocalStorageState(userCacheKey);
    if (cached) {
      setLibrary(cached);
      latestLibraryRef.current = cached;
    } else {
      setLibrary(DEFAULT_LIBRARY_STATE);
      latestLibraryRef.current = DEFAULT_LIBRARY_STATE;
    }
    setLoading(true);

    let userDocReady = false;
    let gamesColReady = false;

    const applyMergedRemoteState = () => {
      if (!active) return;

      const mergedMap = new Map<string, GameItem>();
      for (const [id, game] of remoteGamesMapRef.current.entries()) {
        if (!pendingDeletedIdsRef.current.has(id)) {
          mergedMap.set(id, game);
        }
      }
      for (const [id, dirtyGame] of dirtyLocalGamesRef.current.entries()) {
        mergedMap.set(id, dirtyGame);
      }

      const prefsSource = prefsDirtyRef.current
        ? localPrefsRef.current
        : {
            seeded: remoteUserMetaRef.current.seeded,
            preferences: remoteUserMetaRef.current.preferences,
          };

      const nextState: LibraryState = {
        version: 1,
        seeded: prefsSource.seeded,
        games: normalizeOrders(Array.from(mergedMap.values())),
        preferences: prefsSource.preferences,
        updatedAt: remoteUserMetaRef.current.updatedAt,
      };

      latestLibraryRef.current = nextState;
      setLibrary(nextState);
      writeLocalStorageState(nextState, userCacheKey);

      if (userDocReady && gamesColReady) {
        setLoading(false);

        if (
          remoteGamesMapRef.current.size === 0 &&
          !hasCheckedMigrationRef.current &&
          !isMigrationPromptDismissed(uid)
        ) {
          hasCheckedMigrationRef.current = true;
          void discoverLocalLibrarySource().then((candidate) => {
            if (!active || !candidate || remoteGamesMapRef.current.size > 0) return;
            setLocalMigrationCandidate({
              count: candidate.payload.games.length,
              source: candidate.source,
              payload: candidate.payload,
            });
          });
        } else if (remoteGamesMapRef.current.size > 0) {
          setLocalMigrationCandidate(null);
        }
      }
    };

    const userDocRef = doc(firestore, 'users', uid);
    const gamesColRef = collection(firestore, 'users', uid, 'games');

    const unsubUser = onSnapshot(
      userDocRef,
      (snap) => {
        if (!active) return;
        const raw = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
        const meta = deserializeUserDocFromFirestore(raw);
        remoteUserMetaRef.current = meta;
        const comparable = serializeComparableUserDoc(meta);
        remotePrefsSerializedRef.current = snap.exists() ? comparable : null;
        if (prefsDirtyRef.current && serializeComparableUserDoc(localPrefsRef.current) === comparable) {
          prefsDirtyRef.current = false;
        }
        userDocReady = true;
        applyMergedRemoteState();
        setSyncError(null);
      },
      (err) => {
        if (!active) return;
        userDocReady = true;
        setLoading(false);
        setSyncError(`Cloud sync error: ${err.message}`);
      }
    );

    const unsubGames = onSnapshot(
      gamesColRef,
      (snap) => {
        if (!active) return;
        const nextMap = new Map<string, GameItem>();
        const nextSerialized = new Map<string, string>();

        snap.docs.forEach((docSnap, idx) => {
          const raw = docSnap.data() as Record<string, unknown>;
          const game = deserializeGameFromFirestore(docSnap.id, raw, idx);
          if (!game) return;
          nextMap.set(game.id, game);
          const ser = JSON.stringify(serializeGameForFirestore(game));
          nextSerialized.set(game.id, ser);

          const dirty = dirtyLocalGamesRef.current.get(game.id);
          if (dirty && JSON.stringify(serializeGameForFirestore(dirty)) === ser) {
            dirtyLocalGamesRef.current.delete(game.id);
          }
        });

        for (const delId of Array.from(pendingDeletedIdsRef.current)) {
          if (!nextMap.has(delId)) {
            pendingDeletedIdsRef.current.delete(delId);
          }
        }

        remoteGamesMapRef.current = nextMap;
        remoteGamesSerializedRef.current = nextSerialized;
        gamesColReady = true;
        applyMergedRemoteState();
        setSyncError(null);
      },
      (err) => {
        if (!active) return;
        gamesColReady = true;
        setLoading(false);
        setSyncError(`Cloud sync error: ${err.message}`);
      }
    );

    return () => {
      active = false;
      unsubUser();
      unsubGames();
    };
  }, [enabled, cloudMode, userUid]);

  // Legacy HTTP local JSON backend mode (used only when Firebase env vars are not configured)
  useEffect(() => {
    if (!enabled || cloudMode) {
      return;
    }
    let active = true;
    const cachedLocal = readLocalStorageState(LOCAL_STORAGE_KEY);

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
            writeLocalStorageState(migrated, LOCAL_STORAGE_KEY);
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
        writeLocalStorageState(serverState, LOCAL_STORAGE_KEY);
        setSyncError(null);
      })
      .catch((err) => {
        if (!active) return;
        if (cachedLocal) {
          setLibrary(cachedLocal);
        }
        if (isNativeCapacitorApp() && !getStoredApiBaseUrl()) {
          setSyncError(
            err instanceof Error
              ? err.message
              : 'No Backend Server URL configured — open Settings to connect to your PC.'
          );
        } else {
          setSyncError('Backend unreachable — using local browser storage.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [enabled, cloudMode, backendUrlVersion]);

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

  const setStarRating = useCallback(
    (gameId: string, stars: number | null) => {
      const nowIso = new Date().toISOString();
      const sanitized = stars === null ? undefined : sanitizeStarRating(stars);
      persistState((prev) => ({
        ...prev,
        games: prev.games.map((g) => {
          if (g.id !== gameId) return g;
          const nextStars =
            sanitized === undefined || g.starRating === sanitized ? undefined : sanitized;
          return {
            ...g,
            starRating: nextStars,
            updatedAt: nowIso,
          };
        }),
      }));
    },
    [persistState]
  );

  const setScoreRating = useCallback(
    (gameId: string, score: number | null) => {
      const nowIso = new Date().toISOString();
      const sanitized = score === null ? undefined : sanitizeScoreRating(score);
      persistState((prev) => ({
        ...prev,
        games: prev.games.map((g) => {
          if (g.id !== gameId) return g;
          const nextScore =
            sanitized === undefined || g.scoreRating === sanitized ? undefined : sanitized;
          return {
            ...g,
            scoreRating: nextScore,
            updatedAt: nowIso,
          };
        }),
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

  const moveGameStep = useCallback(
    (gameId: string, direction: 'up' | 'down') => {
      persistState((prev) => {
        const res = moveGameStepInCategory(
          prev.games,
          gameId,
          direction,
          prev.preferences.categorySorts
        );
        if (!res.changed || !res.status) return prev;
        return {
          ...prev,
          games: res.games,
          preferences: res.switchedToManual
            ? {
                ...prev.preferences,
                categorySorts: {
                  ...prev.preferences.categorySorts,
                  [res.status]: 'manual' as CategorySortMode,
                },
              }
            : prev.preferences,
        };
      });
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

  const setLayoutMode = useCallback(
    (layoutMode: LayoutMode) => {
      persistState((prev) => ({
        ...prev,
        preferences: {
          ...prev.preferences,
          layoutMode,
        },
      }));
    },
    [persistState]
  );

  const setRatingSystem = useCallback(
    (ratingSystem: RatingSystem) => {
      persistState((prev) => ({
        ...prev,
        preferences: {
          ...prev.preferences,
          ratingSystem,
        },
      }));
    },
    [persistState]
  );

  const toggleCategoryVisibility = useCallback(
    (status: GameStatus) => {
      persistState((prev) => {
        const current = new Set<GameStatus>(prev.preferences.hiddenCategories ?? []);
        if (current.has(status)) {
          current.delete(status);
        } else {
          current.add(status);
        }
        return {
          ...prev,
          preferences: {
            ...prev.preferences,
            hiddenCategories: Array.from(current),
          },
        };
      });
    },
    [persistState]
  );

  const setAutoHideEmptyCategories = useCallback(
    (autoHideEmptyCategories: boolean) => {
      persistState((prev) => ({
        ...prev,
        preferences: {
          ...prev.preferences,
          autoHideEmptyCategories,
        },
      }));
    },
    [persistState]
  );

  const setShowRecommendations = useCallback(
    (showRecommendations: boolean) => {
      persistState((prev) => ({
        ...prev,
        preferences: {
          ...prev.preferences,
          showRecommendations,
        },
      }));
    },
    [persistState]
  );

  const setRightPanelOpen = useCallback(
    (rightPanelOpen: boolean) => {
      persistState((prev) => ({
        ...prev,
        preferences: {
          ...prev.preferences,
          rightPanelOpen,
        },
      }));
    },
    [persistState]
  );

  const toggleRightPanelOpen = useCallback(() => {
    persistState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        rightPanelOpen: prev.preferences.rightPanelOpen === false,
      },
    }));
  }, [persistState]);

  const setUiZoomPercent = useCallback(
    (percent: number) => {
      const sanitized = sanitizeUiZoomPercent(percent);
      persistState((prev) => ({
        ...prev,
        preferences: {
          ...prev.preferences,
          uiZoomPercent: sanitized,
        },
      }));
    },
    [persistState]
  );

  const clearSampleData = useCallback(async () => {
    cancelPendingSave();
    if (cloudMode) {
      persistState((prev) => ({
        ...prev,
        seeded: true,
        games: prev.games.filter((g) => !g.isSample),
      }));
      if (cloudFlushTimerRef.current !== null) {
        clearTimeout(cloudFlushTimerRef.current);
        cloudFlushTimerRef.current = null;
      }
      await flushCloudQueue();
      return;
    }

    try {
      const updated = await apiClient.clearSampleData();
      setLibrary(updated);
      writeLocalStorageState(updated, LOCAL_STORAGE_KEY);
      setSyncError(null);
    } catch {
      persistState((prev) => ({
        ...prev,
        games: prev.games.filter((g) => !g.isSample),
      }));
    }
  }, [cancelPendingSave, cloudMode, flushCloudQueue, persistState]);

  const restoreSampleData = useCallback(async () => {
    cancelPendingSave();
    if (cloudMode) {
      const current = latestLibraryRef.current;
      const existingIds = new Set(current.games.map((g) => g.id));
      const seedsToAdd = createSeedGames().filter((s) => !existingIds.has(s.id));
      if (seedsToAdd.length === 0) return;

      const merged = [...current.games];
      for (const seed of seedsToAdd) {
        const maxOrder = merged
          .filter((g) => g.status === seed.status)
          .reduce((max, g) => Math.max(max, g.order), -1);
        merged.push({ ...seed, order: maxOrder + 1 });
      }

      persistState((prev) => ({
        ...prev,
        seeded: true,
        games: merged,
      }));
      if (cloudFlushTimerRef.current !== null) {
        clearTimeout(cloudFlushTimerRef.current);
        cloudFlushTimerRef.current = null;
      }
      await flushCloudQueue();
      return;
    }

    const updated = await apiClient.restoreSampleData();
    setLibrary(updated);
    writeLocalStorageState(updated, LOCAL_STORAGE_KEY);
    setSyncError(null);
  }, [cancelPendingSave, cloudMode, flushCloudQueue, persistState]);

  const importLibraryJson = useCallback(
    async (payload: unknown) => {
      cancelPendingSave();
      if (cloudMode && db && userUid) {
        const sanitized = sanitizeLibraryPayload(payload);
        dirtyLocalGamesRef.current.clear();
        pendingDeletedIdsRef.current.clear();
        prefsDirtyRef.current = false;

        setLibrary(sanitized);
        latestLibraryRef.current = sanitized;
        writeLocalStorageState(sanitized, cacheKey);

        await replaceFirestoreLibrary(
          db,
          userUid,
          sanitized,
          remoteGamesSerializedRef.current.keys()
        );

        const nextRemoteMap = new Map<string, GameItem>();
        const nextRemoteSer = new Map<string, string>();
        for (const game of sanitized.games) {
          nextRemoteMap.set(game.id, game);
          nextRemoteSer.set(game.id, JSON.stringify(serializeGameForFirestore(game)));
        }
        remoteGamesMapRef.current = nextRemoteMap;
        remoteGamesSerializedRef.current = nextRemoteSer;
        remotePrefsSerializedRef.current = serializeComparableUserDoc(sanitized);
        markMigrationPromptDismissed(userUid);
        setLocalMigrationCandidate(null);
        setSyncError(null);
        return sanitized;
      }

      const updated = await apiClient.saveLibrary(payload);
      setLibrary(updated);
      writeLocalStorageState(updated, LOCAL_STORAGE_KEY);
      setSyncError(null);
      return updated;
    },
    [cacheKey, cancelPendingSave, cloudMode, userUid]
  );

  const importLocalLibraryToCloud = useCallback(async (): Promise<{
    importedCount: number;
    source: 'server' | 'localStorage';
  }> => {
    if (!cloudMode || !db || !userUid) {
      throw new Error('Sign in with Firebase to import a local library to Cloud Sync.');
    }

    const candidate =
      localMigrationCandidate ?? (await discoverLocalLibrarySource());

    if (!candidate || candidate.payload.games.length === 0) {
      throw new Error(
        'No local library found. Make sure your PC VaultPlay server is running, or use "Import JSON" to pick vaultplay-library.json.'
      );
    }

    const current = latestLibraryRef.current;
    const existingIds = new Set(current.games.map((g) => g.id));
    const existingIgdbIds = new Set(
      current.games
        .map((g) => g.igdbId)
        .filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
    );

    const gamesToAdd: GameItem[] = [];
    const mergedGames = [...current.games];
    for (const incoming of candidate.payload.games) {
      if (existingIds.has(incoming.id)) continue;
      if (typeof incoming.igdbId === 'number' && existingIgdbIds.has(incoming.igdbId)) {
        continue;
      }
      const maxOrder = mergedGames
        .filter((g) => g.status === incoming.status)
        .reduce((max, g) => Math.max(max, g.order), -1);
      const normalizedIncoming = { ...incoming, order: maxOrder + 1 };
      mergedGames.push(normalizedIncoming);
      gamesToAdd.push(normalizedIncoming);
      existingIds.add(normalizedIncoming.id);
      if (typeof normalizedIncoming.igdbId === 'number') {
        existingIgdbIds.add(normalizedIncoming.igdbId);
      }
    }

    const nextState: LibraryState = {
      ...current,
      seeded: current.seeded || candidate.payload.seeded,
      games: normalizeOrders(mergedGames),
      preferences:
        current.games.length === 0
          ? candidate.payload.preferences
          : current.preferences,
      updatedAt: new Date().toISOString(),
    };

    const includeUserDoc = current.games.length === 0;
    await mergeGamesIntoFirestoreLibrary(
      db,
      userUid,
      gamesToAdd,
      includeUserDoc ? nextState : undefined
    );

    setLibrary(nextState);
    latestLibraryRef.current = nextState;
    writeLocalStorageState(nextState, cacheKey);
    markMigrationPromptDismissed(userUid);
    setLocalMigrationCandidate(null);
    setSyncError(null);

    return {
      importedCount: gamesToAdd.length,
      source: candidate.source,
    };
  }, [cacheKey, cloudMode, localMigrationCandidate, userUid]);

  const dismissLocalMigrationPrompt = useCallback(() => {
    if (userUid) {
      markMigrationPromptDismissed(userUid);
    }
    setLocalMigrationCandidate(null);
  }, [userUid]);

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
    cloudSyncEnabled: cloudMode,
    localMigrationCandidate,
    importLocalLibraryToCloud,
    dismissLocalMigrationPrompt,
    addGame,
    updateGame,
    deleteGame,
    toggleSentiment,
    togglePlatinum,
    setStarRating,
    setScoreRating,
    moveGameToStatus,
    moveGameStep,
    moveGameBoundary,
    commitReorderedGames,
    togglePausedCollapsed,
    toggleRecommendedCollapsed,
    dismissRecommendation,
    resetDismissedRecommendations,
    setCategorySort,
    setLayoutMode,
    setRatingSystem,
    toggleCategoryVisibility,
    setAutoHideEmptyCategories,
    setShowRecommendations,
    setRightPanelOpen,
    toggleRightPanelOpen,
    setUiZoomPercent,
    clearSampleData,
    restoreSampleData,
    importLibraryJson,
    exportLibraryJson,
  };
}
