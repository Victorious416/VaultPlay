import { useDroppable } from '@dnd-kit/core';
import {
  SortableContext,
  rectSortingStrategy,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { ArrowUpDown, ChevronDown, ChevronUp, Inbox } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  CATEGORY_SORT_OPTIONS,
  type CategorySortMode,
  type GameItem,
  type GameStatus,
  type LayoutMode,
  type RatingSystem,
  type Sentiment,
} from '../../shared/types';
import { KanbanGameCard } from './KanbanGameCard';

const GROUP_VISIBLE_LIMIT = 6;
const COVERS_VISIBLE_LIMIT = 12;

interface KanbanColumnProps {
  status: GameStatus;
  label: string;
  accent: string;
  games: GameItem[];
  orderedIdsInStatus: string[];
  layoutMode?: LayoutMode;
  ratingSystem?: RatingSystem;
  dragDisabled?: boolean;
  selectedGameId: string | null;
  sortMode: CategorySortMode;
  isPausedColumn?: boolean;
  isCollapsed?: boolean;
  isActiveDropTarget: boolean;
  onChangeSortMode: (mode: CategorySortMode) => void;
  onToggleCollapse?: () => void;
  onSelectGame: (game: GameItem) => void;
  onPreviewGame?: (game: GameItem) => void;
  onEditGame: (game: GameItem) => void;
  onToggleSentiment: (gameId: string, sentiment: Exclude<Sentiment, null>) => void;
  onSetStarRating?: (gameId: string, stars: number | null) => void;
  onSetScoreRating?: (gameId: string, score: number | null) => void;
  onTogglePlatinum: (gameId: string) => void;
  onMoveStatus: (gameId: string, status: GameStatus) => void;
  onMoveStep: (gameId: string, direction: 'up' | 'down') => void;
  onDeleteGame: (gameId: string) => void;
}

export function KanbanColumn({
  status,
  label,
  accent,
  games,
  orderedIdsInStatus,
  layoutMode = 'hybrid',
  ratingSystem = 'reactions',
  dragDisabled = false,
  selectedGameId,
  sortMode,
  isPausedColumn = false,
  isCollapsed = false,
  isActiveDropTarget,
  onChangeSortMode,
  onToggleCollapse,
  onSelectGame,
  onPreviewGame,
  onEditGame,
  onToggleSentiment,
  onSetStarRating,
  onSetScoreRating,
  onTogglePlatinum,
  onMoveStatus,
  onMoveStep,
  onDeleteGame,
}: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: status,
    data: {
      type: 'column',
      status,
    },
  });

  const highlighted = isOver || isActiveDropTarget;

  const [isListExpanded, setIsListExpanded] = useState(false);
  const visibleLimit = layoutMode === 'covers' ? COVERS_VISIBLE_LIMIT : GROUP_VISIBLE_LIMIT;

  useEffect(() => {
    if (games.length <= visibleLimit) {
      setIsListExpanded(false);
    }
  }, [games.length, visibleLimit]);

  const hasOverflow = games.length > visibleLimit;
  const visibleGames =
    hasOverflow && !isListExpanded ? games.slice(0, visibleLimit) : games;
  const hiddenCount = games.length - visibleLimit;

  // Slim collapsed bar for Paused / Dropped (remains a valid drop target!)
  if (isPausedColumn && isCollapsed) {
    return (
      <div
        ref={setNodeRef}
        onClick={onToggleCollapse}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleCollapse?.();
          }
        }}
        title={`Expand ${label} (${games.length})`}
        className={`relative flex h-8 shrink-0 items-center justify-between overflow-hidden rounded-xl border px-3 cursor-pointer transition-all ${
          highlighted
            ? 'border-[#00F0FF]/60 bg-[#00F0FF]/15 shadow-[0_0_15px_rgba(0,240,255,0.2)]'
            : 'border-white/[0.08] bg-[#120C21]/75 hover:border-[#FF2E97]/40 hover:bg-[#171029]'
        }`}
      >
        <span
          className="absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: accent }}
        />
        <div className="flex items-center gap-2 pl-1">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: accent, boxShadow: `0 0 8px ${accent}` }}
          />
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
            {label}
          </span>
          <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
            {games.length}
          </span>
        </div>

        <button
          type="button"
          aria-label={`Expand ${label}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse?.();
          }}
          className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-white/[0.05] text-slate-300 hover:bg-white/[0.12]"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={`relative flex shrink-0 flex-col overflow-hidden rounded-xl border transition-colors ${
        highlighted
          ? 'border-[#00F0FF]/60 bg-[#00F0FF]/[0.07] ring-1 ring-[#FF2E97]/35'
          : 'border-white/[0.08] bg-[#120C21]/85'
      } ${isPausedColumn ? 'opacity-95' : ''}`}
    >
      {/* Left 3px Vice Neon Accent Bar */}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-[3px] z-10"
        style={{ backgroundColor: accent, boxShadow: `0 0 12px ${accent}88` }}
      />

      {/* Slim Section Header */}
      <header className="flex h-7 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0D0819]/80 px-3 pl-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: accent, boxShadow: `0 0 10px ${accent}` }}
          />
          <h2 className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-100">
            {label}
          </h2>
          <span className="inline-flex h-4 min-w-[18px] items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] px-1.5 text-[10px] font-semibold text-slate-300">
            {games.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className="relative flex items-center"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <ArrowUpDown
              aria-hidden="true"
              className={`pointer-events-none absolute left-1.5 w-2.5 h-2.5 ${
                sortMode !== 'manual' ? 'text-[#00F0FF]' : 'text-slate-500'
              }`}
            />
            <select
              aria-label={`Sort ${label}`}
              title={`Sort ${label}`}
              value={sortMode}
              onChange={(e) => onChangeSortMode(e.target.value as CategorySortMode)}
              className={`h-5 rounded-md border bg-[#120C21] pl-5 pr-1.5 text-[10px] font-medium [color-scheme:dark] focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/50 transition-colors cursor-pointer ${
                sortMode !== 'manual'
                  ? 'border-[#00F0FF]/40 text-[#00F0FF]'
                  : 'border-white/[0.08] text-slate-400 hover:border-white/[0.16] hover:text-slate-200'
              }`}
            >
              {CATEGORY_SORT_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key} className="bg-[#120C21] text-slate-100">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {isPausedColumn && onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Collapse section"
              aria-label="Collapse Paused / Dropped section"
              className="inline-flex h-5 w-5 items-center justify-center rounded-md text-slate-400 hover:bg-white/[0.08] hover:text-white transition-colors"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Items: Vertical List (Hybrid / Lanes) or 3:4 Portrait Grid (Covers) */}
      <div className="flex flex-col gap-1 p-1 sm:p-1.5">
        <SortableContext
          items={visibleGames.map((g) => g.id)}
          strategy={
            layoutMode === 'covers' ? rectSortingStrategy : verticalListSortingStrategy
          }
        >
          {visibleGames.length === 0 ? (
            <div
              className={`flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-center transition-colors ${
                highlighted
                  ? 'border-[#00F0FF]/60 bg-[#00F0FF]/10 text-[#00F0FF]'
                  : 'border-white/[0.08] text-slate-500'
              }`}
            >
              <Inbox className="w-3.5 h-3.5 opacity-70" />
              <p className="text-xs font-medium">
                {highlighted ? `Drop into ${label}` : `No games in ${label} — drag a game here or click + Add Game`}
              </p>
            </div>
          ) : layoutMode === 'covers' ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-2.5 p-1">
              {visibleGames.map((game) => {
                const laneIndex = orderedIdsInStatus.indexOf(game.id);
                const canMoveUp = laneIndex > 0;
                const canMoveDown =
                  laneIndex !== -1 && laneIndex < orderedIdsInStatus.length - 1;
                return (
                  <KanbanGameCard
                    key={game.id}
                    game={game}
                    layoutMode="covers"
                    ratingSystem={ratingSystem}
                    canMoveUp={canMoveUp}
                    canMoveDown={canMoveDown}
                    dragDisabled={dragDisabled}
                    isSelected={selectedGameId === game.id}
                    onSelect={onSelectGame}
                    onPreview={onPreviewGame}
                    onEdit={onEditGame}
                    onToggleSentiment={onToggleSentiment}
                    onSetStarRating={onSetStarRating}
                    onSetScoreRating={onSetScoreRating}
                    onTogglePlatinum={onTogglePlatinum}
                    onMoveStatus={onMoveStatus}
                    onMoveStep={onMoveStep}
                    onDelete={onDeleteGame}
                  />
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-0.5 sm:gap-1">
              {visibleGames.map((game) => {
                const laneIndex = orderedIdsInStatus.indexOf(game.id);
                const canMoveUp = laneIndex > 0;
                const canMoveDown =
                  laneIndex !== -1 && laneIndex < orderedIdsInStatus.length - 1;
                return (
                  <KanbanGameCard
                    key={game.id}
                    game={game}
                    layoutMode={layoutMode}
                    ratingSystem={ratingSystem}
                    canMoveUp={canMoveUp}
                    canMoveDown={canMoveDown}
                    dragDisabled={dragDisabled}
                    isSelected={selectedGameId === game.id}
                    onSelect={onSelectGame}
                    onPreview={onPreviewGame}
                    onEdit={onEditGame}
                    onToggleSentiment={onToggleSentiment}
                    onSetStarRating={onSetStarRating}
                    onSetScoreRating={onSetScoreRating}
                    onTogglePlatinum={onTogglePlatinum}
                    onMoveStatus={onMoveStatus}
                    onMoveStep={onMoveStep}
                    onDelete={onDeleteGame}
                  />
                );
              })}
            </div>
          )}
        </SortableContext>

        {hasOverflow && (
          <button
            type="button"
            aria-expanded={isListExpanded}
            onClick={() => setIsListExpanded((prev) => !prev)}
            className="mt-0.5 flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.03] text-[11px] font-medium text-slate-300 hover:border-[#00F0FF]/45 hover:bg-[#00F0FF]/10 hover:text-[#00F0FF] transition-colors"
          >
            {isListExpanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Show less</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Show {hiddenCount} more</span>
              </>
            )}
          </button>
        )}
      </div>
    </section>
  );
}
