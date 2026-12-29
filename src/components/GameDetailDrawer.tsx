import {
  ArrowLeft,
  Calendar,
  Clock,
  Film,
  Flame,
  Gamepad2,
  Image as ImageIcon,
  ListPlus,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GAME_STATUSES,
  PLATFORMS,
  type GameItem,
  type GameStatus,
  type PlatformKey,
  type PreviewMediaResponse,
  type RatingSystem,
  type RecommendedGame,
  type Sentiment,
} from '../../shared/types';
import { apiClient } from '../api/client';
import { formatGenreLabel } from '../utils/recommendations';
import { formatReleaseDatePill, isFutureRelease } from '../utils/releaseDate';
import { parseVideoSource } from '../utils/video';
import { GameCoverArt } from './GameCoverArt';
import { PlatformIcon } from './PlatformIcon';
import { RatingSelector } from './RatingControl';

interface GameDetailDrawerProps {
  game: GameItem | null;
  recommendedGame?: RecommendedGame | null;
  forceShowcaseNonce?: number;
  variant?: 'drawer' | 'inline';
  drawerMode?: 'preview' | 'edit';
  canReturnToEdit?: boolean;
  onSwitchDrawerMode?: (mode: 'preview' | 'edit', fromEdit?: boolean) => void;
  inlineExpanded?: boolean;
  onExpandDetails?: () => void;
  onCollapseDetails?: () => void;
  onClose: () => void;
  ratingSystem?: RatingSystem;
  onUpdate: (gameId: string, patch: Partial<Omit<GameItem, 'id' | 'createdAt'>>) => void;
  onToggleSentiment: (gameId: string, sentiment: Exclude<Sentiment, null>) => void;
  onSetStarRating?: (gameId: string, stars: number | null) => void;
  onSetScoreRating?: (gameId: string, score: number | null) => void;
  onTogglePlatinum: (gameId: string) => void;
  onDelete: (gameId: string) => void;
  onAddRecommended?: (game: RecommendedGame, status: 'in_queue' | 'upcoming') => void;
  onOpenAddModal?: () => void;
}

function RightPanelSwirlBg({ intensity = 'vivid' }: { intensity?: 'vivid' | 'subtle' }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#06040B]"
    >
      <svg
        viewBox="0 0 460 900"
        preserveAspectRatio="xMidYMid slice"
        className={`h-full w-full ${intensity === 'vivid' ? 'opacity-80' : 'opacity-30'}`}
      >
        <rect width="460" height="900" fill="#06040B" />
        {/* Electric Yellow top & sweeping ribbons */}
        <path
          d="M110,-20 C170,65 255,40 295,120 C335,205 250,295 190,340 C130,385 110,435 160,475 C210,515 310,470 365,375 C405,305 425,220 480,150 L480,205 C425,280 410,365 360,435 C295,525 185,575 125,515 C65,455 85,370 155,315 C220,265 265,195 235,125 C210,65 130,85 70,-20 Z"
          fill="#FFE600"
        />
        <path
          d="M145,920 C215,825 320,850 385,785 C430,740 445,675 480,625 L480,670 C445,720 425,795 370,835 C305,882 225,865 180,920 Z"
          fill="#FFE600"
        />
        {/* Hot Bubblegum / Vice Pink ribbons */}
        <path
          d="M-20,95 C45,145 105,215 80,315 C55,415 -10,485 -20,575 L-20,510 C-5,440 45,380 58,305 C72,225 25,170 -20,130 Z"
          fill="#FF4DA6"
        />
        <path
          d="M365,45 C400,25 440,-5 475,5 L475,115 C435,135 390,155 410,195 C425,225 455,195 475,175 L475,230 C435,265 370,290 350,235 C330,180 390,145 375,105 C365,75 340,60 365,45 Z"
          fill="#FF5CB0"
        />
        {/* Crimson / Magenta swirls */}
        <path
          d="M25,-20 C95,45 170,85 215,160 C260,235 205,305 140,340 C85,370 50,430 85,490 C115,540 185,555 240,510 L265,540 C190,600 95,585 52,510 C12,440 50,350 115,315 C175,282 215,225 180,170 C140,105 70,65 -10,-20 Z"
          fill="#E6005C"
        />
        <path
          d="M-20,760 C55,690 140,615 245,655 C340,692 385,785 480,735 L480,775 C375,830 325,730 235,695 C145,660 75,725 -20,810 Z"
          fill="#FF2A3C"
        />
        <path
          d="M-20,30 C60,75 115,140 105,225 C95,305 150,315 215,310 C255,307 270,355 225,380 C165,415 95,375 75,295 C55,215 95,145 -20,62 Z"
          fill="#FF2A3C"
        />
        {/* Acid Lime Green ribbons */}
        <path
          d="M-20,175 C55,235 125,305 90,415 C60,510 -5,595 -20,685 L-20,605 C-5,540 42,475 58,405 C80,315 30,260 -20,218 Z"
          fill="#5CE648"
        />
        <path
          d="M110,415 C165,375 235,365 255,405 C270,435 205,455 155,485 C105,515 70,555 95,595 C120,635 180,625 225,585 L245,608 C185,660 100,670 65,610 C32,555 75,495 135,455 C175,428 215,418 205,402 C192,382 145,408 115,432 Z"
          fill="#63E84F"
        />
        {/* Electric Sky Blue ribbons */}
        <path
          d="M355,-20 C340,70 305,155 325,245 C345,335 300,425 220,465 C155,498 155,545 205,568 C260,592 345,545 405,445 C435,395 450,320 480,265 L480,310 C455,360 440,425 410,475 C345,582 250,630 185,598 C120,565 120,485 195,442 C265,402 308,332 292,250 C275,162 308,78 320,-20 Z"
          fill="#26A8FF"
        />
        {/* Tangerine Orange ribbons */}
        <path
          d="M-20,255 C35,295 55,355 20,425 C-5,475 -20,520 -20,565 L-20,455 C0,420 12,375 -20,335 Z"
          fill="#FF9838"
        />
        <path
          d="M-20,865 C55,795 105,675 205,625 C285,585 375,615 410,560 C435,520 445,465 480,435 L480,485 C455,510 445,555 420,592 C375,660 285,622 215,658 C125,702 75,825 15,920 L-20,920 Z"
          fill="#FF9838"
        />
        <path
          d="M35,535 C78,495 135,455 170,478 C195,495 130,545 85,595 C40,645 -5,695 -20,735 L-20,675 C0,635 35,588 70,552 C100,520 125,500 115,494 C102,486 68,518 42,546 Z"
          fill="#FF9838"
        />
        {/* Vivid Purple ribbons */}
        <path
          d="M15,920 C85,785 160,675 265,675 C365,675 405,785 480,700 L480,765 C395,855 345,735 255,735 C175,735 120,825 70,920 Z"
          fill="#8E24AA"
        />
        <path
          d="M395,920 C425,845 450,795 480,775 L480,825 C460,840 440,875 425,920 Z"
          fill="#9C27B0"
        />
      </svg>
      {/* Subtle dark radial vignette so the cover art pops cleanly */}
      <div
        className={`absolute inset-0 ${
          intensity === 'vivid'
            ? 'bg-[radial-gradient(ellipse_at_center,rgba(6,4,11,0.18)_0%,rgba(6,4,11,0.52)_100%)]'
            : 'bg-[#090612]/65'
        }`}
      />
    </div>
  );
}

export function GameDetailDrawer({
  game: savedGame,
  recommendedGame = null,
  forceShowcaseNonce = 0,
  variant = 'drawer',
  drawerMode,
  canReturnToEdit = false,
  onSwitchDrawerMode,
  inlineExpanded = false,
  onExpandDetails,
  onCollapseDetails,
  onClose,
  ratingSystem = 'reactions',
  onUpdate,
  onToggleSentiment,
  onSetStarRating,
  onSetScoreRating,
  onTogglePlatinum,
  onDelete,
  onAddRecommended,
  onOpenAddModal,
}: GameDetailDrawerProps) {
  const isRecommendedPreview = Boolean(recommendedGame);
  const resolvedDrawerMode = drawerMode ?? (isRecommendedPreview ? 'preview' : 'edit');
  const isMobilePreview = variant === 'drawer' && (isRecommendedPreview || resolvedDrawerMode === 'preview');
  const isRecommendedUpcoming = useMemo(() => {
    if (!recommendedGame) return false;
    return isFutureRelease(
      recommendedGame.firstReleaseTimestamp,
      recommendedGame.releaseDateHuman
    );
  }, [recommendedGame]);

  const game = useMemo<GameItem | null>(() => {
    if (recommendedGame) {
      return {
        id: `rec-${recommendedGame.igdbId}`,
        igdbId: recommendedGame.igdbId,
        externalId: recommendedGame.externalId,
        title: recommendedGame.title,
        status: isRecommendedUpcoming ? 'upcoming' : 'in_queue',
        order: 0,
        platforms: recommendedGame.platforms.length > 0 ? recommendedGame.platforms : ['pc'],
        supportedPlatforms:
          recommendedGame.platforms.length > 0 ? recommendedGame.platforms : ['pc'],
        coverUrl: recommendedGame.coverUrl,
        customCoverUrl: null,
        firstReleaseTimestamp: recommendedGame.firstReleaseTimestamp,
        releaseDateHuman: recommendedGame.releaseDateHuman,
        sentiment: null,
        summary: recommendedGame.summary,
        videoUrl: recommendedGame.videoUrl,
        notes: '',
        createdAt: '',
        updatedAt: '',
      };
    }
    return savedGame;
  }, [recommendedGame, savedGame, isRecommendedUpcoming]);
  const [title, setTitle] = useState('');
  const [releaseDateHuman, setReleaseDateHuman] = useState('');
  const [notes, setNotes] = useState('');
  const [customCoverUrl, setCustomCoverUrl] = useState('');
  const [summary, setSummary] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [showShowcase, setShowShowcase] = useState(false);
  const [preloadVideo, setPreloadVideo] = useState(false);
  const [descHovered, setDescHovered] = useState(false);
  const [fetchedMedia, setFetchedMedia] = useState<Record<string, PreviewMediaResponse>>({});
  const [videoRevealed, setVideoRevealed] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(true);
  const [mobileVideoEnded, setMobileVideoEnded] = useState(false);
  const descScrollRef = useRef<HTMLDivElement>(null);
  const mobileDescScrollRef = useRef<HTMLDivElement>(null);
  const mobileDescPausedRef = useRef(false);
  const showcaseTimerRef = useRef<number | null>(null);
  const preloadTimerRef = useRef<number | null>(null);
  const descHoveredRef = useRef(false);
  const ytIframeRef = useRef<HTMLIFrameElement>(null);
  const directVideoRef = useRef<HTMLVideoElement>(null);
  const revealTimerRef = useRef<number | null>(null);
  const fallbackRevealTimerRef = useRef<number | null>(null);
  const ytHandshakeIntervalRef = useRef<number | null>(null);
  const playingDetectedRef = useRef(false);

  const clearShowcaseTimer = () => {
    if (preloadTimerRef.current !== null) {
      window.clearTimeout(preloadTimerRef.current);
      preloadTimerRef.current = null;
    }
    if (showcaseTimerRef.current !== null) {
      window.clearTimeout(showcaseTimerRef.current);
      showcaseTimerRef.current = null;
    }
  };

  const clearVideoTimers = () => {
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    if (fallbackRevealTimerRef.current !== null) {
      window.clearTimeout(fallbackRevealTimerRef.current);
      fallbackRevealTimerRef.current = null;
    }
    if (ytHandshakeIntervalRef.current !== null) {
      window.clearInterval(ytHandshakeIntervalRef.current);
      ytHandshakeIntervalRef.current = null;
    }
  };

  const returnToCover = () => {
    clearShowcaseTimer();
    clearVideoTimers();
    playingDetectedRef.current = false;
    setVideoRevealed(false);
    setShowShowcase(false);
    setPreloadVideo(false);
  };

  const openShowcaseNow = () => {
    clearShowcaseTimer();
    setPreloadVideo(true);
    setShowShowcase(true);
  };

  useEffect(() => {
    if (forceShowcaseNonce > 0 && variant === 'inline' && !inlineExpanded && game) {
      openShowcaseNow();
    }
  }, [forceShowcaseNonce]);

  useEffect(() => {
    if (!game) return;
    setTitle(game.title);
    setReleaseDateHuman(game.releaseDateHuman ?? '');
    setNotes(game.notes ?? '');
    setCustomCoverUrl(game.customCoverUrl ?? '');
    setSummary(game.summary ?? '');
    setVideoUrl(game.videoUrl ?? '');
    setConfirmDelete(false);
  }, [game?.id]);

  // Lazy preview-media lookup for both desktop showcase and mobile Game Preview modal
  useEffect(() => {
    const needsLookup = (variant === 'inline' && !inlineExpanded) || isMobilePreview;
    if (!needsLookup || !game) return;

    const gameId = game.id;
    const needsSummary = !game.summary?.trim();
    const needsVideo = !game.videoUrl?.trim();
    const alreadyFetched = Object.prototype.hasOwnProperty.call(fetchedMedia, gameId);
    if ((!needsSummary && !needsVideo) || alreadyFetched) return;

    const controller = new AbortController();
    apiClient
      .getPreviewMedia(
        {
          title: game.title,
          igdbId: game.igdbId,
          externalId: game.externalId,
        },
        controller.signal
      )
      .then((res) => {
        setFetchedMedia((prev) => ({
          ...prev,
          [gameId]: res,
        }));
      })
      .catch(() => {
        // Graceful no-op when offline or aborted
      });

    return () => {
      controller.abort();
    };
  }, [game?.id, variant, inlineExpanded, isMobilePreview, fetchedMedia]);

  // 12-second showcase timer (preloading muted video at 8.5s so it plays before fade-in)
  useEffect(() => {
    clearShowcaseTimer();
    setShowShowcase(false);
    setPreloadVideo(false);
    descHoveredRef.current = false;
    setDescHovered(false);

    if (variant !== 'inline' || inlineExpanded || !game) {
      return;
    }

    preloadTimerRef.current = window.setTimeout(() => {
      preloadTimerRef.current = null;
      setPreloadVideo(true);
    }, 8500);
    showcaseTimerRef.current = window.setTimeout(() => {
      showcaseTimerRef.current = null;
      setShowShowcase(true);
    }, 12000);

    return () => {
      clearShowcaseTimer();
    };
  }, [game?.id, variant, inlineExpanded]);

  const cachedPreview = game ? fetchedMedia[game.id] : undefined;
  const effectiveSummary = game
    ? game.summary?.trim() ||
      cachedPreview?.summary?.trim() ||
      game.notes.trim() ||
      'No description available yet. Use Full Details & Edit to add one.'
    : '';
  const effectiveVideoUrl = game
    ? game.videoUrl?.trim() || cachedPreview?.videoUrl?.trim() || null
    : null;
  const parsedVideo = parseVideoSource(effectiveVideoUrl);
  const youtubeIframeSrc =
    parsedVideo?.type === 'youtube'
      ? typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? `${parsedVideo.embedUrl}&origin=${encodeURIComponent(window.location.origin)}`
        : parsedVideo.embedUrl
      : '';

  // Reset mobile preview playback state whenever opening a different game or toggling preview mode
  useEffect(() => {
    if (isMobilePreview && game) {
      setMobileVideoEnded(false);
      setVideoRevealed(false);
      setIsVideoMuted(true);
      playingDetectedRef.current = false;
      mobileDescPausedRef.current = false;
    }
  }, [game?.id, effectiveVideoUrl, isMobilePreview]);

  const isInlineYouTubeActive =
    variant === 'inline' && !inlineExpanded && preloadVideo && parsedVideo?.type === 'youtube';
  const isMobileYouTubeActive =
    isMobilePreview && !mobileVideoEnded && parsedVideo?.type === 'youtube';

  // Fade out poster overlay after YouTube reports PLAYING state and revert when ENDED
  useEffect(() => {
    clearVideoTimers();
    playingDetectedRef.current = false;
    setVideoRevealed(false);
    setIsVideoMuted(true);

    if (!isInlineYouTubeActive && !isMobileYouTubeActive) {
      return;
    }

    const revealDelayMs = isMobileYouTubeActive ? 1200 : 1500;

    const handleMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube-nocookie.com' &&
        event.origin !== 'https://www.youtube.com'
      ) {
        return;
      }
      if (ytIframeRef.current && event.source !== ytIframeRef.current.contentWindow) {
        return;
      }

      let payload: unknown = event.data;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || typeof payload !== 'object') return;

      if (ytHandshakeIntervalRef.current !== null) {
        window.clearInterval(ytHandshakeIntervalRef.current);
        ytHandshakeIntervalRef.current = null;
      }

      const data = payload as { event?: string; info?: number | { playerState?: number } };
      const playerState =
        data.event === 'onStateChange' && typeof data.info === 'number'
          ? data.info
          : data.event === 'infoDelivery' &&
              typeof data.info === 'object' &&
              data.info !== null &&
              typeof data.info.playerState === 'number'
            ? data.info.playerState
            : null;

      if (playerState === 1 && !playingDetectedRef.current) {
        playingDetectedRef.current = true;
        if (fallbackRevealTimerRef.current !== null) {
          window.clearTimeout(fallbackRevealTimerRef.current);
          fallbackRevealTimerRef.current = null;
        }
        revealTimerRef.current = window.setTimeout(() => {
          revealTimerRef.current = null;
          setVideoRevealed(true);
        }, revealDelayMs);
      } else if (playerState === 0 && playingDetectedRef.current) {
        if (isMobileYouTubeActive) {
          clearVideoTimers();
          playingDetectedRef.current = false;
          setVideoRevealed(false);
          setMobileVideoEnded(true);
        } else {
          returnToCover();
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      clearVideoTimers();
    };
  }, [game?.id, effectiveVideoUrl, isInlineYouTubeActive, isMobileYouTubeActive]);

  // Programmatic autoplay fallback for direct MP4/WebM videos inside Android WebView
  useEffect(() => {
    if (!isMobilePreview || mobileVideoEnded || parsedVideo?.type !== 'direct') return;
    const videoEl = directVideoRef.current;
    if (!videoEl) return;
    videoEl.muted = true;
    const playPromise = videoEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        videoEl.muted = true;
        setIsVideoMuted(true);
        videoEl.play().catch(() => {});
      });
    }
  }, [game?.id, effectiveVideoUrl, isMobilePreview, mobileVideoEnded, parsedVideo?.type]);

  const handleYouTubeIframeLoad = () => {
    const win = ytIframeRef.current?.contentWindow;
    if (!win) return;

    const sendHandshake = () => {
      try {
        win.postMessage(
          JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
          '*'
        );
        win.postMessage(
          JSON.stringify({
            event: 'command',
            func: 'addEventListener',
            args: ['onStateChange'],
          }),
          '*'
        );
        if (isMobileYouTubeActive) {
          win.postMessage(
            JSON.stringify({ event: 'command', func: 'mute', args: [] }),
            '*'
          );
          win.postMessage(
            JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
            '*'
          );
        }
      } catch {
        // ignore cross-origin postMessage errors during iframe teardown
      }
    };

    sendHandshake();
    let attempts = 1;
    if (ytHandshakeIntervalRef.current !== null) {
      window.clearInterval(ytHandshakeIntervalRef.current);
    }
    ytHandshakeIntervalRef.current = window.setInterval(() => {
      attempts += 1;
      if (attempts > 10 || playingDetectedRef.current) {
        if (ytHandshakeIntervalRef.current !== null) {
          window.clearInterval(ytHandshakeIntervalRef.current);
          ytHandshakeIntervalRef.current = null;
        }
        return;
      }
      sendHandshake();
    }, 300);

    // Safety fallback if embed never fires PLAYING (e.g., restricted or unavailable video)
    if (fallbackRevealTimerRef.current !== null) {
      window.clearTimeout(fallbackRevealTimerRef.current);
    }
    fallbackRevealTimerRef.current = window.setTimeout(() => {
      fallbackRevealTimerRef.current = null;
      if (!playingDetectedRef.current) {
        setVideoRevealed(true);
      }
    }, 5000);
  };

  const handleToggleMute = () => {
    const nextMuted = !isVideoMuted;
    setIsVideoMuted(nextMuted);

    if (parsedVideo?.type === 'youtube') {
      const win = ytIframeRef.current?.contentWindow;
      if (win) {
        try {
          win.postMessage(
            JSON.stringify({
              event: 'command',
              func: nextMuted ? 'mute' : 'unMute',
              args: [],
            }),
            '*'
          );
        } catch {
          // ignore if iframe is not ready
        }
      }
    } else if (directVideoRef.current) {
      directVideoRef.current.muted = nextMuted;
    }
  };

  const hasVideo = Boolean(parsedVideo);

  // Very slow float-accumulated autoscroll for the brief description; starts 3s after pop-up and stops at bottom
  // (when there is no video, waits 6s after finishing and returns to the cover art)
  useEffect(() => {
    const el = descScrollRef.current;
    if (variant !== 'inline' || inlineExpanded || !showShowcase) {
      if (el) el.scrollTop = 0;
      return;
    }
    if (!el) return;

    el.scrollTop = 0;
    let rafId = 0;
    let lastTime = 0;
    let virtualTop = 0;
    let finishedScrolling = false;
    let finishWaitSec = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const maxScroll = el.scrollHeight - el.clientHeight;
      const isHovered = descHoveredRef.current;

      if (!finishedScrolling) {
        if (maxScroll <= 2) {
          finishedScrolling = true;
        } else if (!isHovered) {
          virtualTop += 5.3 * dt;
          if (virtualTop >= maxScroll) {
            virtualTop = maxScroll;
            el.scrollTop = maxScroll;
            finishedScrolling = true;
          } else {
            el.scrollTop = virtualTop;
          }
        } else {
          // Keep virtualTop synced with manual user scrolling while hovered
          virtualTop = el.scrollTop;
        }
      }

      if (finishedScrolling) {
        if (hasVideo) {
          return;
        }
        if (!isHovered) {
          finishWaitSec += dt;
          if (finishWaitSec >= 6) {
            returnToCover();
            return;
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    // Wait for the 500ms overlay fade-in transition plus a full 3s pause before scrolling
    const startDelayTimer = window.setTimeout(() => {
      lastTime = performance.now();
      virtualTop = el.scrollTop;
      rafId = window.requestAnimationFrame(tick);
    }, 3500);

    return () => {
      window.clearTimeout(startDelayTimer);
      window.cancelAnimationFrame(rafId);
    };
  }, [game?.id, variant, inlineExpanded, showShowcase, effectiveSummary, hasVideo]);

  // Smooth autoscroll for the About section in mobile Game Preview while trailer plays
  useEffect(() => {
    const el = mobileDescScrollRef.current;
    if (!isMobilePreview || !hasVideo || mobileVideoEnded) {
      if (el) el.scrollTop = 0;
      return;
    }
    if (!el) return;

    el.scrollTop = 0;
    let rafId = 0;
    let lastTime = 0;
    let virtualTop = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll > 2 && !mobileDescPausedRef.current) {
        virtualTop += 14 * dt;
        if (virtualTop >= maxScroll) {
          el.scrollTop = maxScroll;
          return;
        }
        el.scrollTop = virtualTop;
      } else {
        virtualTop = el.scrollTop;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const startTimer = window.setTimeout(() => {
      lastTime = performance.now();
      virtualTop = el.scrollTop;
      rafId = window.requestAnimationFrame(tick);
    }, 2500);

    return () => {
      window.clearTimeout(startTimer);
      window.cancelAnimationFrame(rafId);
    };
  }, [game?.id, isMobilePreview, hasVideo, mobileVideoEnded, effectiveSummary]);

  if (!game) {
    if (variant === 'inline') {
      return (
        <aside
          aria-label="Game Inspector"
          className="relative hidden lg:flex w-[390px] xl:w-[450px] 2xl:w-[500px] shrink-0 h-full flex-col items-center justify-center rounded-xl border border-white/[0.12] bg-[#06040B] p-6 text-center shadow-[0_0_28px_rgba(0,0,0,0.45)] overflow-hidden"
        >
          <RightPanelSwirlBg intensity="vivid" />
          <div className="relative z-10 flex flex-col items-center rounded-2xl border border-white/[0.12] bg-[#0B0716]/90 backdrop-blur-md p-5 shadow-2xl">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#FF2E97]/35 bg-gradient-to-br from-[#FF2E97]/20 to-[#00F0FF]/15 text-[#00F0FF]">
              <Gamepad2 className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-100">No Game Selected</h3>
            <p className="mt-1 max-w-[220px] text-xs text-slate-400">
              Add a game to your library or click any row to view and edit its details here.
            </p>
            {onOpenAddModal && (
              <button
                type="button"
                onClick={onOpenAddModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-3.5 py-2 text-xs font-semibold text-white shadow-[0_0_18px_rgba(255,46,151,0.3)] hover:brightness-110 transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Game</span>
              </button>
            )}
          </div>
        </aside>
      );
    }
    return null;
  }

  const statusMeta = GAME_STATUSES.find((s) => s.key === game.status);
  const releasePill =
    game.status === 'upcoming'
      ? formatReleaseDatePill(game.firstReleaseTimestamp, game.releaseDateHuman)
      : null;

  // Top-aligned Large Scale-to-Fit Cover Art + 12s Overtop Video/Description Showcase
  if (variant === 'inline' && !inlineExpanded) {
    return (
      <aside
        aria-label={`Details preview for ${game.title}`}
        className="relative hidden lg:flex w-[390px] xl:w-[450px] 2xl:w-[500px] shrink-0 h-full flex-col gap-2 rounded-xl border border-[#00F0FF]/35 bg-[#06040B] p-2.5 shadow-[0_0_28px_rgba(0,0,0,0.55)] overflow-hidden"
      >
        <RightPanelSwirlBg intensity="vivid" />

        {/* Top: Clickable 3:4 Cover Art (click opens Video/About immediately; auto-opens after 12s) */}
        <div
          className="relative z-10 flex-1 min-h-[220px] w-full flex items-center justify-center"
          style={{ containerType: 'size' }}
        >
          <div
            style={{
              width: 'min(100cqw, calc(100cqh * 0.75))',
              height: 'min(100cqh, calc(100cqw * 1.333333))',
            }}
            className="relative overflow-hidden rounded-xl border border-white/20 bg-[#090612] ring-2 ring-[#090612]/90 shadow-[0_16px_42px_rgba(0,0,0,0.85)]"
          >
            <button
              type="button"
              onClick={openShowcaseNow}
              title="Click to view trailer & about"
              aria-label={`Show trailer and about for ${game.title}`}
              className="group/cover block h-full w-full cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
            >
              <GameCoverArt
                title={game.title}
                coverUrl={game.coverUrl}
                customCoverUrl={game.customCoverUrl}
                className="h-full w-full"
              />
            </button>

            {/* 12-Second Overtop Video + Autoscrolling Brief Description Showcase */}
            <div
              aria-hidden={!showShowcase}
              className={`absolute inset-0 z-20 flex flex-col overflow-hidden bg-[#090612]/70 transition-all duration-500 ease-out ${
                showShowcase
                  ? 'opacity-100 scale-100 pointer-events-auto'
                  : 'opacity-0 scale-[0.98] pointer-events-none'
              }`}
            >
            {/* Top Part: Autoplay Muted Video (hidden when no trailer video is available) */}
            {parsedVideo && (
              <div className="group/video relative aspect-video w-full shrink-0 border-b border-white/[0.1] bg-black overflow-hidden">
                {(preloadVideo || showShowcase) &&
                  (parsedVideo.type === 'youtube' ? (
                    <iframe
                      ref={ytIframeRef}
                      src={youtubeIframeSrc}
                      onLoad={handleYouTubeIframeLoad}
                      title={`${game.title} trailer`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allowFullScreen
                      className="h-full w-full border-0 pointer-events-none group-hover/video:pointer-events-auto"
                    />
                  ) : (
                    <video
                      ref={directVideoRef}
                      src={parsedVideo.url}
                      autoPlay
                      muted={isVideoMuted}
                      playsInline
                      controls
                      onPlaying={() => {
                        if (!playingDetectedRef.current) {
                          playingDetectedRef.current = true;
                          setVideoRevealed(true);
                        }
                      }}
                      onEnded={returnToCover}
                      className="h-full w-full object-cover pointer-events-none group-hover/video:pointer-events-auto"
                    />
                  ))}

                {/* Cover/Poster Overlay that fades out smoothly after PLAYING so YouTube's initial flash stays hidden */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 z-10 overflow-hidden bg-[#090612] transition-opacity duration-700 ease-out ${
                    videoRevealed ? 'opacity-0' : 'opacity-100'
                  }`}
                >
                  <GameCoverArt
                    title={game.title}
                    coverUrl={game.coverUrl}
                    customCoverUrl={game.customCoverUrl}
                    className="h-full w-full"
                  />
                  <div className="absolute inset-0 bg-[#090612]/20" />
                </div>

                {/* Subtle Top-Left Mute / Unmute Button (hover-only) */}
                <button
                  type="button"
                  onClick={handleToggleMute}
                  title={isVideoMuted ? 'Unmute trailer' : 'Mute trailer'}
                  aria-label={isVideoMuted ? 'Unmute trailer' : 'Mute trailer'}
                  className="absolute left-2 top-2 z-20 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] font-medium text-slate-200 opacity-0 group-hover/video:opacity-100 focus-visible:opacity-100 hover:border-[#00F0FF]/50 hover:text-[#00F0FF] backdrop-blur-sm transition-all duration-200"
                >
                  {isVideoMuted ? (
                    <>
                      <VolumeX className="w-2.5 h-2.5 text-[#00F0FF]" />
                      <span>Muted</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-2.5 h-2.5 text-[#00F0FF]" />
                      <span>Sound</span>
                    </>
                  )}
                </button>

                {/* Subtle Top-Right Return to Cover Button (hover-only) */}
                <button
                  type="button"
                  onClick={returnToCover}
                  title="Show cover art"
                  aria-label="Show cover art"
                  className="absolute right-2 top-2 z-20 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] font-medium text-slate-200 opacity-0 group-hover/video:opacity-100 focus-visible:opacity-100 hover:border-[#00F0FF]/50 hover:text-[#00F0FF] backdrop-blur-sm transition-all duration-200"
                >
                  <ImageIcon className="w-2.5 h-2.5" />
                  <span>Cover</span>
                </button>
              </div>
            )}

            {/* Remaining Bottom Part (or full height when no video): Slowly Autoscrolling Brief Description */}
            <div
              onMouseEnter={() => {
                descHoveredRef.current = true;
                setDescHovered(true);
              }}
              onMouseLeave={() => {
                descHoveredRef.current = false;
                setDescHovered(false);
              }}
              className={`relative flex flex-1 min-h-0 flex-col bg-[#120C21]/85 backdrop-blur-xl px-3.5 pt-2.5 pb-2 overflow-hidden ${
                parsedVideo ? 'border-t border-[#FF2E97]/20' : ''
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 shrink-0">
                <span
                  title={game.title}
                  className="min-w-0 truncate bg-gradient-to-r from-[#FF4D9E] via-[#FF9F43] to-[#00F0FF] bg-clip-text text-[10.5px] font-extrabold uppercase tracking-wider text-transparent"
                >
                  {game.title}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {descHovered && (
                    <span className="text-[10px] font-medium text-[#00F0FF]/80">Paused</span>
                  )}
                  {!parsedVideo && (
                    <button
                      type="button"
                      onClick={returnToCover}
                      title="Show cover art"
                      aria-label="Show cover art"
                      className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/50 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:border-[#00F0FF]/50 hover:text-[#00F0FF] backdrop-blur-sm transition-colors"
                    >
                      <ImageIcon className="w-2.5 h-2.5" />
                      <span>Cover</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="relative flex-1 min-h-0">
                <div
                  ref={descScrollRef}
                  className="h-full overflow-y-auto pr-1 pb-5 text-[12.5px] leading-relaxed text-slate-100/95"
                >
                  <p className="whitespace-pre-line">{effectiveSummary}</p>
                </div>
                {/* Soft bottom fade gradient matching the #120C21 Vice surface */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[#120C21] to-transparent"
                />
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* Bottom: High-Contrast Frosted Card for Always-Visible Details & Pinned Action Bar */}
        <div className="relative z-10 shrink-0 flex flex-col gap-1.5 rounded-xl border border-white/[0.12] bg-[#120C21]/90 p-2.5 shadow-[0_-6px_28px_rgba(0,0,0,0.75)] backdrop-blur-md">
          {/* Title + Status Pill */}
          <div className="flex items-center justify-between gap-2">
            <h3 className="line-clamp-1 min-w-0 flex-1 text-[15px] font-bold leading-snug text-white">
              {game.title}
            </h3>
            {isRecommendedPreview ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#00F0FF]/35 bg-[#00F0FF]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#9CF7FF]">
                <Sparkles className="w-2.5 h-2.5 text-[#00F0FF]" />
                Recommended
              </span>
            ) : (
              statusMeta && (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#090612]/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-100">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: statusMeta.accent,
                      boxShadow: `0 0 8px ${statusMeta.accent}`,
                    }}
                  />
                  {statusMeta.label}
                </span>
              )
            )}
          </div>

          {isRecommendedPreview && recommendedGame ? (
            <>
              {/* Recommended Metadata Row */}
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <div className="inline-flex shrink-0 h-7 items-center gap-1 rounded-lg border border-white/10 bg-[#090612]/80 px-1.5">
                  {recommendedGame.platforms.map((platform) => (
                    <PlatformIcon key={platform} platform={platform} size="sm" />
                  ))}
                </div>

                {isRecommendedUpcoming && releasePill && (
                  <span className="inline-flex shrink-0 h-7 items-center gap-1 rounded-lg border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-1.5 text-[10.5px] font-semibold text-[#FFC078]">
                    <Calendar className="w-3 h-3 shrink-0" />
                    <span>{releasePill}</span>
                  </span>
                )}

                {recommendedGame.totalRating !== null && (
                  <span className="inline-flex shrink-0 h-7 items-center gap-1 rounded-lg border border-[#00F0FF]/40 bg-[#00F0FF]/15 px-1.5 text-[10.5px] font-bold text-[#9CF7FF] tabular-nums">
                    <Star className="w-3 h-3 fill-[#00F0FF] text-[#00F0FF]" />
                    <span>{recommendedGame.totalRating}</span>
                  </span>
                )}

                {recommendedGame.hypes !== null && recommendedGame.hypes > 0 && (
                  <span className="inline-flex shrink-0 h-7 items-center gap-1 rounded-lg border border-[#FF2E97]/40 bg-[#FF2E97]/15 px-1.5 text-[10.5px] font-semibold text-pink-100 tabular-nums">
                    <Flame className="w-3 h-3 text-[#FF4DA6]" />
                    <span>{recommendedGame.hypes}</span>
                  </span>
                )}

                {(recommendedGame.genres ?? []).slice(0, 2).map((genre) => (
                  <span
                    key={genre}
                    className="inline-flex h-7 items-center rounded-lg border border-white/[0.1] bg-white/[0.05] px-2 text-[10.5px] font-medium text-slate-300"
                  >
                    {formatGenreLabel(genre)}
                  </span>
                ))}
              </div>

              {/* Primary CTA replaces Full Details & Edit */}
              {isRecommendedUpcoming ? (
                <button
                  type="button"
                  onClick={() => onAddRecommended?.(recommendedGame, 'upcoming')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#FF9F43] via-[#FF7B54] to-[#FF2E97] px-3 py-1.5 text-xs font-semibold text-white shadow-[0_0_16px_rgba(255,159,67,0.3)] hover:brightness-110 transition-all"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Add to Upcoming</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddRecommended?.(recommendedGame, 'in_queue')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-3 py-1.5 text-xs font-semibold text-white shadow-[0_0_16px_rgba(255,46,151,0.3)] hover:brightness-110 transition-all"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>Add to Queue</span>
                </button>
              )}
            </>
          ) : (
            <>
              {/* Personal Notes Preview */}
              {game.notes.trim() && (
                <p className="line-clamp-2 rounded-lg border border-white/[0.08] bg-[#090612]/65 px-2.5 py-1.5 text-xs leading-relaxed text-slate-300">
                  {game.notes}
                </p>
              )}

              {/* Single Unified Controls Line: Platforms + Upcoming Date + Platinum + Vibe + Status */}
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="inline-flex shrink-0 h-7 items-center gap-1 rounded-lg border border-white/10 bg-[#090612]/80 px-1.5">
                  {game.platforms.map((platform) => (
                    <PlatformIcon key={platform} platform={platform} size="sm" />
                  ))}
                </div>

                {releasePill && (
                  <span className="inline-flex shrink-0 h-7 items-center gap-1 rounded-lg border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-1.5 text-[10.5px] font-semibold text-[#FFC078]">
                    <Calendar className="w-3 h-3 shrink-0" />
                    <span>{releasePill}</span>
                  </span>
                )}

                {game.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => onTogglePlatinum(game.id)}
                    aria-pressed={Boolean(game.platinumed)}
                    aria-label={
                      game.platinumed
                        ? `Unmark ${game.title} as Platinumed / 100%`
                        : `Mark ${game.title} as Platinumed / 100%`
                    }
                    title={
                      game.platinumed
                        ? 'Platinumed / 100% Completed (click to unset)'
                        : 'Mark as Platinumed / 100%'
                    }
                    className={`inline-flex shrink-0 h-7 w-7 items-center justify-center rounded-lg border text-[13px] leading-none transition-all ${
                      game.platinumed
                        ? 'border-[#FF9F43]/60 bg-gradient-to-r from-[#FF9F43]/25 to-[#00F0FF]/15 shadow-[0_0_10px_rgba(255,159,67,0.3)]'
                        : 'border-white/[0.1] bg-[#171029] opacity-55 grayscale hover:opacity-100 hover:grayscale-0 hover:border-[#FF9F43]/45'
                    }`}
                  >
                    <span role="img" aria-hidden="true">🏆</span>
                  </button>
                )}

                {ratingSystem === 'ten_point' ? (
                  <RatingSelector
                    ratingSystem={ratingSystem}
                    sentiment={game.sentiment}
                    starRating={game.starRating}
                    scoreRating={game.scoreRating}
                    variant="inline-bar"
                    inlineBarSize="md"
                    onToggleSentiment={(val) => onToggleSentiment(game.id, val)}
                    onSetStarRating={(stars) => onSetStarRating?.(game.id, stars)}
                    onSetScoreRating={(score) => onSetScoreRating?.(game.id, score)}
                  />
                ) : (
                  <div className="flex shrink-0 h-7 items-center rounded-lg border border-white/10 bg-[#090612]/80 px-1">
                    <RatingSelector
                      ratingSystem={ratingSystem}
                      sentiment={game.sentiment}
                      starRating={game.starRating}
                      scoreRating={game.scoreRating}
                      variant="inline-bar"
                      onToggleSentiment={(val) => onToggleSentiment(game.id, val)}
                      onSetStarRating={(stars) => onSetStarRating?.(game.id, stars)}
                      onSetScoreRating={(score) => onSetScoreRating?.(game.id, score)}
                    />
                  </div>
                )}

                <select
                  aria-label={`Change status for ${game.title}`}
                  value={game.status}
                  onChange={(e) =>
                    onUpdate(game.id, { status: e.target.value as GameStatus })
                  }
                  className="min-w-0 flex-1 h-7 rounded-lg border border-[#FF2E97]/30 bg-[#171029] px-1.5 text-[11px] font-medium text-slate-100 [color-scheme:dark] focus:outline-none focus:ring-1 focus:ring-[#00F0FF]"
                >
                  {GAME_STATUSES.map((s) => (
                    <option key={s.key} value={s.key} className="bg-[#120C21] text-slate-100">
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Full Details & Edit CTA */}
              <button
                type="button"
                onClick={() => onExpandDetails?.()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-3 py-1.5 text-xs font-semibold text-white shadow-[0_0_16px_rgba(255,46,151,0.3)] hover:brightness-110 transition-all"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Full Details &amp; Edit</span>
              </button>
            </>
          )}
        </div>
      </aside>
    );
  }

  // Unified mobile Game Preview modal (for both Recommended games and saved library games)
  if (isMobilePreview && game) {
    const showMobileVideoTop = Boolean(parsedVideo && !mobileVideoEnded);
    const mobileReleasePill = formatReleaseDatePill(
      game.firstReleaseTimestamp,
      game.releaseDateHuman
    );

    return (
      <div
        className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={`Preview for ${game.title}`}
      >
        <aside
          onClick={(e) => e.stopPropagation()}
          className="flex h-full w-full max-w-md flex-col border-l border-[#FF2E97]/25 bg-[#120C21] shadow-2xl vp-drawer-safe overflow-hidden"
        >
          {/* Preview Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-2.5 bg-[#0B0716]/90 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {canReturnToEdit && !isRecommendedPreview && (
                <button
                  type="button"
                  onClick={() => onSwitchDrawerMode?.('edit', false)}
                  aria-label="Back to Edit Game"
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#00F0FF] hover:border-[#00F0FF]/45 hover:bg-[#00F0FF]/10 transition-colors"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>Edit</span>
                </button>
              )}
              {isRecommendedPreview ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#9CF7FF]">
                  <Sparkles className="w-3.5 h-3.5 text-[#00F0FF]" />
                  Recommended Preview
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-200 truncate">
                  {statusMeta && (
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: statusMeta.accent,
                        boxShadow: `0 0 8px ${statusMeta.accent}`,
                      }}
                    />
                  )}
                  <span className="truncate">Game Preview</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!isRecommendedPreview && (
                <button
                  type="button"
                  onClick={() => onSwitchDrawerMode?.('edit', false)}
                  aria-label={`Edit details for ${game.title}`}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#FF2E97]/40 bg-[#FF2E97]/15 px-2.5 text-[11px] font-semibold text-white hover:bg-[#FF2E97]/25 transition-colors"
                >
                  <Pencil className="w-3 h-3 text-[#FF9F43]" />
                  <span>Edit</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close preview"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {showMobileVideoTop && parsedVideo ? (
            <>
              {/* Autoplaying Video Player at Top */}
              <div className="relative aspect-video w-full shrink-0 border-b border-white/[0.1] bg-black overflow-hidden">
                {parsedVideo.type === 'youtube' ? (
                  <iframe
                    ref={ytIframeRef}
                    src={youtubeIframeSrc}
                    onLoad={handleYouTubeIframeLoad}
                    title={`${game.title} trailer`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                    className="h-full w-full border-0"
                  />
                ) : (
                  <video
                    ref={directVideoRef}
                    src={parsedVideo.url}
                    autoPlay
                    muted={isVideoMuted}
                    playsInline
                    controls
                    onPlaying={() => {
                      if (!playingDetectedRef.current) {
                        playingDetectedRef.current = true;
                        setVideoRevealed(true);
                      }
                    }}
                    onEnded={() => setMobileVideoEnded(true)}
                    onError={() => setMobileVideoEnded(true)}
                    className="h-full w-full object-cover"
                  />
                )}

                {/* Poster overlay fades smoothly after PLAYING starts */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 z-10 overflow-hidden bg-[#090612] transition-opacity duration-500 ease-out ${
                    videoRevealed ? 'opacity-0' : 'opacity-100'
                  }`}
                >
                  <GameCoverArt
                    title={game.title}
                    coverUrl={game.coverUrl}
                    customCoverUrl={game.customCoverUrl}
                    className="h-full w-full"
                  />
                  <div className="absolute inset-0 bg-[#090612]/25" />
                </div>

                {/* Touch-accessible Mute / Unmute button */}
                <button
                  type="button"
                  onClick={handleToggleMute}
                  title={isVideoMuted ? 'Unmute trailer' : 'Mute trailer'}
                  aria-label={isVideoMuted ? 'Unmute trailer' : 'Mute trailer'}
                  className="absolute left-2.5 top-2.5 z-20 inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/75 px-2.5 py-1 text-[11px] font-medium text-slate-100 backdrop-blur-sm"
                >
                  {isVideoMuted ? (
                    <>
                      <VolumeX className="w-3 h-3 text-[#00F0FF]" />
                      <span>Muted</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3 h-3 text-[#00F0FF]" />
                      <span>Sound</span>
                    </>
                  )}
                </button>

                {/* Touch-accessible skip to static Cover Art */}
                <button
                  type="button"
                  onClick={() => {
                    clearVideoTimers();
                    playingDetectedRef.current = false;
                    setVideoRevealed(false);
                    setMobileVideoEnded(true);
                  }}
                  title="Show cover art"
                  aria-label="Show cover art"
                  className="absolute right-2.5 top-2.5 z-20 inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/75 px-2.5 py-1 text-[11px] font-medium text-slate-100 backdrop-blur-sm"
                >
                  <ImageIcon className="w-3 h-3 text-[#00F0FF]" />
                  <span>Cover</span>
                </button>
              </div>

              {/* Compact Metadata Strip */}
              <div className="shrink-0 border-b border-white/[0.08] bg-[#150E26]/95 px-4 py-2.5 space-y-1.5">
                <h3 className="text-base font-bold text-white leading-snug line-clamp-2">
                  {game.title}
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#090612]/80 px-1.5 py-0.5">
                    {game.platforms.map((platform) => (
                      <PlatformIcon key={platform} platform={platform} size="sm" />
                    ))}
                  </div>
                  {!isRecommendedPreview && statusMeta && (
                    <span
                      className="rounded-md border border-white/[0.1] bg-white/[0.05] px-1.5 py-0.5 text-[10.5px] font-semibold"
                      style={{ color: statusMeta.accent }}
                    >
                      {statusMeta.label}
                    </span>
                  )}
                  {mobileReleasePill && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#FFC078]">
                      <Calendar className="w-3 h-3" />
                      <span>{mobileReleasePill}</span>
                    </span>
                  )}
                  {recommendedGame?.totalRating !== null && recommendedGame?.totalRating !== undefined && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/15 px-1.5 py-0.5 text-[10.5px] font-bold text-[#9CF7FF]">
                      <Star className="w-3 h-3 fill-[#00F0FF] text-[#00F0FF]" />
                      <span>{recommendedGame.totalRating}</span>
                    </span>
                  )}
                  {(recommendedGame?.genres ?? []).slice(0, 3).map((genre) => (
                    <span
                      key={genre}
                      className="rounded-md border border-white/[0.1] bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-slate-300"
                    >
                      {formatGenreLabel(genre)}
                    </span>
                  ))}
                </div>
              </div>

              {/* Smoothly Autoscrolling About Description Underneath */}
              <div
                onTouchStart={() => {
                  mobileDescPausedRef.current = true;
                }}
                onTouchEnd={() => {
                  mobileDescPausedRef.current = false;
                }}
                onTouchCancel={() => {
                  mobileDescPausedRef.current = false;
                }}
                onMouseEnter={() => {
                  mobileDescPausedRef.current = true;
                }}
                onMouseLeave={() => {
                  mobileDescPausedRef.current = false;
                }}
                className="relative flex-1 min-h-0 flex flex-col px-4 pt-3 pb-2 overflow-hidden"
              >
                <span className="block shrink-0 text-[10.5px] font-bold uppercase tracking-wider bg-gradient-to-r from-[#FF4D9E] via-[#FF9F43] to-[#00F0FF] bg-clip-text text-transparent mb-1.5">
                  About
                </span>
                <div className="relative flex-1 min-h-0">
                  <div
                    ref={mobileDescScrollRef}
                    className="h-full overflow-y-auto pr-1 pb-6 text-xs leading-relaxed text-slate-200 whitespace-pre-line"
                  >
                    {effectiveSummary}
                    {!isRecommendedPreview && game.notes.trim() && (
                      <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#090612]/70 p-2.5">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          Personal Notes
                        </span>
                        <p className="text-xs text-slate-300 whitespace-pre-line">{game.notes}</p>
                      </div>
                    )}
                  </div>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[#120C21] to-transparent"
                  />
                </div>
              </div>
            </>
          ) : (
            /* Standard Static Cover Art + Details Layout (no video OR after trailer ended) */
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="flex gap-3.5">
                <div className="w-28 shrink-0">
                  {parsedVideo ? (
                    <button
                      type="button"
                      onClick={() => {
                        setVideoRevealed(false);
                        setIsVideoMuted(true);
                        playingDetectedRef.current = false;
                        setMobileVideoEnded(false);
                      }}
                      title="Replay trailer"
                      aria-label={`Replay trailer for ${game.title}`}
                      className="group relative block w-full overflow-hidden rounded-xl border border-white/[0.12] shadow-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                    >
                      <GameCoverArt
                        title={game.title}
                        coverUrl={game.coverUrl}
                        customCoverUrl={game.customCoverUrl}
                        className="w-full"
                      />
                      <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-md border border-[#00F0FF]/50 bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-[#9CF7FF] backdrop-blur-sm">
                        <Film className="w-2.5 h-2.5" />
                        <span>Trailer</span>
                      </span>
                    </button>
                  ) : (
                    <GameCoverArt
                      title={game.title}
                      coverUrl={game.coverUrl}
                      customCoverUrl={game.customCoverUrl}
                      className="rounded-xl border border-white/[0.1] shadow-xl"
                    />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <h3 className="text-base font-bold text-white leading-snug">{game.title}</h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#090612]/80 px-1.5 py-0.5">
                      {game.platforms.map((platform) => (
                        <PlatformIcon key={platform} platform={platform} size="sm" />
                      ))}
                    </div>
                    {!isRecommendedPreview && statusMeta && (
                      <span
                        className="rounded-md border border-white/[0.1] bg-white/[0.05] px-1.5 py-0.5 text-[10.5px] font-semibold"
                        style={{ color: statusMeta.accent }}
                      >
                        {statusMeta.label}
                      </span>
                    )}
                    {mobileReleasePill && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[#FFC078]">
                        <Calendar className="w-3 h-3" />
                        <span>{mobileReleasePill}</span>
                      </span>
                    )}
                    {recommendedGame?.totalRating !== null && recommendedGame?.totalRating !== undefined && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/15 px-1.5 py-0.5 text-[11px] font-bold text-[#9CF7FF]">
                        <Star className="w-3 h-3 fill-[#00F0FF] text-[#00F0FF]" />
                        <span>{recommendedGame.totalRating}</span>
                      </span>
                    )}
                    {(recommendedGame?.genres ?? []).slice(0, 3).map((genre) => (
                      <span
                        key={genre}
                        className="rounded-md border border-white/[0.1] bg-white/[0.05] px-1.5 py-0.5 text-[10.5px] font-medium text-slate-300"
                      >
                        {formatGenreLabel(genre)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#171029] p-3">
                <span
                  title={game.title}
                  className="block truncate text-[10.5px] font-bold uppercase tracking-wider text-[#00F0FF] mb-1"
                >
                  {game.title}
                </span>
                <p className="text-xs leading-relaxed text-slate-200 whitespace-pre-line">
                  {effectiveSummary}
                </p>
              </div>

              {!isRecommendedPreview && game.notes.trim() && (
                <div className="rounded-xl border border-white/[0.08] bg-[#171029] p-3">
                  <span className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Personal Notes
                  </span>
                  <p className="text-xs leading-relaxed text-slate-300 whitespace-pre-line">
                    {game.notes}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="border-t border-white/[0.08] bg-[#0B0716]/90 p-3 shrink-0">
            {isRecommendedPreview && recommendedGame ? (
              isRecommendedUpcoming ? (
                <button
                  type="button"
                  onClick={() => onAddRecommended?.(recommendedGame, 'upcoming')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#FF9F43] via-[#FF7B54] to-[#FF2E97] px-3 py-2 text-xs font-semibold text-white hover:brightness-110 transition-all"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Add to Upcoming</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddRecommended?.(recommendedGame, 'in_queue')}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-3 py-2 text-xs font-semibold text-white hover:brightness-110 transition-all"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>Add to Queue</span>
                </button>
              )
            ) : (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSwitchDrawerMode?.('edit', false)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-3 py-2 text-xs font-semibold text-white hover:brightness-110 transition-all"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Details</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-white/[0.1] bg-white/[0.05] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.1] transition-colors"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    );
  }

  const togglePlatform = (platform: PlatformKey) => {
    const exists = game.platforms.includes(platform);
    const next = exists
      ? game.platforms.filter((p) => p !== platform)
      : [...game.platforms, platform];
    if (next.length === 0) return; // keep at least one platform
    onUpdate(game.id, { platforms: next });
  };

  const panelBody = (
    <>
      {/* Header */}
      <div className="relative z-10 flex items-center justify-between border-b border-white/[0.08] px-4 py-3 bg-[#0B0716]/90 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {variant === 'inline' && (
            <button
              type="button"
              onClick={() => onCollapseDetails?.()}
              aria-label="Back to cover art"
              className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#00F0FF] hover:border-[#00F0FF]/45 hover:bg-[#00F0FF]/10 transition-colors"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Cover</span>
            </button>
          )}
          {statusMeta && (
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{
                backgroundColor: statusMeta.accent,
                boxShadow: `0 0 8px ${statusMeta.accent}`,
              }}
            />
          )}
          <span className="truncate text-xs font-bold uppercase tracking-wider text-slate-300">
            Game Details
          </span>
        </div>
        {variant === 'inline' ? (
          statusMeta && (
            <span
              className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
              style={{ color: statusMeta.accent }}
            >
              {statusMeta.label}
            </span>
          )
        ) : (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable Content */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-[#120C21]/85 backdrop-blur-md">
        {/* Top Portrait Box Art (clickable/tappable shortcut to Game Preview) + Summary */}
        <div className="flex gap-3.5">
          <div className={variant === 'inline' ? 'w-28 shrink-0' : 'w-36 shrink-0'}>
            <button
              type="button"
              onClick={() => {
                if (variant === 'drawer') {
                  onSwitchDrawerMode?.('preview', true);
                } else {
                  onCollapseDetails?.();
                  openShowcaseNow();
                }
              }}
              aria-label={`Open Game Preview for ${title || game.title}`}
              title="Tap to open Game Preview"
              className="group/edit-cover relative block w-full overflow-hidden rounded-xl border border-white/[0.12] shadow-xl hover:border-[#00F0FF]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] transition-colors cursor-pointer"
            >
              <GameCoverArt
                title={title || game.title}
                coverUrl={game.coverUrl}
                customCoverUrl={customCoverUrl.trim() || null}
                className="w-full"
              />
              <span className="pointer-events-none absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-md border border-[#00F0FF]/45 bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-[#9CF7FF] backdrop-blur-sm">
                <Film className="w-2.5 h-2.5" />
                <span>Preview</span>
              </span>
            </button>
          </div>

          <div className="flex flex-1 flex-col justify-between min-w-0">
            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => {
                    const trimmed = title.trim();
                    if (trimmed && trimmed !== game.title) {
                      onUpdate(game.id, { title: trimmed });
                    } else if (!trimmed) {
                      setTitle(game.title);
                    }
                  }}
                  className="w-full rounded-lg border border-white/[0.08] bg-[#171029] px-2.5 py-1.5 text-sm font-semibold text-white focus:border-[#00F0FF]/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Status
                </label>
                <select
                  value={game.status}
                  onChange={(e) =>
                    onUpdate(game.id, { status: e.target.value as GameStatus })
                  }
                  className="w-full rounded-lg border border-white/[0.08] bg-[#171029] px-2.5 py-1.5 text-xs font-medium text-slate-100 [color-scheme:dark] focus:border-[#00F0FF]/60 focus:outline-none"
                >
                  {GAME_STATUSES.map((s) => (
                    <option key={s.key} value={s.key} className="bg-[#120C21] text-slate-100">
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-2">
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                {ratingSystem === 'stars'
                  ? 'Star Rating (1–5)'
                  : ratingSystem === 'ten_point'
                    ? 'Score (1–10)'
                    : 'Your Vibe'}
              </label>
              <RatingSelector
                ratingSystem={ratingSystem}
                sentiment={game.sentiment}
                starRating={game.starRating}
                scoreRating={game.scoreRating}
                variant="form"
                onToggleSentiment={(val) => onToggleSentiment(game.id, val)}
                onSetStarRating={(stars) => onSetStarRating?.(game.id, stars)}
                onSetScoreRating={(score) => onSetScoreRating?.(game.id, score)}
              />
            </div>

            {game.status === 'completed' && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onTogglePlatinum(game.id)}
                  aria-pressed={Boolean(game.platinumed)}
                  className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                    game.platinumed
                      ? 'border-[#FF9F43]/60 bg-gradient-to-r from-[#FF9F43]/25 to-[#00F0FF]/15 text-[#FFD8A8] shadow-[0_0_12px_rgba(255,159,67,0.28)]'
                      : 'border-white/[0.08] bg-[#171029] text-slate-400 hover:border-[#FF9F43]/45 hover:text-slate-100'
                  }`}
                >
                  <span role="img" aria-hidden="true">🏆</span>
                  <span>Platinumed / 100%</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Platforms */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Playing On
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {PLATFORMS.map((p) => {
              const active = game.platforms.includes(p.key);
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => togglePlatform(p.key)}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#FF2E97]/55 bg-[#FF2E97]/15 text-white'
                      : 'border-white/[0.08] bg-[#171029] text-slate-400 hover:border-white/[0.16] hover:text-slate-200'
                  }`}
                >
                  <PlatformIcon platform={p.key} size="sm" showTooltip={false} />
                  <span className="truncate">{p.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Release Date */}
        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span>Release Date</span>
          </label>
          <input
            type="text"
            value={releaseDateHuman}
            placeholder="e.g., Nov 2027 or TBA"
            onChange={(e) => setReleaseDateHuman(e.target.value)}
            onBlur={() => {
              const trimmed = releaseDateHuman.trim() || null;
              if (trimmed !== game.releaseDateHuman) {
                onUpdate(game.id, { releaseDateHuman: trimmed });
              }
            }}
            className="w-full rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
          />
        </div>

        {/* Custom Cover Art Override */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
              <span>Custom Box Art URL</span>
            </label>
            {customCoverUrl && (
              <button
                type="button"
                onClick={() => {
                  setCustomCoverUrl('');
                  onUpdate(game.id, { customCoverUrl: null });
                }}
                className="inline-flex items-center gap-1 text-[11px] text-[#00F0FF] hover:text-cyan-200"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
          <input
            type="url"
            value={customCoverUrl}
            placeholder="https://... (vertical 3:4 image URL)"
            onChange={(e) => setCustomCoverUrl(e.target.value)}
            onBlur={() => {
              const trimmed = customCoverUrl.trim() || null;
              if (trimmed !== game.customCoverUrl) {
                onUpdate(game.id, { customCoverUrl: trimmed });
              }
            }}
            className="w-full rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
          />
        </div>

        {/* Trailer Video URL */}
        <div>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-1">
            <Film className="w-3.5 h-3.5 text-slate-400" />
            <span>Trailer Video URL (YouTube or MP4)</span>
          </label>
          <input
            type="url"
            value={videoUrl}
            placeholder="https://www.youtube.com/watch?v=... or .mp4"
            onChange={(e) => setVideoUrl(e.target.value)}
            onBlur={() => {
              const trimmed = videoUrl.trim() || null;
              if (trimmed !== (game.videoUrl ?? null)) {
                onUpdate(game.id, { videoUrl: trimmed });
              }
            }}
            className="w-full rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
          />
        </div>

        {/* Brief Description */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Brief Description
          </label>
          <textarea
            rows={3}
            value={summary}
            placeholder="Short overview shown below the trailer video..."
            onChange={(e) => setSummary(e.target.value)}
            onBlur={() => {
              const trimmed = summary.trim() || null;
              if (trimmed !== (game.summary ?? null)) {
                onUpdate(game.id, { summary: trimmed });
              }
            }}
            className="w-full resize-y rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
          />
        </div>

        {/* Personal Note */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1">
            Personal Notes
          </label>
          <textarea
            rows={variant === 'inline' ? 3 : 4}
            value={notes}
            placeholder="Build notes, progression thoughts, DLC reminders..."
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              if (notes !== game.notes) {
                onUpdate(game.id, { notes });
              }
            }}
            className="w-full resize-y rounded-xl border border-white/[0.08] bg-[#171029] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Footer */}
      <div className="relative z-10 flex items-center justify-between border-t border-white/[0.08] px-4 py-3 bg-[#090612]/95 backdrop-blur-md shrink-0">
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onDelete(game.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 transition-colors"
            >
              Confirm Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="rounded-xl px-2 py-1.5 text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>
        )}

        {variant === 'drawer' && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/[0.1] bg-white/[0.05] px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.1] transition-colors"
          >
            Done
          </button>
        )}
      </div>
    </>
  );

  if (variant === 'inline') {
    return (
      <aside
        aria-label={`Details for ${game.title}`}
        className="relative hidden lg:flex w-[390px] xl:w-[450px] 2xl:w-[500px] shrink-0 h-full flex-col rounded-xl border border-[#00F0FF]/35 bg-[#06040B] shadow-[0_0_28px_rgba(0,0,0,0.55)] overflow-hidden"
      >
        <RightPanelSwirlBg intensity="subtle" />
        {panelBody}
      </aside>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Details for ${game.title}`}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col border-l border-[#FF2E97]/25 bg-[#120C21] shadow-2xl vp-drawer-safe"
      >
        {panelBody}
      </aside>
    </div>
  );
}
