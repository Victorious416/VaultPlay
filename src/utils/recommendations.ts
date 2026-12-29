import {
  RECOMMENDATION_MAX_RELEASE_AGE_YEARS,
  getRecommendationMinReleaseMs,
  getRecommendationMinReleaseUnixSec,
  isWithinRecommendationReleaseWindow,
  type RecommendationReleaseWindowOptions,
} from '../../shared/igdbMapping';
import { PLATFORMS, type GameItem, type PlatformKey, type RecommendedGame } from '../../shared/types';
import { getPlatformLabel } from '../components/PlatformIcon';
import { isFutureRelease } from './releaseDate';

export {
  RECOMMENDATION_MAX_RELEASE_AGE_YEARS,
  getRecommendationMinReleaseMs,
  getRecommendationMinReleaseUnixSec,
  isWithinRecommendationReleaseWindow,
  type RecommendationReleaseWindowOptions,
};

export const RECENTLY_SHOWN_STORAGE_KEY = 'vaultplay:recommended:recentlyShown';
export const FRESHNESS_PRUNE_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
export const FRESHNESS_RECENT_WINDOW_MS = 5 * 24 * 60 * 60 * 1000; // 5 days

export interface TasteProfile {
  platformWeights: Record<PlatformKey, number>;
  topPlatforms: PlatformKey[];
  genreWeights: Record<string, number>;
  topGenres: string[];
  hasPersonalSignals: boolean;
}

export interface SpotlightCardEntry {
  igdbId: number;
  game: RecommendedGame;
  reason: string;
  bucket: 'taste' | 'pulse' | 'gem';
  score: number;
}

export function normalizeGameTitleForMatch(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Extracts all numeric IGDB IDs already present in the user's saved library.
 */
export function extractLibraryIgdbIds(games: readonly GameItem[]): Set<number> {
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
 * Filters out games already in the user's library (by IGDB ID or normalized title)
 * or in the persisted dismissedIds list.
 */
export function filterEligibleRecommendations(
  pool: readonly RecommendedGame[],
  libraryGames: readonly GameItem[],
  dismissedIds: readonly number[],
  releaseWindowOptions?: RecommendationReleaseWindowOptions
): RecommendedGame[] {
  const inLibrary = extractLibraryIgdbIds(libraryGames);
  const inLibraryTitles = new Set<string>();
  for (const game of libraryGames) {
    const norm = normalizeGameTitleForMatch(game.title);
    if (norm) inLibraryTitles.add(norm);
  }
  const dismissed = new Set<number>(dismissedIds);
  const seen = new Set<number>();

  return pool.filter((game) => {
    if (seen.has(game.igdbId)) return false;
    seen.add(game.igdbId);
    if (inLibrary.has(game.igdbId) || dismissed.has(game.igdbId)) return false;
    const normTitle = normalizeGameTitleForMatch(game.title);
    if (normTitle && inLibraryTitles.has(normTitle)) return false;
    if (!isWithinRecommendationReleaseWindow(game, releaseWindowOptions)) return false;
    return true;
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
 * Weighted random sampling without replacement.
 * Returns items ordered stochastically according to their positive weights.
 */
function weightedSampleOrder<T>(
  items: readonly T[],
  getWeight: (item: T) => number,
  rng: () => number = Math.random
): T[] {
  const pool = items.map((item) => ({
    item,
    weight: Math.max(0.05, getWeight(item)),
  }));
  const ordered: T[] = [];

  while (pool.length > 0) {
    let totalWeight = 0;
    for (const entry of pool) {
      totalWeight += entry.weight;
    }
    let roll = rng() * totalWeight;
    let pickIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i += 1) {
      roll -= pool[i].weight;
      if (roll <= 0) {
        pickIdx = i;
        break;
      }
    }
    ordered.push(pool[pickIdx].item);
    pool.splice(pickIdx, 1);
  }

  return ordered;
}

function getGameIgdbId(game: GameItem): number | null {
  if (typeof game.igdbId === 'number' && Number.isFinite(game.igdbId)) {
    return game.igdbId;
  }
  if (game.externalId) {
    const match = game.externalId.match(/^igdb:(\d+)$/);
    if (match) return Number(match[1]);
  }
  return null;
}

const KEYWORD_GENRE_RULES: Array<{ genre: string; pattern: RegExp }> = [
  { genre: 'RPG', pattern: /\b(rpg|role[- ]playing|jrpg|arpg|tarnished|baldur|witcher|persona|metaphor|final fantasy)\b/i },
  { genre: 'Shooter', pattern: /\b(shooter|fps|gunplay|sniper|firefight|tactical combat)\b/i },
  { genre: 'Adventure', pattern: /\b(adventure|open[- ]world|explore|odyssey|journey|hyrule|quest)\b/i },
  { genre: 'Platform', pattern: /\b(platformer|metroidvania|jump|hollow knight|silksong|celeste)\b/i },
  { genre: 'Strategy', pattern: /\b(strategy|tactics|turn[- ]based|commander|empire|civilization|deckbuilder)\b/i },
  { genre: 'Hack & Slash', pattern: /\b(roguelike|roguelite|dungeon crawler|hack and slash|combo|boons|underworld)\b/i },
  { genre: 'Indie', pattern: /\b(indie|hand[- ]crafted|cozy|pixel art)\b/i },
  { genre: 'Racing', pattern: /\b(racing|drift|motorsport|grand prix)\b/i },
  { genre: 'Fighting', pattern: /\b(fighting|versus|brawler)\b/i },
];

function inferGenresFromText(game: GameItem): string[] {
  const text = `${game.title} ${game.summary ?? ''} ${game.notes ?? ''}`;
  const inferred: string[] = [];
  for (const rule of KEYWORD_GENRE_RULES) {
    if (rule.pattern.test(text)) {
      inferred.push(rule.genre);
    }
  }
  return inferred;
}

/**
 * Normalizes a genre name for consistent taste matching across IGDB and keyword inference.
 */
export function normalizeGenreKey(raw: string): string {
  return formatGenreLabel(raw).toLowerCase();
}

/**
 * Builds a pure client-side taste profile (0 Firestore calls) from the user's library,
 * weighing platform frequency and genre affinity across Reactions, Stars, and 10-Point ratings.
 */
export function buildTasteProfile(
  libraryGames: readonly GameItem[],
  genreLookup?: Readonly<Record<number, readonly string[]>>
): TasteProfile {
  const platformWeights = {} as Record<PlatformKey, number>;
  for (const p of PLATFORMS) {
    platformWeights[p.key] = 0;
  }

  const genreWeights: Record<string, number> = {};
  let hasPersonalSignals = false;

  for (const game of libraryGames) {
    // Lane status base weight for platforms & genres
    let laneWeight = 0.8;
    if (game.status === 'now_playing') laneWeight = 2.5;
    else if (game.status === 'completed') laneWeight = game.platinumed ? 2.6 : 2.2;
    else if (game.status === 'in_queue') laneWeight = 1.4;
    else if (game.status === 'upcoming') laneWeight = 1.1;
    else if (game.status === 'paused_dropped') laneWeight = 0.3;

    // Combine all 3 rating systems safely without assuming which one is active
    let ratingDelta = 0;
    let positiveSignal = false;
    let negativeSignal = false;

    if (game.sentiment === 'love') {
      ratingDelta += 2.6;
      positiveSignal = true;
    } else if (game.sentiment === 'like') {
      ratingDelta += 1.0;
      positiveSignal = true;
    } else if (game.sentiment === 'dislike') {
      ratingDelta -= 2.2;
      negativeSignal = true;
    }

    if (typeof game.starRating === 'number' && Number.isFinite(game.starRating)) {
      if (game.starRating >= 5) {
        ratingDelta += 2.6;
        positiveSignal = true;
      } else if (game.starRating === 4) {
        ratingDelta += 1.5;
        positiveSignal = true;
      } else if (game.starRating <= 2) {
        ratingDelta -= 2.0;
        negativeSignal = true;
      }
    }

    if (typeof game.scoreRating === 'number' && Number.isFinite(game.scoreRating)) {
      if (game.scoreRating >= 9) {
        ratingDelta += 2.8;
        positiveSignal = true;
      } else if (game.scoreRating >= 8) {
        ratingDelta += 1.6;
        positiveSignal = true;
      } else if (game.scoreRating <= 4) {
        ratingDelta -= 2.2;
        negativeSignal = true;
      }
    }

    if (positiveSignal || negativeSignal || game.status === 'now_playing' || game.status === 'completed') {
      hasPersonalSignals = true;
    }

    // Platform affinity favors active/completed/queued games and lightly discounts disliked/dropped
    const platformDelta = Math.max(0.15, laneWeight + (negativeSignal ? -0.6 : Math.min(1.5, ratingDelta * 0.35)));
    for (const platform of game.platforms) {
      if (platform in platformWeights) {
        platformWeights[platform] += platformDelta;
      }
    }

    // Genre affinity: explicit IGDB genres (from game or lookup) with lightweight text fallback
    const igdbId = getGameIgdbId(game);
    const attachedGenres = (game as { genres?: readonly string[] }).genres;
    const rawGenres =
      Array.isArray(attachedGenres) && attachedGenres.length > 0
        ? attachedGenres
        : igdbId && genreLookup?.[igdbId]?.length
          ? genreLookup[igdbId]
          : inferGenresFromText(game);

    if (rawGenres.length > 0) {
      let genreDelta = 0;
      if (positiveSignal) {
        genreDelta += ratingDelta;
      }
      if (negativeSignal) {
        genreDelta += ratingDelta; // negative
      }
      if (game.status === 'now_playing') {
        genreDelta += 1.4;
      } else if (game.status === 'completed') {
        genreDelta += game.platinumed ? 1.8 : 1.2;
      } else if (game.status === 'paused_dropped') {
        genreDelta -= 0.9;
      } else if (game.status === 'in_queue' || game.status === 'upcoming') {
        genreDelta += 0.45;
      }

      const uniqueGenreKeys = new Set(rawGenres.map(normalizeGenreKey).filter(Boolean));
      for (const genreKey of uniqueGenreKeys) {
        genreWeights[genreKey] = (genreWeights[genreKey] ?? 0) + genreDelta;
      }
    }
  }

  const topPlatforms = PLATFORMS.map((p) => p.key)
    .filter((key) => platformWeights[key] > 0)
    .sort((a, b) => platformWeights[b] - platformWeights[a]);

  const topGenres = Object.entries(genreWeights)
    .filter(([, weight]) => weight > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([key]) => key);

  return {
    platformWeights,
    topPlatforms,
    genreWeights,
    topGenres,
    hasPersonalSignals,
  };
}

/**
 * Strips invalid or stale entries older than 14 days from the recently-shown freshness map.
 */
export function pruneRecentlyShownMap(
  raw: unknown,
  nowMs = Date.now(),
  maxAgeMs = FRESHNESS_PRUNE_AGE_MS
): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const pruned: Record<string, number> = {};
  const cutoff = nowMs - maxAgeMs;

  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof val === 'number' && Number.isFinite(val) && val > cutoff && val <= nowMs + 60_000) {
      pruned[key] = val;
    }
  }
  return pruned;
}

export function readRecentlyShownMap(nowMs = Date.now()): Record<string, number> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(RECENTLY_SHOWN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    const pruned = pruneRecentlyShownMap(parsed, nowMs);
    if (parsed && typeof parsed === 'object' && Object.keys(pruned).length !== Object.keys(parsed).length) {
      window.localStorage.setItem(RECENTLY_SHOWN_STORAGE_KEY, JSON.stringify(pruned));
    }
    return pruned;
  } catch {
    return {};
  }
}

export function recordRecentlyShownGame(
  igdbId: number,
  nowMs = Date.now()
): Record<string, number> {
  const current = readRecentlyShownMap(nowMs);
  current[String(igdbId)] = nowMs;
  const pruned = pruneRecentlyShownMap(current, nowMs);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(RECENTLY_SHOWN_STORAGE_KEY, JSON.stringify(pruned));
    } catch {
      // ignore storage quota errors
    }
  }
  return pruned;
}

/**
 * Returns a freshness weight multiplier: 1.0 for unseen / >5-day-old games,
 * strongly decaying games shown within the last 5 days so unseen candidates lead.
 */
export function computeFreshnessMultiplier(
  lastShownMs: number | undefined,
  nowMs = Date.now(),
  recentWindowMs = FRESHNESS_RECENT_WINDOW_MS
): number {
  if (typeof lastShownMs !== 'number' || !Number.isFinite(lastShownMs)) return 1.0;
  const ageMs = nowMs - lastShownMs;
  if (ageMs >= recentWindowMs) return 1.0;
  if (ageMs <= 0) return 0.04;
  // Smooth decay from 0.04 (just shown) up to 0.35 near day 5
  return 0.04 + 0.31 * (ageMs / recentWindowMs);
}

function isShownRecently(
  lastShownMs: number | undefined,
  nowMs: number,
  recentWindowMs = FRESHNESS_RECENT_WINDOW_MS
): boolean {
  if (typeof lastShownMs !== 'number' || !Number.isFinite(lastShownMs)) return false;
  return nowMs - lastShownMs < recentWindowMs;
}

function findBestMatchingGenre(
  game: RecommendedGame,
  taste: TasteProfile
): { label: string; score: number } | null {
  let best: { label: string; score: number } | null = null;
  for (const rawGenre of game.genres ?? []) {
    const key = normalizeGenreKey(rawGenre);
    const weight = taste.genreWeights[key] ?? 0;
    if (weight > 0 && (!best || weight > best.score)) {
      best = { label: formatGenreLabel(rawGenre), score: weight };
    }
  }
  return best;
}

function findBestMatchingPlatform(
  game: RecommendedGame,
  taste: TasteProfile
): { key: PlatformKey; label: string; score: number } | null {
  let best: { key: PlatformKey; label: string; score: number } | null = null;
  for (const platform of game.platforms) {
    const weight = taste.platformWeights[platform] ?? 0;
    if (weight > 0 && (!best || weight > best.score)) {
      best = { key: platform, label: getPlatformLabel(platform), score: weight };
    }
  }
  return best;
}

function shortenLabel(label: string, maxLen = 24): string {
  const trimmed = label.trim();
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1).trim()}…` : trimmed;
}

interface ScoredCandidate {
  game: RecommendedGame;
  inUpcoming: boolean;
  inTrending: boolean;
  inAcclaimed: boolean;
  anchor?: { title: string; loved: boolean };
  score: number;
  bucket: 'taste' | 'pulse' | 'gem';
  reason: string;
}

function scoreCandidate(
  game: RecommendedGame,
  flags: {
    inUpcoming: boolean;
    inTrending: boolean;
    inAcclaimed: boolean;
    anchor?: { title: string; loved: boolean };
  },
  taste: TasteProfile,
  nowMs: number
): ScoredCandidate {
  const bestPlatform = findBestMatchingPlatform(game, taste);
  const bestGenre = findBestMatchingGenre(game, taste);

  let genreSum = 0;
  let hasNegativeGenre = false;
  for (const rawGenre of game.genres ?? []) {
    const w = taste.genreWeights[normalizeGenreKey(rawGenre)] ?? 0;
    genreSum += w;
    if (w < -0.5) hasNegativeGenre = true;
  }

  const maxPlatWeight = taste.topPlatforms[0] ? taste.platformWeights[taste.topPlatforms[0]] || 1 : 1;
  const maxGenreWeight = taste.topGenres[0] ? taste.genreWeights[taste.topGenres[0]] || 1 : 1;

  const platformBonus = bestPlatform ? (bestPlatform.score / maxPlatWeight) * 2.2 : 0;
  const genreBonus =
    genreSum > 0
      ? Math.min(3.5, (genreSum / maxGenreWeight) * 2.8)
      : Math.max(-2.4, genreSum * 0.65);

  const ratingBonus =
    game.totalRating !== null ? Math.max(0, (game.totalRating - 65) / 35) * 1.4 : 0;
  const hypeBonus =
    game.hypes !== null && game.hypes > 0 ? Math.min(1.2, Math.log10(game.hypes + 1) * 0.4) : 0;
  const similarBonus = flags.anchor ? (flags.anchor.loved ? 3.8 : 2.8) : 0;

  const rawScore = Math.max(0.25, 1.0 + platformBonus + genreBonus + ratingBonus + hypeBonus + similarBonus);

  // Classify into target Smart Mix buckets (~50% taste / 30% pulse / 20% gem)
  const isStrongTasteMatch =
    Boolean(flags.anchor) ||
    (!hasNegativeGenre && bestGenre !== null && bestGenre.score >= 1.2);
  const isGem =
    flags.inAcclaimed &&
    !flags.anchor &&
    (!flags.inUpcoming && !flags.inTrending ? true : (game.totalRatingCount ?? 999) <= 300);

  let bucket: 'taste' | 'pulse' | 'gem';
  if (isStrongTasteMatch) {
    bucket = 'taste';
  } else if (isGem) {
    bucket = 'gem';
  } else if (flags.inUpcoming || flags.inTrending) {
    bucket = 'pulse';
  } else {
    bucket = 'gem';
  }

  let reason: string;
  if (flags.anchor) {
    const shortTitle = shortenLabel(flags.anchor.title, 22);
    reason = flags.anchor.loved
      ? `Because you loved ${shortTitle}`
      : `Similar to ${shortTitle}`;
  } else if (isStrongTasteMatch && bestGenre) {
    if (bestPlatform && bestPlatform.score >= 1.5) {
      reason = `Matches your ${bestPlatform.label} & ${bestGenre.label} taste`;
    } else {
      reason = `Matches your ${bestGenre.label} taste`;
    }
  } else if (flags.inAcclaimed && bucket === 'gem') {
    reason = 'Hidden Gem';
  } else if (flags.inUpcoming || isFutureRelease(game.firstReleaseTimestamp, game.releaseDateHuman, nowMs)) {
    reason = 'Hot Upcoming';
  } else if (flags.inTrending) {
    reason = 'Trending Recent';
  } else if (flags.inAcclaimed) {
    reason = 'Hidden Gem';
  } else {
    reason = 'For You';
  }

  return {
    game,
    ...flags,
    score: rawScore,
    bucket,
    reason,
  };
}

function blendBucketsWeighted(
  tasteItems: readonly ScoredCandidate[],
  pulseItems: readonly ScoredCandidate[],
  gemItems: readonly ScoredCandidate[],
  getItemWeight: (c: ScoredCandidate) => number,
  rng: () => number
): ScoredCandidate[] {
  const queues: Record<'taste' | 'pulse' | 'gem', ScoredCandidate[]> = {
    taste: weightedSampleOrder(tasteItems, getItemWeight, rng),
    pulse: weightedSampleOrder(pulseItems, getItemWeight, rng),
    gem: weightedSampleOrder(gemItems, getItemWeight, rng),
  };

  // Target blend: ~50% Taste/Similar, ~30% Hot Upcoming & Trending Recent, ~20% Hidden Gems
  const targetWeights: Record<'taste' | 'pulse' | 'gem', number> = {
    taste: 0.5,
    pulse: 0.3,
    gem: 0.2,
  };

  const result: ScoredCandidate[] = [];
  while (queues.taste.length > 0 || queues.pulse.length > 0 || queues.gem.length > 0) {
    const activeKeys = (['taste', 'pulse', 'gem'] as const).filter(
      (k) => queues[k].length > 0
    );
    const totalW = activeKeys.reduce((acc, k) => acc + targetWeights[k], 0);
    let roll = rng() * totalW;
    let chosen: 'taste' | 'pulse' | 'gem' = activeKeys[activeKeys.length - 1];
    for (const k of activeKeys) {
      roll -= targetWeights[k];
      if (roll <= 0) {
        chosen = k;
        break;
      }
    }
    const next = queues[chosen].shift();
    if (next) result.push(next);
  }
  return result;
}

export interface BuildForYouDeckParams {
  upcoming: readonly RecommendedGame[];
  trending: readonly RecommendedGame[];
  acclaimed: readonly RecommendedGame[];
  similar?: readonly RecommendedGame[];
  anchorBySimilarId?: Readonly<Record<number, { title: string; loved: boolean }>>;
  libraryGames: readonly GameItem[];
  dismissedIds: readonly number[];
  libraryGenresByIgdbId?: Readonly<Record<number, readonly string[]>>;
  recentlyShownMap?: Readonly<Record<string, number>>;
  avoidFirstId?: number | null;
  rng?: () => number;
  nowMs?: number;
}

/**
 * Builds the weighted-random "For You" Smart Mix spotlight deck (~50% taste/similar,
 * ~30% Hot Upcoming & Trending Recent, ~20% Hidden Gems) with 5-day freshness decay
 * so unseen games always appear first while still varying on every load & Shuffle.
 */
export function buildForYouSpotlightDeck(params: BuildForYouDeckParams): SpotlightCardEntry[] {
  const {
    upcoming,
    trending,
    acclaimed,
    similar = [],
    anchorBySimilarId = {},
    libraryGames,
    dismissedIds,
    libraryGenresByIgdbId,
    recentlyShownMap = {},
    avoidFirstId = null,
    rng = Math.random,
    nowMs = Date.now(),
  } = params;

  const minReleaseMs = getRecommendationMinReleaseMs(nowMs);
  const recentUpcoming = upcoming.filter((g) =>
    isWithinRecommendationReleaseWindow(g, { nowMs, minReleaseMs, requireReleaseDate: false })
  );
  const recentTrending = trending.filter((g) =>
    isWithinRecommendationReleaseWindow(g, { nowMs, minReleaseMs, requireReleaseDate: false })
  );
  const recentAcclaimed = acclaimed.filter((g) =>
    isWithinRecommendationReleaseWindow(g, { nowMs, minReleaseMs, requireReleaseDate: true })
  );
  const recentSimilar = similar.filter((g) =>
    isWithinRecommendationReleaseWindow(g, { nowMs, minReleaseMs, requireReleaseDate: true })
  );

  const upcomingSet = new Set(recentUpcoming.map((g) => g.igdbId));
  const trendingSet = new Set(recentTrending.map((g) => g.igdbId));
  const acclaimedSet = new Set(recentAcclaimed.map((g) => g.igdbId));

  // Merge all pools, preferring entries with richer metadata (summary/genres/video)
  const mergedById = new Map<number, RecommendedGame>();
  for (const game of [...recentSimilar, ...recentAcclaimed, ...recentTrending, ...recentUpcoming]) {
    const existing = mergedById.get(game.igdbId);
    if (!existing) {
      mergedById.set(game.igdbId, game);
    } else if (!existing.summary && game.summary) {
      mergedById.set(game.igdbId, { ...existing, ...game });
    }
  }

  const eligible = filterEligibleRecommendations(
    Array.from(mergedById.values()),
    libraryGames,
    dismissedIds,
    { nowMs, minReleaseMs, requireReleaseDate: false }
  );
  if (eligible.length === 0) return [];

  const taste = buildTasteProfile(libraryGames, libraryGenresByIgdbId);

  const scored = eligible.map((game) =>
    scoreCandidate(
      game,
      {
        inUpcoming: upcomingSet.has(game.igdbId),
        inTrending: trendingSet.has(game.igdbId),
        inAcclaimed: acclaimedSet.has(game.igdbId),
        anchor: anchorBySimilarId[game.igdbId],
      },
      taste,
      nowMs
    )
  );

  // Partition into unseen (>5d or never shown) vs recently shown (<5d) so fresh games lead
  const fresh: ScoredCandidate[] = [];
  const stale: ScoredCandidate[] = [];
  for (const item of scored) {
    const lastShown = recentlyShownMap[String(item.game.igdbId)];
    if (isShownRecently(lastShown, nowMs)) {
      stale.push(item);
    } else {
      fresh.push(item);
    }
  }

  const blendTier = (tier: ScoredCandidate[]): ScoredCandidate[] =>
    blendBucketsWeighted(
      tier.filter((c) => c.bucket === 'taste'),
      tier.filter((c) => c.bucket === 'pulse'),
      tier.filter((c) => c.bucket === 'gem'),
      (c) =>
        c.score * computeFreshnessMultiplier(recentlyShownMap[String(c.game.igdbId)], nowMs),
      rng
    );

  const combined = [...blendTier(fresh), ...blendTier(stale)];

  if (avoidFirstId !== null && combined.length > 1 && combined[0].game.igdbId === avoidFirstId) {
    [combined[0], combined[1]] = [combined[1], combined[0]];
  }

  return combined.map((c) => ({
    igdbId: c.game.igdbId,
    game: c.game,
    reason: c.reason,
    bucket: c.bucket,
    score: c.score,
  }));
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
