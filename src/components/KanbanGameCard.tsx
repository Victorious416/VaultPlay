import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Calendar, GripVertical, StickyNote } from 'lucide-react';
import type { GameItem, GameStatus, Sentiment } from '../../shared/types';
import { formatReleaseDatePill } from '../utils/releaseDate';
import { GameCoverArt } from './GameCoverArt';
import { PlatformIcon } from './PlatformIcon';
import { QuickMoveMenu } from './QuickMoveMenu';
import { SentimentToggle } from './SentimentToggle';

interface KanbanGameCardProps {
  game: GameItem;
  canReorderBoundary: boolean;
  isSelected?: boolean;
  isOverlay?: boolean;
  onSelect: (game: GameItem) => void;
  onEdit?: (game: GameItem) => void;
  onToggleSentiment: (gameId: string, sentiment: Exclude<Sentiment, null>) => void;
  onTogglePlatinum?: (gameId: string) => void;
  onMoveStatus: (gameId: string, status: GameStatus) => void;
  onMoveBoundary: (gameId: string, boundary: 'top' | 'bottom') => void;
  onDelete: (gameId: string) => void;
}

export function KanbanGameCard({
  game,
  canReorderBoundary,
  isSelected = false,
  isOverlay = false,
  onSelect,
  onEdit,
  onToggleSentiment,
  onTogglePlatinum,
  onMoveStatus,
  onMoveBoundary,
  onDelete,
}: KanbanGameCardProps) {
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
    disabled: isOverlay,
  });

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

  return (
    <div
      ref={isOverlay ? undefined : setNodeRef}
      style={style}
      {...(isOverlay ? {} : attributes)}
      {...(isOverlay ? {} : listeners)}
      onClick={() => {
        if (!isOverlay) onSelect(game);
      }}
      aria-selected={isSelected}
      className={`group relative flex min-h-[38px] w-full items-center gap-2.5 rounded-lg border px-2 py-1 transition-all select-none ${
        isOverlay
          ? 'bg-[#21173C] border-[#00F0FF]/70 ring-1 ring-[#FF2E97]/50 shadow-2xl scale-[1.01] cursor-grabbing'
          : isDragging
            ? 'opacity-30 border-[#FF2E97]/40 bg-[#171029]'
            : isSelected
              ? 'bg-gradient-to-r from-[#FF2E97]/20 via-[#1E1436] to-[#00F0FF]/15 border-[#00F0FF]/60 ring-1 ring-[#00F0FF]/25 shadow-[0_0_16px_rgba(0,240,255,0.12)] cursor-pointer'
              : 'bg-[#171029]/85 border-white/[0.06] hover:border-[#FF2E97]/45 hover:bg-[#1E1535] cursor-pointer'
      }`}
    >
      {/* Drag Grip */}
      <span
        aria-hidden="true"
        className="shrink-0 text-slate-600 group-hover:text-slate-400 cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="w-3.5 h-3.5" />
      </span>

      {/* Micro 3:4 Box Art Thumbnail */}
      <div className="relative w-[22px] shrink-0">
        <GameCoverArt
          title={game.title}
          coverUrl={game.coverUrl}
          customCoverUrl={game.customCoverUrl}
          className="rounded-[4px] border border-white/[0.1] shadow-sm"
        />
      </div>

      {/* Title */}
      <h3
        className={`flex-1 min-w-0 truncate text-[13px] font-semibold leading-tight ${
          isSelected ? 'text-white' : 'text-slate-100 group-hover:text-white'
        }`}
      >
        {game.title}
      </h3>

      {/* Release Date Pill (Upcoming) or Subtle Date */}
      {releasePill ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#FFC078]">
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
          className="inline-flex shrink-0 items-center text-slate-500 group-hover:text-[#00F0FF]/80"
        >
          <StickyNote className="w-3 h-3" />
        </span>
      )}

      {/* Platform Icons Cluster */}
      <div className="inline-flex shrink-0 items-center justify-end gap-1.5 sm:min-w-[72px]">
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
          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[13px] leading-none transition-all ${
            game.platinumed
              ? 'border-[#FF9F43]/60 bg-gradient-to-r from-[#FF9F43]/25 to-[#00F0FF]/15 shadow-[0_0_10px_rgba(255,159,67,0.3)]'
              : 'border-transparent opacity-35 grayscale hover:opacity-100 hover:grayscale-0 hover:border-[#FF9F43]/40 hover:bg-[#FF9F43]/10'
          }`}
        >
          <span role="img" aria-hidden="true">🏆</span>
        </button>
      )}

      {/* Sentiment Controls */}
      <div className="shrink-0">
        <SentimentToggle
          sentiment={game.sentiment}
          onToggle={(val) => onToggleSentiment(game.id, val)}
          compact
        />
      </div>

      {/* Quick Move Menu */}
      {!isOverlay && (
        <div className="shrink-0">
          <QuickMoveMenu
            currentStatus={game.status}
            canReorderBoundary={canReorderBoundary}
            onMoveStatus={(status) => onMoveStatus(game.id, status)}
            onMoveBoundary={(boundary) => onMoveBoundary(game.id, boundary)}
            onEdit={() => (onEdit ? onEdit(game) : onSelect(game))}
            onDelete={() => onDelete(game.id)}
          />
        </div>
      )}
    </div>
  );
}
