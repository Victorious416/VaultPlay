import type { GameItem, RecommendedGame } from '../../shared/types';
import { isFutureRelease } from './releaseDate';

/**
 * Extracts all numeric IGDB IDs already present in the user's saved library.
 */
export function extractLibraryIgdbIds(games: GameItem[]): Set<number> {
  const ids = new Set<number>();
  for (const game of games) {
    if (typeof game.igdbId === 'number' && Number.isFinite(game.igdbId)) {
      ids.add(game.igdbId);
    } else if (game.externalId) {
      const match = game.externalId.match(/^igdb:(\d+)$/);
      if (match) {
        ids.add(Number(match[1]));
      }
    }
  }
  return ids;
}

/**
 * Filters out games already in the user's library or in the persisted dismissedIds list.
 */
export function filterEligibleRecommendations(
  pool: RecommendedGame[],
  libraryGames: GameItem[],
  dismissedIds: number[]
): RecommendedGame[] {
  const inLibrary = extractLibraryIgdbIds(libraryGames);
  const dismissed = new Set<number>(dismissedIds);
  const seen = new Set<number>();

  return pool.filter((game) => {
    if (seen.has(game.igdbId)) return false;
    seen.add(game.igdbId);
    return !inLibrary.has(game.igdbId) && !dismissed.has(game.igdbId);
  });
}

/**
 * Pure textbook Fisher-Yates shuffle returning a new randomly ordered array.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = Math.random
): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Computes how strongly to favor released ("Add to Queue") vs unreleased ("Add to Upcoming")
 * recommendations based on the balance of the user's current board.
 */
export function computeSmartCategoryCadence(libraryGames: GameItem[]): {
  queueStep: number;
  upcomingStep: number;
} {
  const playableBacklog = libraryGames.filter(
    (g) => g.status === 'now_playing' || g.status === 'in_queue'
  ).length;
  const trackedUpcoming = libraryGames.filter((g) => g.status === 'upcoming').length;

  if (
    (playableBacklog <= 2 && trackedUpcoming >= playableBacklog + 1) ||
    (playableBacklog === 0 && trackedUpcoming > 0)
  ) {
    return { queueStep: 2, upcomingStep: 1 };
  }

  if (
    (playableBacklog >= 5 && trackedUpcoming <= 2) ||
    playableBacklog >= trackedUpcoming + 3
  ) {
    return { queueStep: 1, upcomingStep: 2 };
  }

  return { queueStep: 1, upcomingStep: 1 };
}

/**
 * Builds a freshly Fisher-Yates shuffled deck that intelligently interleaves released
 * ("Add to Queue") and unreleased ("Add to Upcoming") titles according to the user's board.
 */
export function buildSmartSpotlightDeck(
  eligiblePool: RecommendedGame[],
  libraryGames: GameItem[],
  avoidFirstId: number | null = null,
  rng: () => number = Math.random,
  nowMs = Date.now()
): number[] {
  const upcomingIds: number[] = [];
  const queueIds: number[] = [];

  for (const game of eligiblePool) {
    if (isFutureRelease(game.firstReleaseTimestamp, game.releaseDateHuman, nowMs)) {
      upcomingIds.push(game.igdbId);
    } else {
      queueIds.push(game.igdbId);
    }
  }

  const shuffledUpcoming = fisherYatesShuffle(upcomingIds, rng);
  const shuffledQueue = fisherYatesShuffle(queueIds, rng);

  const { queueStep, upcomingStep } = computeSmartCategoryCadence(libraryGames);
  const leadQueue =
    shuffledQueue.length > 0 &&
    (shuffledUpcoming.length === 0 || rng() < queueStep / (queueStep + upcomingStep));

  const deck: number[] = [];
  let qIdx = 0;
  let uIdx = 0;
  let takeQueue = leadQueue;

  while (qIdx < shuffledQueue.length || uIdx < shuffledUpcoming.length) {
    if (takeQueue) {
      for (let i = 0; i < queueStep && qIdx < shuffledQueue.length; i += 1) {
        deck.push(shuffledQueue[qIdx]);
        qIdx += 1;
      }
    } else {
      for (let i = 0; i < upcomingStep && uIdx < shuffledUpcoming.length; i += 1) {
        deck.push(shuffledUpcoming[uIdx]);
        uIdx += 1;
      }
    }
    takeQueue = !takeQueue;
  }

  if (avoidFirstId !== null && deck.length > 1 && deck[0] === avoidFirstId) {
    [deck[0], deck[1]] = [deck[1], deck[0]];
  }

  return deck;
}

/**
 * Builds a freshly Fisher-Yates shuffled deck of IGDB IDs from the eligible pool.
 * When `avoidFirstId` is supplied and multiple games exist, guarantees the new first
 * card is different from the currently displayed game.
 */
export function buildShuffledSpotlightDeck(
  eligiblePool: RecommendedGame[],
  avoidFirstId: number | null = null,
  rng: () => number = Math.random
): number[] {
  const shuffled = fisherYatesShuffle(
    eligiblePool.map((game) => game.igdbId),
    rng
  );
  if (avoidFirstId !== null && shuffled.length > 1 && shuffled[0] === avoidFirstId) {
    [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
  }
  return shuffled;
}

/**
 * Keeps the existing shuffled deck order when items are dismissed or added to the board,
 * builds a fresh smart-interleaved deck on initial load, and shuffles/appends newly restored items.
 */
export function reconcileSpotlightDeck(
  currentDeckIds: number[],
  eligiblePool: RecommendedGame[],
  libraryGames: GameItem[] = [],
  rng: () => number = Math.random
): number[] {
  if (eligiblePool.length === 0) return [];

  const eligibleSet = new Set(eligiblePool.map((g) => g.igdbId));
  const kept: number[] = [];
  const keptSet = new Set<number>();

  for (const id of currentDeckIds) {
    if (eligibleSet.has(id) && !keptSet.has(id)) {
      kept.push(id);
      keptSet.add(id);
    }
  }

  if (kept.length === 0) {
    return buildSmartSpotlightDeck(eligiblePool, libraryGames, null, rng);
  }

  const newlyEligible = eligiblePool.filter((g) => !keptSet.has(g.igdbId));
  if (newlyEligible.length === 0) {
    return kept;
  }

  return [...kept, ...fisherYatesShuffle(newlyEligible.map((g) => g.igdbId), rng)];
}

/**
 * Tidies verbose IGDB genre labels into crisp badge text.
 */
export function formatGenreLabel(raw: string): string {
  const trimmed = raw.trim();
  switch (trimmed.toLowerCase()) {
    case 'role-playing (rpg)':
      return 'RPG';
    case 'real time strategy (rts)':
      return 'RTS';
    case 'turn-based strategy (tbs)':
      return 'Turn-Based Strategy';
    case "hack and slash/beat 'em up":
      return 'Hack & Slash';
    default:
      return trimmed;
  }
}

export const SPOTLIGHT_SWIPE_THRESHOLD_PX = 50;
export const SPOTLIGHT_SWIPE_LOCK_PX = 8;

export type SwipeAxisLock = 'undecided' | 'horizontal' | 'vertical';

/**
 * Determines whether a touch gesture has moved far enough to lock to a horizontal
 * or vertical axis without hijacking normal vertical scrolling.
 */
export function detectSwipeAxis(
  dx: number,
  dy: number,
  lockPx = SPOTLIGHT_SWIPE_LOCK_PX
): SwipeAxisLock {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < lockPx && absY < lockPx) {
    return 'undecided';
  }
  return absX > absY ? 'horizontal' : 'vertical';
}

/**
 * Resolves a completed touch gesture into a spotlight slide action.
 * Swipe left (`dx < 0`) advances to the next recommendation; swipe right goes previous.
 */
export function resolveSpotlightSwipeAction(
  dx: number,
  dy: number,
  deckLength: number,
  thresholdPx = SPOTLIGHT_SWIPE_THRESHOLD_PX
): 'next' | 'prev' | null {
  if (deckLength <= 1 || !Number.isFinite(dx) || !Number.isFinite(dy)) {
    return null;
  }
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX <= absY || absX < thresholdPx) {
    return null;
  }
  return dx < 0 ? 'next' : 'prev';
}

/**
 * Applies subtle damping and clamping to the horizontal drag offset for tactile feedback.
 */
export function computeSpotlightDragOffset(
  dx: number,
  maxOffsetPx = 64,
  damping = 0.42
): number {
  if (!Number.isFinite(dx)) return 0;
  const scaled = dx * damping;
  return Math.max(-maxOffsetPx, Math.min(maxOffsetPx, scaled));
}
