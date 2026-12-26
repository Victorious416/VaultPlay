import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Calendar, Eye, GripVertical, StickyNote } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GameItem,
  GameStatus,
  LayoutMode,
  RatingSystem,
  Sentiment,
} from '../../shared/types';
import {
  ROW_LONG_PRESS_MS,
  hasExceededLongPressMoveTolerance,
} from '../utils/longPress';
import { formatReleaseDatePill } from '../utils/releaseDate';
import { GameCoverArt } from './GameCoverArt';
import { PlatformIcon } from './PlatformIcon';
import { QuickMoveMenu } from './QuickMoveMenu';
import { ActiveRatingBadge, RatingSelector } from './RatingControl';

interface KanbanGameCardProps {
  game: GameItem;
  layoutMode?: LayoutMode;
  ratingSystem?: RatingSystem;
  isMobileView?: boolean;
  isSelected?: boolean;
  isOverlay?: boolean;
  onSelect: (game: GameItem) => void;
  onPreview?: (game: GameItem) => void;
  onEdit?: (game: GameItem) => void;
  onToggleSentiment: (gameId: string, sentiment: Exclude<Sentiment, null>) => void;
  onSetStarRating?: (gameId: string, stars: number | null) => void;
  onSetScoreRating?: (gameId: string, score: number | null) => void;
  onTogglePlatinum?: (gameId: string) => void;
  onMoveStatus: (gameId: string, status: GameStatus) => void;
  onDelete: (gameId: string) => void;
}

export function KanbanGameCard({
  game,
  layoutMode = 'hybrid',
  ratingSystem = 'reactions',
  isMobileView = false,
  isSelected = false,
  isOverlay = false,
  onSelect,
  onPreview,
  onEdit,
  onToggleSentiment,
  onSetStarRating,
  onSetScoreRating,
  onTogglePlatinum,
  onMoveStatus,
  onDelete,
}: KanbanGameCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuAnchorPoint, setMenuAnchorPoint] = useState<{ x: number; y: number } | null>(null);
  const [isPressHolding, setIsPressHolding] = useState(false);

  const cardElRef = useRef<HTMLDivElement | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTouchTimeRef = useRef(0);
  const suppressNextClickRef = useRef(false);
  const suppressClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasDraggingRef = useRef(false);

  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: game.id,
    data: {
      type: 'game',
      game,
    },
    disabled: isOverlay || menuOpen,
  });

  const setCombinedRef = useCallback(
    (node: HTMLDivElement | null) => {
      cardElRef.current = node;
      if (!isOverlay) {
        setNodeRef(node);
      }
    },
    [isOverlay, setNodeRef]
  );

  const cancelLongPress = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    touchStartRef.current = null;
    setIsPressHolding(false);
  }, []);

  useEffect(() => {
    if (isDragging) {
      wasDraggingRef.current = true;
      suppressNextClickRef.current = true;
      cancelLongPress();
      try {
        navigator.vibrate?.(12);
      } catch {
        // ignore vibrate errors / unsupported browsers
      }
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    } else if (wasDraggingRef.current) {
      wasDraggingRef.current = false;
      suppressClickTimerRef.current = setTimeout(() => {
        suppressNextClickRef.current = false;
        suppressClickTimerRef.current = null;
      }, 250);
    }
  }, [isDragging, cancelLongPress]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    };
  }, []);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isOverlay) return;
    lastTouchTimeRef.current = Date.now();

    if (e.touches.length !== 1) {
      cancelLongPress();
      return;
    }

    const target = e.target as HTMLElement | null;
    if (
      target?.closest('[data-drag-grip="true"]') ||
      target?.closest('[data-cover-drag="true"]') ||
      target?.closest('button')
    ) {
      cancelLongPress();
      return;
    }

    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    touchStartRef.current = { x: startX, y: startY };
    setIsPressHolding(true);

    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
    }
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      touchStartRef.current = null;
      setIsPressHolding(false);
      suppressNextClickRef.current = true;
      setMenuAnchorPoint({ x: startX, y: startY });
      try {
        navigator.vibrate?.(12);
      } catch {
        // ignore vibrate errors / unsupported browsers
      }
      setMenuOpen(true);
    }, ROW_LONG_PRESS_MS);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current) return;
    lastTouchTimeRef.current = Date.now();

    if (e.touches.length !== 1) {
      cancelLongPress();
      return;
    }

    const touch = e.touches[0];
    if (
      hasExceededLongPressMoveTolerance(
        touchStartRef.current.x,
        touchStartRef.current.y,
        touch.clientX,
        touch.clientY
      )
    ) {
      cancelLongPress();
    }
  };

  const handleTouchEnd = () => {
    lastTouchTimeRef.current = Date.now();
    cancelLongPress();
  };

  const handleMenuOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      setMenuAnchorPoint(null);
    }
    setMenuOpen(nextOpen);
  }, []);

  const consumeSuppressedClick = () => {
    if (!suppressNextClickRef.current) return false;
    suppressNextClickRef.current = false;
    if (suppressClickTimerRef.current !== null) {
      clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
    return true;
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    if (consumeSuppressedClick()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const style = isOverlay
    ? undefined
    : {
        transform: CSS.Transform.toString(transform),
        transition,
      };

  const hasNotes = game.notes.trim().length > 0;
  const releasePill =
    game.status === 'upcoming'
      ? formatReleaseDatePill(game.firstReleaseTimestamp, game.releaseDateHuman)
      : null;
  const desktopReleaseDate =
    game.releaseDateHuman && game.releaseDateHuman.trim()
      ? game.releaseDateHuman.trim()
      : game.firstReleaseTimestamp !== null && Number.isFinite(game.firstReleaseTimestamp)
        ? formatReleaseDatePill(game.firstReleaseTimestamp, null)
        : null;

  // COVERS MODE: 3:4 Portrait Poster Card (cover itself is the drag trigger on desktop & mobile)
  if (layoutMode === 'covers') {
    const desktopCoverDragProps = isOverlay || isMobileView ? {} : { ...attributes, ...listeners };
    const mobileCoverDragProps = isOverlay || !isMobileView ? {} : { ...attributes, ...listeners };

    return (
      <div
        ref={setCombinedRef}
        style={style}
        {...desktopCoverDragProps}
        onClickCapture={handleClickCapture}
        onContextMenu={(e) => {
          if (Date.now() - lastTouchTimeRef.current < 1500) {
            e.preventDefault();
          }
        }}
        onClick={() => {
          if (isOverlay || consumeSuppressedClick() || menuOpen) return;
          onSelect(game);
        }}
        aria-selected={isSelected}
        className={`group relative aspect-[3/4] w-full overflow-hidden rounded-xl border transition-all touch-pan-y [-webkit-touch-callout:none] select-none ${
          isOverlay
            ? 'border-[#00F0FF] ring-2 ring-[#00F0FF]/65 shadow-[0_16px_36px_rgba(0,240,255,0.32)] scale-[1.04] rotate-[1.5deg] cursor-grabbing'
            : isDragging
              ? 'opacity-35 border-dashed border-[#00F0FF]/60 ring-1 ring-[#00F0FF]/30 bg-[#171029]/60 scale-[0.97]'
              : isPressHolding
                ? 'border-[#00F0FF]/70 scale-[0.97] cursor-pointer'
                : isSelected
                  ? 'border-[#00F0FF]/80 ring-2 ring-[#00F0FF]/35 shadow-[0_0_20px_rgba(0,240,255,0.25)] cursor-pointer'
                  : 'border-white/[0.1] bg-[#171029] hover:border-[#FF2E97]/60 hover:shadow-[0_8px_22px_rgba(0,0,0,0.45)] cursor-pointer'
        }`}
      >
        <div
          ref={!isOverlay && isMobileView ? setActivatorNodeRef : undefined}
          data-cover-drag="true"
          {...mobileCoverDragProps}
          onTouchStart={(e) => {
            if (isMobileView) {
              lastTouchTimeRef.current = Date.now();
              cancelLongPress();
              if (!isOverlay) {
                listeners?.onTouchStart?.(e);
              }
            }
          }}
          onPointerDown={(e) => {
            if (isMobileView && !isOverlay) {
              listeners?.onPointerDown?.(e);
            }
          }}
          onContextMenu={(e) => {
            if (isMobileView || Date.now() - lastTouchTimeRef.current < 1500) {
              e.preventDefault();
            }
          }}
          style={
            isMobileView
              ? {
                  touchAction: 'none',
                  WebkitUserSelect: 'none',
                  userSelect: 'none',
                  WebkitTouchCallout: 'none',
                }
              : undefined
          }
          className={`h-full w-full ${
            isMobileView
              ? 'touch-none select-none [-webkit-user-select:none] [-webkit-touch-callout:none]'
              : ''
          }`}
        >
          <GameCoverArt
            title={game.title}
            coverUrl={game.coverUrl}
            customCoverUrl={game.customCoverUrl}
            className="h-full w-full pointer-events-none"
          />
        </div>

        {/* Top Bar Overlay: Platforms (left) + Active Rating / Menu (right) */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-1 bg-gradient-to-b from-black/75 via-black/30 to-transparent p-1.5"
        >
          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-1 rounded-md border border-white/10 bg-[#090612]/75 px-1 py-0.5 backdrop-blur-sm">
            {game.platforms.slice(0, 3).map((platform) => (
              <PlatformIcon key={platform} platform={platform} size="sm" />
            ))}
          </div>

          <div
            className="pointer-events-auto flex items-center gap-1"
            onTouchStart={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <ActiveRatingBadge
              ratingSystem={ratingSystem}
              sentiment={game.sentiment}
              starRating={game.starRating}
              scoreRating={game.scoreRating}
              onToggleSentiment={(val) => onToggleSentiment(game.id, val)}
              onSetStarRating={(stars) => onSetStarRating?.(game.id, stars)}
              onSetScoreRating={(score) => onSetScoreRating?.(game.id, score)}
              interactive={!isOverlay}
            />

            {!isOverlay && (
              <QuickMoveMenu
                currentStatus={game.status}
                ratingSystem={ratingSystem}
                sentiment={game.sentiment}
                starRating={game.starRating}
                scoreRating={game.scoreRating}
                onToggleSentiment={(val) => onToggleSentiment(game.id, val)}
                onSetStarRating={(stars) => onSetStarRating?.(game.id, stars)}
                onSetScoreRating={(score) => onSetScoreRating?.(game.id, score)}
                platinumed={game.platinumed}
                onTogglePlatinum={
                  game.status === 'completed' && onTogglePlatinum
                    ? () => onTogglePlatinum(game.id)
                    : undefined
                }
                onPreview={() => (onPreview ?? onSelect)(game)}
                triggerClassName="inline-flex h-5 w-5 items-center justify-center rounded-md border border-white/10 bg-[#090612]/80 text-slate-200 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 hover:border-[#00F0FF]/55 hover:text-[#00F0FF] transition-all backdrop-blur-sm"
                open={menuOpen}
                onOpenChange={handleMenuOpenChange}
                anchorElRef={cardElRef}
                anchorPoint={menuAnchorPoint}
                onMoveStatus={(status) => onMoveStatus(game.id, status)}
                onEdit={() => (onEdit ? onEdit(game) : onSelect(game))}
                onDelete={() => onDelete(game.id)}
              />
            )}
          </div>
        </div>

        {/* Bottom Scrim: Title, Upcoming Release Pill, Platinum & Preview CTA */}
        <div
          className={`${
            isMobileView ? 'pointer-events-auto touch-pan-y' : 'pointer-events-none'
          } absolute inset-x-0 bottom-0 z-10 flex flex-col gap-1 bg-gradient-to-t from-[#090612]/95 via-[#090612]/70 to-transparent p-2 pt-7`}
        >
          <div className="flex items-end justify-between gap-1.5">
            <h3 className="line-clamp-2 flex-1 min-w-0 text-[11.5px] sm:text-xs font-normal sm:font-medium leading-tight text-white drop-shadow">
              {game.title}
            </h3>
            {game.status === 'completed' && game.platinumed && (
              <span
                role="img"
                aria-label="Platinumed / 100%"
                className="shrink-0 text-xs leading-none drop-shadow"
              >
                🏆
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-1">
            {releasePill ? (
              <span className="inline-flex items-center gap-1 rounded border border-[#FF9F43]/40 bg-[#FF9F43]/20 px-1 py-0.5 text-[9.5px] font-semibold text-[#FFD8A8]">
                <Calendar className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">{releasePill}</span>
              </span>
            ) : (
              <span />
            )}

            {!isOverlay && onPreview && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (consumeSuppressedClick()) return;
                  onPreview(game);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                aria-label={`Preview ${game.title}`}
                title="Preview trailer & details"
                className="pointer-events-auto hidden sm:inline-flex items-center gap-0.5 rounded border border-white/15 bg-black/70 px-1.5 py-0.5 text-[9.5px] font-medium text-[#9CF7FF] opacity-0 group-hover:opacity-100 hover:border-[#00F0FF]/60 hover:bg-black/90 transition-all"
              >
                <Eye className="w-2.5 h-2.5" />
                <span>Preview</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // HYBRID MODE: compact flex row on mobile (cover-art drag trigger);
  // uniform 5-column CSS Grid on desktop so every column aligns vertically down the list.
  if (!isMobileView) {
    const rowDragProps = isOverlay ? {} : { ...attributes, ...listeners };
    const desktopRatingColClass =
      ratingSystem === 'stars'
        ? 'grid-cols-[minmax(0,1fr)_124px_118px_112px_20px]'
        : 'grid-cols-[minmax(0,1fr)_124px_118px_68px_20px]';

    return (
      <div
        ref={setCombinedRef}
        style={style}
        {...rowDragProps}
        onClickCapture={handleClickCapture}
        onClick={() => {
          if (isOverlay || consumeSuppressedClick() || menuOpen) return;
          onSelect(game);
        }}
        aria-selected={isSelected}
        className={`group relative grid ${desktopRatingColClass} min-h-[38px] w-full items-center gap-3 rounded-lg border px-2.5 py-1 transition-all select-none ${
          isOverlay
            ? 'bg-[#231742]/95 border-[#00F0FF] ring-2 ring-[#00F0FF]/55 shadow-[0_14px_32px_rgba(0,240,255,0.28)] scale-[1.015] cursor-grabbing'
            : isDragging
              ? 'opacity-35 border-dashed border-[#00F0FF]/60 ring-1 ring-[#00F0FF]/30 bg-[#171029]/60 scale-[0.99]'
              : isSelected
                ? 'bg-gradient-to-r from-[#FF2E97]/20 via-[#1E1436] to-[#00F0FF]/15 border-[#00F0FF]/60 ring-1 ring-[#00F0FF]/25 shadow-[0_0_16px_rgba(0,240,255,0.12)] cursor-pointer'
                : 'bg-[#171029]/85 border-white/[0.06] hover:border-[#FF2E97]/45 hover:bg-[#1E1535] cursor-pointer'
        }`}
      >
        {/* Column 1: Drag handle + 3:4 Cover thumbnail + Game Title + optional note icon */}
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            data-drag-grip="true"
            aria-hidden="true"
            className="flex shrink-0 items-center text-slate-600 group-hover:text-slate-400 cursor-grab active:cursor-grabbing"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </span>

          <button
            type="button"
            data-cover-drag="true"
            onClick={(e) => {
              e.stopPropagation();
              if (isOverlay || consumeSuppressedClick()) return;
              (onPreview ?? onSelect)(game);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            aria-label={`Preview ${game.title}`}
            title={`Preview ${game.title}`}
            className={`relative w-[22px] shrink-0 rounded-[4px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F0FF] cursor-pointer transition-transform ${
              isOverlay ? 'ring-2 ring-[#00F0FF] scale-105 shadow-[0_0_12px_rgba(0,240,255,0.55)]' : ''
            }`}
          >
            <GameCoverArt
              title={game.title}
              coverUrl={game.coverUrl}
              customCoverUrl={game.customCoverUrl}
              className="rounded-[4px] border border-white/[0.1] shadow-sm pointer-events-none"
            />
          </button>

          <h3
            className={`min-w-0 truncate text-[13px] font-medium leading-tight ${
              isSelected ? 'text-white' : 'text-slate-100 group-hover:text-white'
            }`}
          >
            {game.title}
          </h3>

          {hasNotes && (
            <span
              title={game.notes.slice(0, 120)}
              className="inline-flex shrink-0 items-center text-slate-500 group-hover:text-[#00F0FF]/80"
            >
              <StickyNote className="w-3 h-3" />
            </span>
          )}
        </div>

        {/* Column 2: Fixed-width centered Release Date */}
        <div className="flex w-[124px] items-center justify-center">
          {releasePill ? (
            <span className="inline-flex max-w-full items-center justify-center gap-1 rounded-md border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#FFC078] whitespace-nowrap">
              <Calendar className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{releasePill}</span>
            </span>
          ) : desktopReleaseDate ? (
            <span className="truncate text-center text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
              {desktopReleaseDate}
            </span>
          ) : null}
        </div>

        {/* Column 3: Fixed-width Platform icons + reserved Platinum slot */}
        <div className="grid w-[118px] grid-cols-[88px_24px] items-center gap-1.5">
          <div className="flex w-[88px] items-center justify-end gap-1.5 overflow-hidden">
            {game.platforms.map((platform) => (
              <PlatformIcon key={platform} platform={platform} size="sm" />
            ))}
          </div>

          <div className="flex h-6 w-6 items-center justify-center">
            {game.status === 'completed' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isOverlay) onTogglePlatinum?.(game.id);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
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
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[13px] leading-none transition-all ${
                  game.platinumed
                    ? 'border-[#FF9F43]/60 bg-gradient-to-r from-[#FF9F43]/25 to-[#00F0FF]/15 shadow-[0_0_10px_rgba(255,159,67,0.3)]'
                    : 'border-transparent opacity-35 grayscale hover:opacity-100 hover:grayscale-0 hover:border-[#FF9F43]/40 hover:bg-[#FF9F43]/10'
                }`}
              >
                <span role="img" aria-hidden="true">🏆</span>
              </button>
            )}
          </div>
        </div>

        {/* Column 4: Full inline Rating / Sentiment controls */}
        <div
          className={`flex items-center justify-center ${isOverlay ? 'pointer-events-none' : ''}`}
        >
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

        {/* Column 5: Far-right Quick Move Menu */}
        <div className="flex w-5 items-center justify-end">
          {!isOverlay ? (
            <QuickMoveMenu
              currentStatus={game.status}
              ratingSystem={ratingSystem}
              sentiment={game.sentiment}
              starRating={game.starRating}
              scoreRating={game.scoreRating}
              onToggleSentiment={(val) => onToggleSentiment(game.id, val)}
              onSetStarRating={(stars) => onSetStarRating?.(game.id, stars)}
              onSetScoreRating={(score) => onSetScoreRating?.(game.id, score)}
              platinumed={game.platinumed}
              onTogglePlatinum={
                game.status === 'completed' && onTogglePlatinum
                  ? () => onTogglePlatinum(game.id)
                  : undefined
              }
              open={menuOpen}
              onOpenChange={handleMenuOpenChange}
              anchorElRef={cardElRef}
              anchorPoint={menuAnchorPoint}
              onMoveStatus={(status) => onMoveStatus(game.id, status)}
              onEdit={() => (onEdit ? onEdit(game) : onSelect(game))}
              onDelete={() => onDelete(game.id)}
            />
          ) : (
            <span aria-hidden="true" className="h-5 w-5" />
          )}
        </div>
      </div>
    );
  }

  // HYBRID MODE (Mobile): compact horizontal row with micro 3:4 cover art as the drag trigger.
  const rowDragProps = isOverlay || isMobileView ? {} : { ...attributes, ...listeners };
  const coverDragProps = isOverlay || !isMobileView ? {} : { ...attributes, ...listeners };

  return (
    <div
      ref={setCombinedRef}
      style={style}
      {...rowDragProps}
      onClickCapture={handleClickCapture}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onContextMenu={(e) => {
        if (Date.now() - lastTouchTimeRef.current < 1500) {
          e.preventDefault();
        }
      }}
      onClick={() => {
        if (isOverlay || consumeSuppressedClick() || menuOpen) return;
        onSelect(game);
      }}
      aria-selected={isSelected}
      className={`group relative flex min-h-[34px] sm:min-h-[38px] py-0.5 sm:py-1 px-1.5 sm:px-2 w-full items-center gap-1.5 sm:gap-2.5 rounded-lg border transition-all touch-pan-y [-webkit-touch-callout:none] select-none ${
        isOverlay
          ? 'bg-[#231742]/95 border-[#00F0FF] ring-2 ring-[#00F0FF]/55 shadow-[0_14px_32px_rgba(0,240,255,0.28)] scale-[1.025] cursor-grabbing'
          : isDragging
            ? 'opacity-35 border-dashed border-[#00F0FF]/60 ring-1 ring-[#00F0FF]/30 bg-[#171029]/60 scale-[0.99]'
            : isPressHolding
              ? 'border-[#00F0FF]/55 bg-[#22163E]/95 scale-[0.993] cursor-pointer'
              : isSelected
                ? 'bg-gradient-to-r from-[#FF2E97]/20 via-[#1E1436] to-[#00F0FF]/15 border-[#00F0FF]/60 ring-1 ring-[#00F0FF]/25 shadow-[0_0_16px_rgba(0,240,255,0.12)] cursor-pointer'
                : 'bg-[#171029]/85 border-white/[0.06] hover:border-[#FF2E97]/45 hover:bg-[#1E1535] cursor-pointer'
      }`}
    >
      {/* Desktop-only Drag Grip (never rendered on mobile) */}
      {!isMobileView && (
        <span
          data-drag-grip="true"
          aria-hidden="true"
          className="hidden sm:flex shrink-0 items-center text-slate-600 group-hover:text-slate-400 cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </span>
      )}

      {/* Micro 3:4 Box Art Thumbnail: tap opens preview; hold & drag on mobile reorders/moves */}
      <button
        ref={!isOverlay && isMobileView ? setActivatorNodeRef : undefined}
        type="button"
        data-cover-drag="true"
        {...coverDragProps}
        onClick={(e) => {
          e.stopPropagation();
          if (isOverlay || consumeSuppressedClick()) return;
          (onPreview ?? onSelect)(game);
        }}
        onTouchStart={(e) => {
          if (isMobileView) {
            lastTouchTimeRef.current = Date.now();
            cancelLongPress();
            if (!isOverlay) {
              listeners?.onTouchStart?.(e);
            }
          } else {
            e.stopPropagation();
          }
        }}
        onPointerDown={(e) => {
          if (isMobileView) {
            if (!isOverlay) {
              listeners?.onPointerDown?.(e);
            }
          } else {
            e.stopPropagation();
          }
        }}
        onMouseDown={(e) => {
          if (!isMobileView) {
            e.stopPropagation();
          } else if (!isOverlay) {
            listeners?.onMouseDown?.(e);
          }
        }}
        onContextMenu={(e) => {
          if (isMobileView || Date.now() - lastTouchTimeRef.current < 1500) {
            e.preventDefault();
          }
        }}
        style={
          isMobileView
            ? {
                touchAction: 'none',
                WebkitUserSelect: 'none',
                userSelect: 'none',
                WebkitTouchCallout: 'none',
              }
            : undefined
        }
        aria-label={
          isMobileView
            ? `Tap to preview or hold to drag ${game.title}`
            : `Preview ${game.title}`
        }
        title={isMobileView ? `Tap to preview · Hold to drag` : `Preview ${game.title}`}
        className={`relative w-[18px] sm:w-[22px] shrink-0 rounded-[4px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F0FF] cursor-pointer transition-transform ${
          isMobileView
            ? "touch-none select-none [-webkit-user-select:none] [-webkit-touch-callout:none] active:scale-95 before:content-[''] before:absolute before:-inset-1.5 sm:before:hidden"
            : 'touch-pan-y'
        } ${
          isOverlay
            ? 'ring-2 ring-[#00F0FF] scale-105 shadow-[0_0_12px_rgba(0,240,255,0.55)]'
            : ''
        }`}
      >
        <GameCoverArt
          title={game.title}
          coverUrl={game.coverUrl}
          customCoverUrl={game.customCoverUrl}
          className="rounded-[4px] border border-white/[0.1] shadow-sm pointer-events-none"
        />
      </button>

      {/* Title (crisp white on mobile with regular weight 400) */}
      <h3
        className={`flex-1 min-w-0 truncate text-sm sm:text-[13px] font-normal sm:font-medium leading-tight ${
          isSelected
            ? 'text-white'
            : 'text-white sm:text-slate-100 sm:group-hover:text-white'
        }`}
      >
        {game.title}
      </h3>

      {/* Right-aligned Metadata, Platforms, Active Rating & Desktop Menu */}
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
        {/* Release Date Pill (Upcoming — hidden on mobile for maximum title space) */}
        {releasePill ? (
          <span className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-md border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#FFC078]">
            <Calendar className="w-2.5 h-2.5 shrink-0" />
            <span>{releasePill}</span>
          </span>
        ) : (
          game.releaseDateHuman && (
            <span className="hidden md:inline shrink-0 text-[11px] text-slate-500">
              {game.releaseDateHuman}
            </span>
          )
        )}

        {/* Note Indicator */}
        {hasNotes && (
          <span
            title={game.notes.slice(0, 120)}
            className="hidden sm:inline-flex shrink-0 items-center text-slate-500 group-hover:text-[#00F0FF]/80"
          >
            <StickyNote className="w-3 h-3" />
          </span>
        )}

        {/* Platform Icons Cluster */}
        <div className="inline-flex shrink-0 items-center justify-end gap-1 sm:gap-1.5">
          {game.platforms.map((platform) => (
            <PlatformIcon key={platform} platform={platform} size="sm" />
          ))}
        </div>

        {/* Platinum / 100% Trophy Emoji Toggle (Completed category) */}
        {game.status === 'completed' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!isOverlay) onTogglePlatinum?.(game.id);
            }}
            onPointerDown={(e) => e.stopPropagation()}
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
            className={`${
              game.platinumed ? 'inline-flex' : 'hidden sm:inline-flex'
            } h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-md border text-xs sm:text-[13px] leading-none transition-all ${
              game.platinumed
                ? 'border-[#FF9F43]/60 bg-gradient-to-r from-[#FF9F43]/25 to-[#00F0FF]/15 shadow-[0_0_10px_rgba(255,159,67,0.3)]'
                : 'border-transparent opacity-35 grayscale hover:opacity-100 hover:grayscale-0 hover:border-[#FF9F43]/40 hover:bg-[#FF9F43]/10'
            }`}
          >
            <span role="img" aria-hidden="true">🏆</span>
          </button>
        )}

        {/* Single Active Rating Badge (Reactions / Stars / 10-Point; hidden when unrated) */}
        <ActiveRatingBadge
          ratingSystem={ratingSystem}
          sentiment={game.sentiment}
          starRating={game.starRating}
          scoreRating={game.scoreRating}
          onToggleSentiment={(val) => onToggleSentiment(game.id, val)}
          onSetStarRating={(stars) => onSetStarRating?.(game.id, stars)}
          onSetScoreRating={(score) => onSetScoreRating?.(game.id, score)}
          interactive={!isOverlay}
        />

        {/* Quick Move Menu (button hidden on mobile; opened via long-press) */}
        {!isOverlay && (
          <QuickMoveMenu
            currentStatus={game.status}
            ratingSystem={ratingSystem}
            sentiment={game.sentiment}
            starRating={game.starRating}
            scoreRating={game.scoreRating}
            onToggleSentiment={(val) => onToggleSentiment(game.id, val)}
            onSetStarRating={(stars) => onSetStarRating?.(game.id, stars)}
            onSetScoreRating={(score) => onSetScoreRating?.(game.id, score)}
            platinumed={game.platinumed}
            onTogglePlatinum={
              game.status === 'completed' && onTogglePlatinum
                ? () => onTogglePlatinum(game.id)
                : undefined
            }
            open={menuOpen}
            onOpenChange={handleMenuOpenChange}
            anchorElRef={cardElRef}
            anchorPoint={menuAnchorPoint}
            onMoveStatus={(status) => onMoveStatus(game.id, status)}
            onEdit={() => (onEdit ? onEdit(game) : onSelect(game))}
            onDelete={() => onDelete(game.id)}
          />
        )}
      </div>
    </div>
  );
}
