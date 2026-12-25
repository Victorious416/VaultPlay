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
import { ActiveRatingBadge } from './RatingControl';

interface KanbanGameCardProps {
  game: GameItem;
  layoutMode?: LayoutMode;
  ratingSystem?: RatingSystem;
  canMoveUp: boolean;
  canMoveDown: boolean;
  dragDisabled?: boolean;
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
  onMoveStep: (gameId: string, direction: 'up' | 'down') => void;
  onDelete: (gameId: string) => void;
}

export function KanbanGameCard({
  game,
  layoutMode = 'hybrid',
  ratingSystem = 'reactions',
  canMoveUp,
  canMoveDown,
  dragDisabled = false,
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
  onMoveStep,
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

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: game.id,
    data: {
      type: 'game',
      game,
    },
    disabled: isOverlay || menuOpen || dragDisabled,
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
      cancelLongPress();
    }
  }, [isDragging, cancelLongPress]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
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
    if (target?.closest('[data-drag-grip="true"]') || target?.closest('button')) {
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

  // COVERS MODE: 3:4 Portrait Poster Card
  if (layoutMode === 'covers') {
    return (
      <div
        ref={setCombinedRef}
        style={style}
        {...(isOverlay ? {} : attributes)}
        {...(isOverlay ? {} : listeners)}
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
          if (isOverlay) return;
          if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            return;
          }
          if (menuOpen) return;
          onSelect(game);
        }}
        aria-selected={isSelected}
        className={`group relative aspect-[3/4] w-full overflow-hidden rounded-xl border transition-all touch-pan-y [-webkit-touch-callout:none] select-none ${
          isOverlay
            ? 'border-[#00F0FF]/80 ring-2 ring-[#FF2E97]/55 shadow-2xl scale-[1.03] rotate-[1.5deg] cursor-grabbing'
            : isDragging
              ? 'opacity-30 border-[#FF2E97]/40 bg-[#171029]'
              : isPressHolding
                ? 'border-[#00F0FF]/70 scale-[0.97] cursor-pointer'
                : isSelected
                  ? 'border-[#00F0FF]/80 ring-2 ring-[#00F0FF]/35 shadow-[0_0_20px_rgba(0,240,255,0.25)] cursor-pointer'
                  : 'border-white/[0.1] bg-[#171029] hover:border-[#FF2E97]/60 hover:shadow-[0_8px_22px_rgba(0,0,0,0.45)] cursor-pointer'
        }`}
      >
        <GameCoverArt
          title={game.title}
          coverUrl={game.coverUrl}
          customCoverUrl={game.customCoverUrl}
          className="h-full w-full"
        />

        {/* Top Bar Overlay: Platforms (left) + Active Rating / Menu (right) */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-1 bg-gradient-to-b from-black/75 via-black/30 to-transparent p-1.5">
          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-1 rounded-md border border-white/10 bg-[#090612]/75 px-1 py-0.5 backdrop-blur-sm">
            {game.platforms.slice(0, 3).map((platform) => (
              <PlatformIcon key={platform} platform={platform} size="sm" />
            ))}
          </div>

          <div className="pointer-events-auto flex items-center gap-1">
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
                canMoveUp={canMoveUp}
                canMoveDown={canMoveDown}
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
                triggerClassName="hidden sm:inline-flex h-5 w-5 items-center justify-center rounded-md border border-white/10 bg-[#090612]/80 text-slate-200 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:border-[#00F0FF]/55 hover:text-[#00F0FF] transition-all backdrop-blur-sm"
                open={menuOpen}
                onOpenChange={handleMenuOpenChange}
                anchorElRef={cardElRef}
                anchorPoint={menuAnchorPoint}
                onMoveStatus={(status) => onMoveStatus(game.id, status)}
                onMoveStep={(direction) => onMoveStep(game.id, direction)}
                onEdit={() => (onEdit ? onEdit(game) : onSelect(game))}
                onDelete={() => onDelete(game.id)}
              />
            )}
          </div>
        </div>

        {/* Bottom Scrim: Title, Upcoming Release Pill, Platinum & Preview CTA */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col gap-1 bg-gradient-to-t from-[#090612]/95 via-[#090612]/70 to-transparent p-2 pt-7">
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

  const isLanesOnly = layoutMode === 'lanes';

  return (
    <div
      ref={setCombinedRef}
      style={style}
      {...(isOverlay ? {} : attributes)}
      {...(isOverlay ? {} : listeners)}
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
        if (isOverlay) return;
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        if (menuOpen) return;
        onSelect(game);
      }}
      aria-selected={isSelected}
      className={`group relative flex ${
        isLanesOnly
          ? 'min-h-[29px] sm:min-h-[31px] py-0.5 px-2'
          : 'min-h-[34px] sm:min-h-[38px] py-0.5 sm:py-1 px-1.5 sm:px-2'
      } w-full items-center gap-1.5 sm:gap-2.5 rounded-lg border transition-all touch-pan-y [-webkit-touch-callout:none] select-none ${
        isOverlay
          ? 'bg-[#21173C] border-[#00F0FF]/70 ring-1 ring-[#FF2E97]/50 shadow-2xl scale-[1.01] cursor-grabbing'
          : isDragging
            ? 'opacity-30 border-[#FF2E97]/40 bg-[#171029]'
            : isPressHolding
              ? 'border-[#00F0FF]/55 bg-[#22163E]/95 scale-[0.993] cursor-pointer'
              : isSelected
                ? 'bg-gradient-to-r from-[#FF2E97]/20 via-[#1E1436] to-[#00F0FF]/15 border-[#00F0FF]/60 ring-1 ring-[#00F0FF]/25 shadow-[0_0_16px_rgba(0,240,255,0.12)] cursor-pointer'
                : 'bg-[#171029]/85 border-white/[0.06] hover:border-[#FF2E97]/45 hover:bg-[#1E1535] cursor-pointer'
      }`}
    >
      {/* Drag Grip (hidden on mobile) */}
      <span
        data-drag-grip="true"
        aria-hidden="true"
        className="hidden sm:flex shrink-0 items-center text-slate-600 group-hover:text-slate-400 cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="w-3.5 h-3.5" />
      </span>

      {/* Micro 3:4 Box Art Thumbnail (shown in Hybrid mode; hidden in text-first Lanes mode) */}
      {!isLanesOnly && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!isOverlay) {
              (onPreview ?? onSelect)(game);
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          aria-label={`Preview ${game.title}`}
          title={`Preview ${game.title}`}
          className="relative w-[18px] sm:w-[22px] shrink-0 rounded-[4px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F0FF] cursor-pointer"
        >
          <GameCoverArt
            title={game.title}
            coverUrl={game.coverUrl}
            customCoverUrl={game.customCoverUrl}
            className="rounded-[4px] border border-white/[0.1] shadow-sm"
          />
        </button>
      )}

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
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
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
            onPreview={isLanesOnly && onPreview ? () => onPreview(game) : undefined}
            open={menuOpen}
            onOpenChange={handleMenuOpenChange}
            anchorElRef={cardElRef}
            anchorPoint={menuAnchorPoint}
            onMoveStatus={(status) => onMoveStatus(game.id, status)}
            onMoveStep={(direction) => onMoveStep(game.id, direction)}
            onEdit={() => (onEdit ? onEdit(game) : onSelect(game))}
            onDelete={() => onDelete(game.id)}
          />
        )}
      </div>
    </div>
  );
}
