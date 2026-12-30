import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Flame,
  ListPlus,
  RotateCcw,
  Shuffle,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  GameItem,
  IgdbStatusResponse,
  RecommendedGame,
} from '../../shared/types';
import { API_BASE_URL_CHANGED_EVENT, apiClient } from '../api/client';
import type { PersonalizedSignalsResult } from '../api/igdbCloudClient';
import type { AddGameInput } from '../hooks/useLibrary';
import {
  SPOTLIGHT_SWIPE_THRESHOLD_PX,
  buildForYouSpotlightDeck,
  computeSpotlightDragOffset,
  detectSwipeAxis,
  filterEligibleRecommendations,
  formatGenreLabel,
  isWithinRecommendationReleaseWindow,
  readRecentlyShownMap,
  recordRecentlyShownGame,
  resolveSpotlightSwipeAction,
  type SpotlightCardEntry,
  type SwipeAxisLock,
} from '../utils/recommendations';
import { isFutureRelease } from '../utils/releaseDate';
import { GameCoverArt } from './GameCoverArt';
import { PlatformIcon } from './PlatformIcon';

const AUTO_ADVANCE_MS = 8000;
const AUTO_ADVANCE_TICK_MS = 200;
const HOVER_ELAPSED_CAP_MS = 6000;

interface RecommendedShelfProps {
  libraryGames: GameItem[];
  libraryReady: boolean;
  dismissedIds: number[];
  igdbStatus: IgdbStatusResponse | null;
  selectedRecommendedIgdbId?: number | null;
  onSelectRecommended?: (game: RecommendedGame) => void;
  onDismiss: (igdbId: number) => void;
  onResetDismissed: () => void;
  onAddGame: (input: AddGameInput) => GameItem;
  onOpenSettings: () => void;
}

type TransitionDir = 'next' | 'prev' | 'fade';

interface LoadedPoolsState {
  upcoming: RecommendedGame[];
  trending: RecommendedGame[];
  acclaimed: RecommendedGame[];
  igdbConfigured: boolean;
  networkUnavailable: boolean;
  message?: string;
}

export function RecommendedShelf({
  libraryGames,
  libraryReady,
  dismissedIds,
  igdbStatus,
  selectedRecommendedIgdbId = null,
  onSelectRecommended,
  onDismiss,
  onResetDismissed,
  onAddGame,
  onOpenSettings,
}: RecommendedShelfProps) {
  const [pools, setPools] = useState<LoadedPoolsState | null>(null);
  const [personalized, setPersonalized] = useState<PersonalizedSignalsResult>({
    similarGames: [],
    anchorBySimilarId: {},
    libraryGenresByIgdbId: {},
    cached: false,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [deckEntries, setDeckEntries] = useState<SpotlightCardEntry[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [transitionDir, setTransitionDir] = useState<TransitionDir>('fade');
  const [animNonce, setAnimNonce] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isTouching, setIsTouching] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isInView, setIsInView] = useState(true);
  const [tagScrollEdges, setTagScrollEdges] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const sectionRef = useRef<HTMLElement>(null);
  const tagScrollerRef = useRef<HTMLDivElement>(null);
  const libraryGamesRef = useRef(libraryGames);
  const dismissedIdsRef = useRef(dismissedIds);
  const personalizedRef = useRef(personalized);
  const personalizedLoadedForRef = useRef<string | null>(null);
  const isHoveredRef = useRef(false);
  const isTouchingRef = useRef(false);
  const isInViewRef = useRef(true);
  const elapsedMsRef = useRef(0);
  const lastTouchTimeRef = useRef(0);
  const suppressNextClickRef = useRef(false);
  const suppressClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchSessionRef = useRef<{
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    axis: SwipeAxisLock;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    libraryGamesRef.current = libraryGames;
  }, [libraryGames]);

  useEffect(() => {
    dismissedIdsRef.current = dismissedIds;
  }, [dismissedIds]);

  useEffect(() => {
    personalizedRef.current = personalized;
  }, [personalized]);

  // Track whether the spotlight is scrolled into view so rotation pauses while off-screen
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const visible = entry.isIntersecting && entry.intersectionRatio >= 0.35;
        isInViewRef.current = visible;
        setIsInView(visible);
      },
      { threshold: [0, 0.35, 0.6, 1] }
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const buildSmartMixDeck = useCallback(
    (
      activePools: LoadedPoolsState,
      activePersonalized: PersonalizedSignalsResult,
      avoidFirstId: number | null = null
    ): SpotlightCardEntry[] => {
      const recentlyShownMap = readRecentlyShownMap();
      return buildForYouSpotlightDeck({
        upcoming: activePools.upcoming,
        trending: activePools.trending,
        acclaimed: activePools.acclaimed,
        similar: activePersonalized.similarGames,
        anchorBySimilarId: activePersonalized.anchorBySimilarId,
        libraryGames: libraryGamesRef.current,
        dismissedIds: dismissedIdsRef.current,
        libraryGenresByIgdbId: activePersonalized.libraryGenresByIgdbId,
        recentlyShownMap,
        avoidFirstId,
      });
    },
    []
  );

  const loadPools = useCallback(async () => {
    setIsLoading(true);
    try {
      const [upcomingRes, trendingRes, acclaimedRes] = await Promise.all([
        apiClient.getRecommendations('upcoming'),
        apiClient.getRecommendations('trending'),
        apiClient.getRecommendations('acclaimed'),
      ]);

      const anyConfigured =
        upcomingRes.igdbConfigured ||
        trendingRes.igdbConfigured ||
        acclaimedRes.igdbConfigured;
      const allFailed =
        upcomingRes.results.length === 0 &&
        trendingRes.results.length === 0 &&
        acclaimedRes.results.length === 0 &&
        Boolean(upcomingRes.networkUnavailable) &&
        Boolean(trendingRes.networkUnavailable) &&
        Boolean(acclaimedRes.networkUnavailable);

      const loaded: LoadedPoolsState = {
        upcoming: upcomingRes.results,
        trending: trendingRes.results,
        acclaimed: acclaimedRes.results,
        igdbConfigured: anyConfigured,
        networkUnavailable: allFailed,
        message: allFailed
          ? upcomingRes.message || trendingRes.message || acclaimedRes.message
          : undefined,
      };
      setPools(loaded);

      const initialDeck = buildSmartMixDeck(loaded, personalizedRef.current, null);
      setDeckEntries(initialDeck);
      setActiveIndex(0);
      setTransitionDir('fade');
      setAnimNonce((n) => n + 1);
    } catch (err) {
      setPools({
        upcoming: [],
        trending: [],
        acclaimed: [],
        igdbConfigured: Boolean(igdbStatus?.igdbConfigured),
        networkUnavailable: true,
        message: err instanceof Error ? err.message : 'Failed to load recommendations.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [buildSmartMixDeck, igdbStatus?.igdbConfigured]);

  useEffect(() => {
    const handleBackendUrlChange = () => {
      setPools(null);
      personalizedLoadedForRef.current = null;
    };
    window.addEventListener(API_BASE_URL_CHANGED_EVENT, handleBackendUrlChange);
    return () => {
      window.removeEventListener(API_BASE_URL_CHANGED_EVENT, handleBackendUrlChange);
    };
  }, []);

  // Wait until library finishes loading so initial Smart Mix excludes board & dismissed IDs immediately
  useEffect(() => {
    if (!libraryReady) return;
    if (pools) {
      if (!pools.igdbConfigured && igdbStatus?.igdbConfigured && !isLoading) {
        void loadPools();
      }
      return;
    }
    if (!isLoading) {
      void loadPools();
    }
  }, [libraryReady, pools, isLoading, igdbStatus?.igdbConfigured, loadPools]);

  // Optionally enrich "For You" with 7-day cached `similar_games` + library genres once pools load
  useEffect(() => {
    if (!libraryReady || !pools || !pools.igdbConfigured || pools.networkUnavailable) return;
    const key = libraryGames
      .map((g) => `${g.igdbId ?? g.externalId ?? g.id}:${g.status}:${g.sentiment ?? ''}:${g.starRating ?? ''}:${g.scoreRating ?? ''}`)
      .sort()
      .join('|');
    if (personalizedLoadedForRef.current === key) return;
    personalizedLoadedForRef.current = key;

    let cancelled = false;
    const knownPoolGames = [...pools.upcoming, ...pools.trending, ...pools.acclaimed];

    apiClient
      .getPersonalizedSignals({
        libraryGames,
        dismissedIds,
        knownPoolGames,
      })
      .then((signals) => {
        if (cancelled) return;
        setPersonalized(signals);
        if (
          signals.similarGames.length > 0 ||
          Object.keys(signals.libraryGenresByIgdbId).length > 0
        ) {
          setDeckEntries((prev) => {
            const currentId = prev[0]?.igdbId ?? null;
            const next = buildSmartMixDeck(pools, signals, null);
            if (currentId !== null && next.length > 1) {
              const currentEntryIdx = next.findIndex((e) => e.igdbId === currentId);
              if (currentEntryIdx > 0) {
                const [keep] = next.splice(currentEntryIdx, 1);
                next.unshift(keep);
              }
            }
            return next;
          });
        }
      })
      .catch(() => {
        // Non-fatal: shared pools continue working normally
      });

    return () => {
      cancelled = true;
    };
  }, [libraryReady, pools, libraryGames, dismissedIds, buildSmartMixDeck]);

  // Keep deck filtered immediately when games are added to library or dismissed/restored
  const eligibleIds = useMemo(() => {
    if (!pools) return new Set<number>();
    const allCandidates = [
      ...personalized.similarGames.filter((g) =>
        isWithinRecommendationReleaseWindow(g, { requireReleaseDate: true })
      ),
      ...pools.upcoming,
      ...pools.trending,
      ...pools.acclaimed.filter((g) =>
        isWithinRecommendationReleaseWindow(g, { requireReleaseDate: true })
      ),
    ];
    return new Set(
      filterEligibleRecommendations(allCandidates, libraryGames, dismissedIds).map(
        (g) => g.igdbId
      )
    );
  }, [pools, personalized.similarGames, libraryGames, dismissedIds]);

  const effectiveEntries = useMemo(
    () => deckEntries.filter((entry) => eligibleIds.has(entry.igdbId)),
    [deckEntries, eligibleIds]
  );

  // If resetting hidden items or changing library leaves an empty deck while eligible pool isn't empty, rebuild
  useEffect(() => {
    if (!pools || isLoading) return;
    if (effectiveEntries.length === 0 && eligibleIds.size > 0) {
      const rebuilt = buildSmartMixDeck(pools, personalized, null);
      setDeckEntries(rebuilt);
      setActiveIndex(0);
    }
  }, [pools, isLoading, effectiveEntries.length, eligibleIds.size, personalized, buildSmartMixDeck]);

  const deckLength = effectiveEntries.length;
  const safeIndex = deckLength > 0 ? ((activeIndex % deckLength) + deckLength) % deckLength : 0;
  const activeEntry = deckLength > 0 ? effectiveEntries[safeIndex] ?? null : null;
  const activeGame = activeEntry?.game ?? null;
  const activeReason = activeEntry?.reason ?? null;

  // Record shown game into local freshness map (14-day auto-prune, 5-day deprioritization)
  useEffect(() => {
    if (!activeGame) return;
    recordRecentlyShownGame(activeGame.igdbId);
  }, [activeGame?.igdbId]);

  const updateTagScrollMask = useCallback(() => {
    const el = tagScrollerRef.current;
    if (!el) {
      setTagScrollEdges((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const nextLeft = el.scrollLeft > 2;
    const nextRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setTagScrollEdges((prev) =>
      prev.left === nextLeft && prev.right === nextRight
        ? prev
        : { left: nextLeft, right: nextRight }
    );
  }, []);

  useEffect(() => {
    const el = tagScrollerRef.current;
    if (!el) return;
    el.scrollLeft = 0;
    updateTagScrollMask();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      updateTagScrollMask();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeGame?.igdbId, activeReason, updateTagScrollMask]);

  const handleShuffle = () => {
    if (!pools) return;
    elapsedMsRef.current = 0;
    const rebuilt = buildSmartMixDeck(
      pools,
      personalized,
      activeGame?.igdbId ?? null
    );
    setDeckEntries(rebuilt);
    setActiveIndex(0);
    setTransitionDir('next');
    setAnimNonce((n) => n + 1);
  };

  const advance = useCallback(
    (delta: 1 | -1) => {
      if (deckLength <= 1) return;
      setTransitionDir(delta > 0 ? 'next' : 'prev');
      setActiveIndex((current) => ((current + delta) % deckLength + deckLength) % deckLength);
      setAnimNonce((n) => n + 1);
    },
    [deckLength]
  );

  // Auto-advance every 8 seconds, pausing cleanly while hovered, touched, scrolled out of view, or tab is hidden
  useEffect(() => {
    elapsedMsRef.current = 0;
    if (deckLength <= 1 || !activeGame) return;

    const timer = window.setInterval(() => {
      if (isHoveredRef.current || isTouchingRef.current || !isInViewRef.current || document.hidden) {
        elapsedMsRef.current = Math.min(elapsedMsRef.current, HOVER_ELAPSED_CAP_MS);
        return;
      }
      elapsedMsRef.current += AUTO_ADVANCE_TICK_MS;
      if (elapsedMsRef.current >= AUTO_ADVANCE_MS) {
        elapsedMsRef.current = 0;
        advance(1);
      }
    }, AUTO_ADVANCE_TICK_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [deckLength, activeGame?.igdbId, animNonce, advance]);

  const resetTouchSession = useCallback(() => {
    touchSessionRef.current = null;
    isTouchingRef.current = false;
    setIsTouching(false);
    setDragOffsetX(0);
  }, []);

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    lastTouchTimeRef.current = Date.now();
    if (isHoveredRef.current) {
      isHoveredRef.current = false;
      setIsHovered(false);
    }

    if (!activeGame || deckLength <= 1 || e.touches.length !== 1) {
      resetTouchSession();
      return;
    }

    const targetEl = e.target as HTMLElement | null;
    const scroller = targetEl?.closest('[data-tag-scroller="true"]') as HTMLElement | null;
    if (scroller && scroller.scrollWidth > scroller.clientWidth + 2) {
      resetTouchSession();
      return;
    }

    const touch = e.touches[0];
    touchSessionRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      lastY: touch.clientY,
      axis: 'undecided',
    };
    isTouchingRef.current = true;
    setIsTouching(true);
    setDragOffsetX(0);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    lastTouchTimeRef.current = Date.now();
    const session = touchSessionRef.current;
    if (!session) return;

    if (e.touches.length !== 1) {
      resetTouchSession();
      return;
    }

    const touch = e.touches[0];
    session.lastX = touch.clientX;
    session.lastY = touch.clientY;
    const dx = touch.clientX - session.startX;
    const dy = touch.clientY - session.startY;

    if (session.axis === 'undecided') {
      const nextAxis = detectSwipeAxis(dx, dy);
      if (nextAxis === 'vertical') {
        resetTouchSession();
        return;
      }
      session.axis = nextAxis;
    }

    if (session.axis === 'horizontal') {
      setDragOffsetX(computeSpotlightDragOffset(dx));
    }
  };

  const handleTouchEnd = () => {
    lastTouchTimeRef.current = Date.now();
    const session = touchSessionRef.current;
    resetTouchSession();
    if (!session) return;

    const dx = session.lastX - session.startX;
    const dy = session.lastY - session.startY;

    if (session.axis === 'horizontal' && Math.abs(dx) >= 12) {
      suppressNextClickRef.current = true;
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
      }
      suppressClickTimerRef.current = setTimeout(() => {
        suppressNextClickRef.current = false;
        suppressClickTimerRef.current = null;
      }, 120);
    }

    if (session.axis === 'horizontal') {
      const action = resolveSpotlightSwipeAction(
        dx,
        dy,
        deckLength,
        SPOTLIGHT_SWIPE_THRESHOLD_PX
      );
      if (action === 'next') {
        elapsedMsRef.current = 0;
        advance(1);
      } else if (action === 'prev') {
        elapsedMsRef.current = 0;
        advance(-1);
      }
    }
  };

  const handleTouchCancel = () => {
    lastTouchTimeRef.current = Date.now();
    resetTouchSession();
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleQuickAdd = (game: RecommendedGame, status: 'in_queue' | 'upcoming') => {
    setTransitionDir('next');
    setAnimNonce((n) => n + 1);
    onAddGame({
      igdbId: game.igdbId,
      externalId: game.externalId,
      title: game.title,
      status,
      platforms: game.platforms.length > 0 ? game.platforms : ['pc'],
      supportedPlatforms: game.platforms.length > 0 ? game.platforms : ['pc'],
      coverUrl: game.coverUrl,
      firstReleaseTimestamp: game.firstReleaseTimestamp,
      releaseDateHuman: game.releaseDateHuman,
      summary: game.summary,
      videoUrl: game.videoUrl,
    });
  };

  const handleDismiss = (igdbId: number) => {
    setTransitionDir('next');
    setAnimNonce((n) => n + 1);
    onDismiss(igdbId);
  };

  const showNotConfigured = pools !== null && !pools.igdbConfigured && !isLoading;
  const showNetworkError =
    pools !== null && pools.igdbConfigured && pools.networkUnavailable && !isLoading;

  const animClass =
    transitionDir === 'next'
      ? 'spotlight-anim-next'
      : transitionDir === 'prev'
        ? 'spotlight-anim-prev'
        : 'spotlight-anim-fade';

  const releaseLabel =
    activeGame?.releaseDateHuman || (activeGame?.releaseYear ? String(activeGame.releaseYear) : null);
  const isUpcomingGame = activeGame
    ? isFutureRelease(activeGame.firstReleaseTimestamp, activeGame.releaseDateHuman)
    : false;

  const tagScrollMaskImage =
    tagScrollEdges.left && tagScrollEdges.right
      ? 'linear-gradient(to right, transparent 0px, black 22px, black calc(100% - 22px), transparent 100%)'
      : tagScrollEdges.left
        ? 'linear-gradient(to right, transparent 0px, black 22px, black 100%)'
        : tagScrollEdges.right
          ? 'linear-gradient(to right, black 0px, black calc(100% - 22px), transparent 100%)'
          : undefined;

  return (
    <section
      ref={sectionRef}
      aria-label="Recommended games spotlight"
      onMouseEnter={() => {
        if (Date.now() - lastTouchTimeRef.current < 500) return;
        isHoveredRef.current = true;
        setIsHovered(true);
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
        setIsHovered(false);
      }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onClickCapture={handleClickCapture}
      style={{ touchAction: 'pan-y' }}
      className="relative shrink-0 touch-pan-y rounded-xl border border-[#FF2E97]/25 bg-[#120C21]/90 px-2 py-1.5 sm:px-2.5 sm:py-2 shadow-[0_8px_28px_rgba(0,0,0,0.35)] overflow-hidden"
    >
      {isLoading || !libraryReady ? (
        <div className="flex gap-2 sm:gap-3 items-stretch animate-pulse">
          <div className="w-[64px] sm:w-[88px] aspect-[3/4] shrink-0 rounded-lg bg-white/[0.06]" />
          <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5 gap-1 sm:gap-1.5">
            <div className="space-y-1 sm:space-y-1.5">
              <div className="h-3.5 sm:h-4 w-2/5 rounded bg-white/[0.08]" />
              <div className="flex gap-1 sm:gap-1.5">
                <div className="h-3.5 sm:h-4 w-20 rounded bg-white/[0.06]" />
                <div className="h-3.5 sm:h-4 w-14 sm:w-16 rounded bg-white/[0.06]" />
                <div className="hidden sm:block h-4 w-20 rounded bg-white/[0.06]" />
              </div>
            </div>
            <div className="space-y-1">
              <div className="h-2.5 sm:h-3 w-full rounded bg-white/[0.05]" />
              <div className="h-2.5 sm:h-3 w-4/5 rounded bg-white/[0.05]" />
            </div>
            <div className="flex gap-1 sm:gap-1.5">
              <div className="h-5 sm:h-6 w-28 sm:w-32 rounded-lg bg-white/[0.08]" />
              <div className="h-5 sm:h-6 w-20 sm:w-24 rounded-lg bg-white/[0.08]" />
            </div>
          </div>
        </div>
      ) : showNotConfigured ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FF9F43]/30 bg-[#FF9F43]/10 px-3 py-2 text-xs text-amber-100">
          <span>
            Add <code className="text-amber-50">IGDB_CLIENT_ID</code> and{' '}
            <code className="text-amber-50">IGDB_CLIENT_SECRET</code> to your server-side{' '}
            <code className="text-amber-50">.env</code> file to unlock IGDB recommendations.
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-md border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-[#FF9F43]/25 transition-colors"
          >
            Open Settings
          </button>
        </div>
      ) : showNetworkError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          <span>{pools?.message || 'Unable to load IGDB recommendations.'}</span>
          <button
            type="button"
            onClick={() => void loadPools()}
            className="rounded-md border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/25 transition-colors"
          >
            Retry
          </button>
        </div>
      ) : !activeGame ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#171029]/70 px-3 py-2 text-xs text-slate-300">
          <span>
            {dismissedIds.length > 0
              ? 'All available recommendations are already in your library or hidden.'
              : 'No matching recommendations available right now.'}
          </span>
          {dismissedIds.length > 0 && (
            <button
              type="button"
              onClick={onResetDismissed}
              className="inline-flex items-center gap-1 rounded-md border border-[#FF2E97]/40 bg-[#FF2E97]/15 px-2.5 py-1 text-[11px] font-semibold text-pink-100 hover:bg-[#FF2E97]/25 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset hidden ({dismissedIds.length})</span>
            </button>
          )}
        </div>
      ) : (
        <div
          style={
            dragOffsetX !== 0
              ? { transform: `translate3d(${dragOffsetX}px, 0, 0)`, transition: 'none' }
              : {
                  transform: 'translate3d(0, 0, 0)',
                  transition: 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)',
                }
          }
        >
          <div
            key={`${activeGame.igdbId}-${animNonce}`}
            className={`relative flex gap-2 sm:gap-3 items-stretch ${animClass}`}
          >
            {/* Soft ambient artwork glow behind the spotlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-3 -z-0 opacity-20 blur-2xl"
              style={{
                backgroundImage: `url("${activeGame.coverUrl}")`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
            />

            {/* Left: Clickable Sharp 3:4 Portrait Cover Art + Mobile-Only Controls */}
            <div className="relative z-10 flex w-[64px] sm:w-[88px] shrink-0 self-center flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectRecommended?.(activeGame)}
                title="Preview on right panel"
                aria-label={`Preview ${activeGame.title} in detail panel`}
                className={`w-full rounded-lg overflow-hidden border transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                  selectedRecommendedIgdbId === activeGame.igdbId
                    ? 'border-[#00F0FF] ring-2 ring-[#00F0FF]/45 shadow-[0_0_20px_rgba(0,240,255,0.3)]'
                    : 'border-white/20 shadow-[0_10px_24px_rgba(0,0,0,0.65)] hover:border-[#00F0FF]/70 hover:shadow-[0_0_18px_rgba(0,240,255,0.25)]'
                }`}
              >
                <GameCoverArt
                  title={activeGame.title}
                  coverUrl={activeGame.coverUrl}
                  className="w-full"
                />
              </button>

              {(deckLength > 1 || dismissedIds.length > 0) && (
                <div className="flex sm:hidden w-full items-center justify-center gap-1">
                  {deckLength > 1 && (
                    <button
                      type="button"
                      disabled={!pools || isLoading}
                      onClick={handleShuffle}
                      title="Shuffle"
                      aria-label="Shuffle recommendations"
                      className="inline-flex h-5 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.1] bg-[#090612]/75 text-slate-300 hover:border-[#00F0FF]/50 hover:text-[#00F0FF] disabled:opacity-40 transition-colors"
                    >
                      <Shuffle className="w-3 h-3" />
                    </button>
                  )}

                  {dismissedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={onResetDismissed}
                      title={`Restore ${dismissedIds.length} hidden recommendations`}
                      aria-label={`Reset ${dismissedIds.length} hidden recommendations`}
                      className="inline-flex h-5 w-6 shrink-0 items-center justify-center rounded-md border border-[#FF2E97]/35 bg-[#FF2E97]/15 text-pink-100 hover:bg-[#FF2E97]/25 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right: Game About Information + Actions + Navigation */}
            <div className="relative z-10 flex-1 min-w-0 flex flex-col justify-between gap-1 sm:gap-1.5">
              {/* Top: Title & Metadata Badges */}
              <div className="space-y-0.5 sm:space-y-1 min-w-0">
                <div className="flex items-start justify-between gap-1.5 sm:gap-2">
                  <h3
                    title={activeGame.title}
                    className="text-[13px] sm:text-[15px] font-bold leading-tight sm:leading-snug text-white line-clamp-1"
                  >
                    {activeGame.title}
                  </h3>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {(isHovered || isTouching || !isInView) && deckLength > 1 && (
                      <span className="hidden sm:inline text-[10px] font-medium text-[#00F0FF]/80">
                        Paused
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDismiss(activeGame.igdbId)}
                      title="Hide recommendation"
                      aria-label={`Hide ${activeGame.title}`}
                      className="inline-flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-md sm:rounded-lg border border-white/[0.1] bg-[#090612]/70 text-slate-400 hover:border-[#FF2E97]/60 hover:bg-[#FF2E97]/15 hover:text-[#FF4DA6] transition-colors"
                    >
                      <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Badges Row: Single-line horizontally scrollable Reason Badge + Release Date, Platforms, Rating / Hype, Genres */}
                <div
                  ref={tagScrollerRef}
                  data-tag-scroller="true"
                  onScroll={updateTagScrollMask}
                  style={
                    tagScrollMaskImage
                      ? { maskImage: tagScrollMaskImage, WebkitMaskImage: tagScrollMaskImage }
                      : undefined
                  }
                  className="flex flex-nowrap items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap"
                >
                  {activeReason && (
                    <span
                      role="img"
                      title={activeReason}
                      aria-label={activeReason}
                      className="inline-flex h-[18px] sm:h-5 shrink-0 items-center justify-center rounded-md border border-[#B967FF]/45 bg-[#B967FF]/20 px-1.5 text-purple-200"
                    >
                      <Sparkles className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
                    </span>
                  )}

                  {releaseLabel && (
                    <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-[#FF9F43]/35 bg-[#FF9F43]/15 px-1.5 py-0 sm:py-0.5 text-[10px] sm:text-[10.5px] font-semibold text-[#FFD8A8]">
                      <Calendar className="w-2.5 h-2.5 shrink-0" />
                      <span>{releaseLabel}</span>
                    </span>
                  )}

                  <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-0.5 rounded-md border border-white/[0.1] bg-[#090612]/70 px-1 sm:px-1.5 py-0 sm:py-0.5">
                    {activeGame.platforms.map((platform) => (
                      <PlatformIcon key={platform} platform={platform} size="sm" />
                    ))}
                  </span>

                  {activeGame.totalRating !== null && (
                    <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/15 px-1.5 py-0 sm:py-0.5 text-[10px] sm:text-[10.5px] font-bold text-[#9CF7FF] tabular-nums">
                      <Star className="w-2.5 h-2.5 shrink-0 fill-[#00F0FF] text-[#00F0FF]" />
                      <span>{activeGame.totalRating}</span>
                    </span>
                  )}

                  {activeGame.totalRating === null &&
                    activeGame.hypes !== null &&
                    activeGame.hypes > 0 && (
                      <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-[#FF2E97]/40 bg-[#FF2E97]/15 px-1.5 py-0 sm:py-0.5 text-[10px] sm:text-[10.5px] font-semibold text-pink-100 tabular-nums">
                        <Flame className="w-2.5 h-2.5 shrink-0 text-[#FF4DA6]" />
                        <span>{activeGame.hypes} Hype</span>
                      </span>
                    )}

                  {(activeGame.genres ?? []).slice(0, 2).map((genre) => (
                    <span
                      key={genre}
                      title={formatGenreLabel(genre)}
                      className="inline-flex max-w-[110px] shrink-0 whitespace-nowrap truncate rounded-md border border-white/[0.1] bg-white/[0.05] px-1.5 py-0 sm:py-0.5 text-[10px] font-medium text-slate-300"
                    >
                      {formatGenreLabel(genre)}
                    </span>
                  ))}
                </div>
              </div>

              {/* Middle: Clamped About Summary */}
              <p className="line-clamp-2 text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-slate-300">
                {activeGame.summary?.trim() ||
                  'No synopsis available from IGDB yet — add it to your library to view trailers and custom notes.'}
              </p>

              {/* Bottom: Single-Row Action Buttons + Desktop Pager */}
              <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2">
                <div className="flex flex-nowrap items-center gap-1 sm:gap-1.5 min-w-0">
                  {isUpcomingGame ? (
                    <button
                      type="button"
                      onClick={() => handleQuickAdd(activeGame, 'upcoming')}
                      className="inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-lg border border-[#FF9F43]/45 bg-[#FF9F43]/20 px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10.5px] sm:text-[11px] font-semibold text-amber-100 hover:bg-[#FF9F43]/35 transition-colors"
                    >
                      <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span>Add to Upcoming</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleQuickAdd(activeGame, 'in_queue')}
                      className="inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-lg border border-[#FF2E97]/45 bg-[#FF2E97]/20 px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10.5px] sm:text-[11px] font-semibold text-pink-100 hover:bg-[#FF2E97]/35 transition-colors"
                    >
                      <ListPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span>Add to Queue</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectRecommended?.(activeGame)}
                    aria-pressed={selectedRecommendedIgdbId === activeGame.igdbId}
                    title="Preview on right panel"
                    className={`inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-lg border px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10.5px] sm:text-[11px] font-semibold transition-all ${
                      selectedRecommendedIgdbId === activeGame.igdbId
                        ? 'border-[#00F0FF]/80 bg-[#00F0FF]/25 text-white shadow-[0_0_12px_rgba(0,240,255,0.25)]'
                        : 'border-[#00F0FF]/40 bg-[#00F0FF]/15 text-[#9CF7FF] hover:bg-[#00F0FF]/30'
                    }`}
                  >
                    <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span>Preview</span>
                  </button>
                </div>

                <div className="hidden sm:inline-flex ml-auto shrink-0 items-center gap-1.5">
                  {dismissedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={onResetDismissed}
                      title="Restore all dismissed recommended games"
                      aria-label={`Reset ${dismissedIds.length} hidden recommendations`}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-[#FF2E97]/35 bg-[#FF2E97]/15 px-1.5 sm:px-2 py-0.5 text-[10px] font-medium text-pink-100 hover:bg-[#FF2E97]/25 transition-colors"
                    >
                      <RotateCcw className="w-2.5 h-2.5 shrink-0" />
                      <span className="hidden sm:inline">Reset hidden ({dismissedIds.length})</span>
                      <span className="sm:hidden tabular-nums">{dismissedIds.length}</span>
                    </button>
                  )}

                  {deckLength > 1 && (
                    <button
                      type="button"
                      disabled={!pools || isLoading}
                      onClick={handleShuffle}
                      title="Shuffle"
                      aria-label="Shuffle recommendations"
                      className="inline-flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.1] bg-[#090612]/70 text-slate-300 hover:border-[#00F0FF]/50 hover:text-[#00F0FF] disabled:opacity-40 transition-colors"
                    >
                      <Shuffle className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </button>
                  )}

                  {deckLength > 1 && (
                    <div className="hidden sm:inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => advance(-1)}
                        title="Previous recommendation"
                        aria-label="Previous recommendation"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.1] bg-[#090612]/70 text-slate-300 hover:border-[#00F0FF]/50 hover:text-[#00F0FF] transition-colors"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="min-w-[38px] text-center text-[10.5px] font-medium text-slate-400 tabular-nums">
                        {safeIndex + 1} / {deckLength}
                      </span>
                      <button
                        type="button"
                        onClick={() => advance(1)}
                        title="Next recommendation"
                        aria-label="Next recommendation"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.1] bg-[#090612]/70 text-slate-300 hover:border-[#00F0FF]/50 hover:text-[#00F0FF] transition-colors"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
