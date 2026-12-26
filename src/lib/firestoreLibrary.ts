import {
  collection,
  doc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  normalizeLayoutMode,
  sanitizeGame,
  sanitizePreferences,
} from '../../shared/librarySanitizer.js';
import type { GameItem, LibraryState, UserPreferences } from '../../shared/types.js';

const MAX_BATCH_OPS = 450;

export interface SerializedGameEntry {
  id: string;
  data: Record<string, unknown>;
  serialized: string;
}

export interface FirestoreSyncBatchPlan {
  upserts: SerializedGameEntry[];
  deletes: string[];
  userDoc: { data: Record<string, unknown>; serialized: string } | null;
}

/**
 * Serializes a GameItem into a plain Firestore-safe document with zero `undefined` values.
 * Optional fields are omitted when unset so overwriting a document cleanly removes them.
 */
export function serializeGameForFirestore(game: GameItem): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: game.id,
    title: game.title,
    status: game.status,
    order: Number.isFinite(game.order) ? game.order : 0,
    platforms: game.platforms.length > 0 ? Array.from(new Set(game.platforms)) : ['pc'],
    coverUrl: game.coverUrl ?? null,
    customCoverUrl: game.customCoverUrl ?? null,
    firstReleaseTimestamp:
      typeof game.firstReleaseTimestamp === 'number' &&
      Number.isFinite(game.firstReleaseTimestamp)
        ? game.firstReleaseTimestamp
        : null,
    releaseDateHuman: game.releaseDateHuman ?? null,
    sentiment: game.sentiment ?? null,
    summary: game.summary ?? null,
    videoUrl: game.videoUrl ?? null,
    notes: typeof game.notes === 'string' ? game.notes : '',
    createdAt: game.createdAt,
    updatedAt: game.updatedAt,
  };

  if (typeof game.igdbId === 'number' && Number.isFinite(game.igdbId)) {
    payload.igdbId = game.igdbId;
  }
  if (typeof game.externalId === 'string' && game.externalId.trim()) {
    payload.externalId = game.externalId.trim();
  }
  if (Array.isArray(game.supportedPlatforms) && game.supportedPlatforms.length > 0) {
    payload.supportedPlatforms = Array.from(new Set(game.supportedPlatforms));
  }
  if (game.platinumed === true) {
    payload.platinumed = true;
  }
  if (game.isSample === true) {
    payload.isSample = true;
  }
  if (
    typeof game.starRating === 'number' &&
    Number.isFinite(game.starRating) &&
    game.starRating >= 1 &&
    game.starRating <= 5
  ) {
    payload.starRating = Math.round(game.starRating);
  }
  if (
    typeof game.scoreRating === 'number' &&
    Number.isFinite(game.scoreRating) &&
    game.scoreRating >= 1 &&
    game.scoreRating <= 10
  ) {
    payload.scoreRating = Math.round(game.scoreRating);
  }

  return payload;
}

/**
 * Normalizes a raw Firestore game document snapshot into a strict GameItem.
 */
export function deserializeGameFromFirestore(
  docId: string,
  data: Record<string, unknown>,
  fallbackIndex = 0
): GameItem | null {
  const id = typeof data.id === 'string' && data.id.trim() ? data.id.trim() : docId;
  return sanitizeGame({ ...data, id }, fallbackIndex);
}

/**
 * Serializes user metadata and preferences for `users/{uid}` with zero `undefined` values.
 */
export function serializeUserDocForFirestore(state: LibraryState): Record<string, unknown> {
  const categorySorts: Record<string, string> = {};
  if (state.preferences.categorySorts) {
    for (const [key, value] of Object.entries(state.preferences.categorySorts)) {
      if (value) categorySorts[key] = value;
    }
  }

  const dismissed = Array.isArray(state.preferences.dismissedRecommendationIds)
    ? Array.from(
        new Set(
          state.preferences.dismissedRecommendationIds.filter(
            (id) => typeof id === 'number' && Number.isInteger(id) && id > 0
          )
        )
      )
    : [];

  const hiddenCategories = Array.isArray(state.preferences.hiddenCategories)
    ? Array.from(new Set(state.preferences.hiddenCategories))
    : [];

  return {
    version: 1,
    seeded: Boolean(state.seeded),
    preferences: {
      pausedColumnCollapsed: Boolean(state.preferences.pausedColumnCollapsed),
      categorySorts,
      recommendedCollapsed: Boolean(state.preferences.recommendedCollapsed),
      dismissedRecommendationIds: dismissed,
      layoutMode: normalizeLayoutMode(state.preferences.layoutMode),
      ratingSystem: state.preferences.ratingSystem ?? 'reactions',
      hiddenCategories,
      autoHideEmptyCategories: Boolean(state.preferences.autoHideEmptyCategories),
      showRecommendations: state.preferences.showRecommendations !== false,
      rightPanelOpen: state.preferences.rightPanelOpen !== false,
      uiZoomPercent:
        typeof state.preferences.uiZoomPercent === 'number' &&
        Number.isFinite(state.preferences.uiZoomPercent)
          ? Math.min(150, Math.max(70, Math.round(state.preferences.uiZoomPercent / 10) * 10))
          : 100,
    },
    updatedAt: state.updatedAt,
  };
}

/**
 * Deserializes `users/{uid}` metadata and preferences with safe defaults.
 */
export function deserializeUserDocFromFirestore(
  data: Record<string, unknown> | undefined
): { seeded: boolean; preferences: UserPreferences; updatedAt: string } {
  const seeded = typeof data?.seeded === 'boolean' ? data.seeded : false;
  const preferences = sanitizePreferences(data?.preferences);
  const updatedAt =
    typeof data?.updatedAt === 'string' && data.updatedAt.trim()
      ? data.updatedAt
      : new Date().toISOString();

  return { seeded, preferences, updatedAt };
}

/**
 * Computes a minimal Firestore write diff so single-game edits only write 1 document.
 * Uses `explicitDeletedIds` so remote additions arriving simultaneously are never deleted.
 */
export function computeFirestoreSyncBatch(params: {
  remoteGamesSerialized: ReadonlyMap<string, string>;
  nextGames: GameItem[];
  explicitDeletedIds: ReadonlySet<string>;
  remotePrefsSerialized: string | null;
  nextState: LibraryState;
}): FirestoreSyncBatchPlan {
  const {
    remoteGamesSerialized,
    nextGames,
    explicitDeletedIds,
    remotePrefsSerialized,
    nextState,
  } = params;

  const upserts: SerializedGameEntry[] = [];
  const nextIds = new Set<string>();

  for (const game of nextGames) {
    nextIds.add(game.id);
    const data = serializeGameForFirestore(game);
    const serialized = JSON.stringify(data);
    if (remoteGamesSerialized.get(game.id) !== serialized) {
      upserts.push({ id: game.id, data, serialized });
    }
  }

  const deletes: string[] = [];
  for (const id of explicitDeletedIds) {
    if (!nextIds.has(id) && remoteGamesSerialized.has(id)) {
      deletes.push(id);
    }
  }

  const userDocData = serializeUserDocForFirestore(nextState);
  // Compare user metadata without updatedAt so unrelated game mutations don't churn `users/{uid}`
  const comparablePrefs = JSON.stringify({
    version: userDocData.version,
    seeded: userDocData.seeded,
    preferences: userDocData.preferences,
  });
  const userDoc =
    remotePrefsSerialized !== comparablePrefs
      ? { data: userDocData, serialized: comparablePrefs }
      : null;

  return { upserts, deletes, userDoc };
}

export function serializeComparableUserDoc(state: Pick<LibraryState, 'seeded' | 'preferences'>): string {
  const userDocData = serializeUserDocForFirestore({
    version: 1,
    seeded: state.seeded,
    games: [],
    preferences: state.preferences,
    updatedAt: '',
  });
  return JSON.stringify({
    version: userDocData.version,
    seeded: userDocData.seeded,
    preferences: userDocData.preferences,
  });
}

type BatchOp =
  | { kind: 'set_user'; data: Record<string, unknown> }
  | { kind: 'set_game'; id: string; data: Record<string, unknown> }
  | { kind: 'delete_game'; id: string };

async function commitOpsChunked(db: Firestore, uid: string, ops: BatchOp[]): Promise<void> {
  if (ops.length === 0) return;

  const userDocRef = doc(db, 'users', uid);
  const gamesColRef = collection(db, 'users', uid, 'games');

  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.kind === 'set_user') {
        batch.set(userDocRef, op.data);
      } else if (op.kind === 'set_game') {
        batch.set(doc(gamesColRef, op.id), op.data);
      } else {
        batch.delete(doc(gamesColRef, op.id));
      }
    }
    await batch.commit();
  }
}

export async function commitFirestoreSyncBatch(
  db: Firestore,
  uid: string,
  plan: FirestoreSyncBatchPlan
): Promise<void> {
  const ops: BatchOp[] = [];
  if (plan.userDoc) {
    ops.push({ kind: 'set_user', data: plan.userDoc.data });
  }
  for (const item of plan.upserts) {
    ops.push({ kind: 'set_game', id: item.id, data: item.data });
  }
  for (const id of plan.deletes) {
    ops.push({ kind: 'delete_game', id });
  }
  await commitOpsChunked(db, uid, ops);
}

export async function replaceFirestoreLibrary(
  db: Firestore,
  uid: string,
  nextState: LibraryState,
  existingRemoteIds: Iterable<string>
): Promise<void> {
  const nextIds = new Set(nextState.games.map((g) => g.id));
  const ops: BatchOp[] = [
    { kind: 'set_user', data: serializeUserDocForFirestore(nextState) },
  ];

  for (const game of nextState.games) {
    ops.push({
      kind: 'set_game',
      id: game.id,
      data: serializeGameForFirestore(game),
    });
  }

  for (const remoteId of existingRemoteIds) {
    if (!nextIds.has(remoteId)) {
      ops.push({ kind: 'delete_game', id: remoteId });
    }
  }

  await commitOpsChunked(db, uid, ops);
}

export async function mergeGamesIntoFirestoreLibrary(
  db: Firestore,
  uid: string,
  gamesToUpsert: GameItem[],
  userState?: LibraryState
): Promise<void> {
  const ops: BatchOp[] = [];
  if (userState) {
    ops.push({ kind: 'set_user', data: serializeUserDocForFirestore(userState) });
  }
  for (const game of gamesToUpsert) {
    ops.push({
      kind: 'set_game',
      id: game.id,
      data: serializeGameForFirestore(game),
    });
  }
  await commitOpsChunked(db, uid, ops);
}
