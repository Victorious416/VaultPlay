import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  closestCorners,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  GAME_STATUSES,
  type CategorySortMode,
  type GameItem,
  type GameStatus,
  type LayoutMode,
  type RatingSystem,
  type Sentiment,
} from '../../shared/types';
import { isNativeCapacitorApp } from '../api/client';
import { moveOrReorderGames, sortGamesForCategory } from '../hooks/useLibrary';
import { getVisibleCategoryStatuses } from '../utils/preferences';
import { KanbanColumn } from './KanbanColumn';
import { KanbanGameCard } from './KanbanGameCard';

const STATUS_KEYS = new Set<string>(GAME_STATUSES.map((s) => s.key));

interface KanbanBoardProps {
  allGames: GameItem[];
  filteredIds: Set<string>;
  selectedGameId: string | null;
  layoutMode?: LayoutMode;
  ratingSystem?: RatingSystem;
  hiddenCategories?: GameStatus[];
  autoHideEmptyCategories?: boolean;
  categorySorts?: Partial<Record<GameStatus, CategorySortMode>>;
  pausedColumnCollapsed: boolean;
  onChangeCategorySort: (status: GameStatus, mode: CategorySortMode) => void;
  onTogglePausedCollapsed: () => void;
  onCommitReorder: (nextGames: GameItem[]) => void;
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
  onOpenSettings?: () => void;
  onOpenAddModal?: () => void;
}

const customCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) {
    return pointerCollisions;
  }
  return closestCorners(args);
};

export function KanbanBoard({
  allGames,
  filteredIds,
  selectedGameId,
  layoutMode = 'hybrid',
  ratingSystem = 'reactions',
  hiddenCategories = [],
  autoHideEmptyCategories = false,
  categorySorts,
  pausedColumnCollapsed,
  onChangeCategorySort,
  onTogglePausedCollapsed,
  onCommitReorder,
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
  onOpenSettings,
  onOpenAddModal,
}: KanbanBoardProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragStartStatus, setDragStartStatus] = useState<GameStatus | null>(null);
  const [draftGames, setDraftGames] = useState<GameItem[] | null>(null);
  const [activeOverStatus, setActiveOverStatus] = useState<GameStatus | null>(null);
  const [isMobileDragDisabled, setIsMobileDragDisabled] = useState<boolean>(() => {
    if (isNativeCapacitorApp()) return true;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 639px)').matches;
  });

  useEffect(() => {
    if (isNativeCapacitorApp()) {
      setIsMobileDragDisabled(true);
      return;
    }
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const handleChange = () => setIsMobileDragDisabled(mq.matches);
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const workingGames = draftGames ?? allGames;

  const activeGame = useMemo(
    () => (activeId ? workingGames.find((g) => g.id === activeId) ?? null : null),
    [activeId, workingGames]
  );

  const resolveTarget = useCallback(
    (
      games: GameItem[],
      overId: string | number | null | undefined
    ): { status: GameStatus; overGameId: string | null } | null => {
      if (overId === null || overId === undefined) return null;
      const overStr = String(overId);
      if (STATUS_KEYS.has(overStr)) {
        return { status: overStr as GameStatus, overGameId: null };
      }
      const overGame = games.find((g) => g.id === overStr);
      if (overGame) {
        return { status: overGame.status, overGameId: overGame.id };
      }
      return null;
    },
    []
  );

  const handleDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    const current = allGames.find((g) => g.id === id);
    const startStatus = current?.status ?? null;
    const activeSort = startStatus ? categorySorts?.[startStatus] ?? 'manual' : 'manual';

    // Snapshot the currently displayed order so dragging within an auto-sorted group behaves intuitively
    let snapshot = allGames;
    if (startStatus && activeSort !== 'manual') {
      const sortedBucket = sortGamesForCategory(
        allGames.filter((g) => g.status === startStatus),
        activeSort
      ).map((g, idx) => ({ ...g, order: idx }));
      snapshot = [
        ...allGames.filter((g) => g.status !== startStatus),
        ...sortedBucket,
      ];
    }

    setActiveId(id);
    setDragStartStatus(startStatus);
    setDraftGames(snapshot);
    setActiveOverStatus(startStatus);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) return;

    const activeKey = String(active.id);
    setDraftGames((prev) => {
      const source = prev ?? allGames;
      const target = resolveTarget(source, over.id);
      if (!target) return source;

      setActiveOverStatus(target.status);

      const dragged = source.find((g) => g.id === activeKey);
      if (!dragged) return source;

      // Vertical midpoint check for dragging rows up or down
      const isBelowOver =
        Boolean(event.over?.rect) &&
        Boolean(active.rect.current.translated) &&
        active.rect.current.translated!.top >
          event.over!.rect.top + event.over!.rect.height / 2;

      return moveOrReorderGames(
        source,
        activeKey,
        target.status,
        target.overGameId,
        isBelowOver
      );
    });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    const activeKey = String(active.id);
    let finalGames = draftGames ?? allGames;

    if (over) {
      const target = resolveTarget(finalGames, over.id);
      if (target) {
        const isBelowOver =
          Boolean(over.rect) &&
          Boolean(active.rect.current.translated) &&
          active.rect.current.translated!.top > over.rect.top + over.rect.height / 2;
        finalGames = moveOrReorderGames(
          finalGames,
          activeKey,
          target.status,
          target.overGameId,
          isBelowOver
        );

        if (
          dragStartStatus &&
          target.status === dragStartStatus &&
          (categorySorts?.[target.status] ?? 'manual') !== 'manual'
        ) {
          onChangeCategorySort(target.status, 'manual');
        }
      }
    }

    setActiveId(null);
    setDragStartStatus(null);
    setDraftGames(null);
    setActiveOverStatus(null);
    onCommitReorder(finalGames);
  };

  const handleDragCancel = () => {
    setActiveId(null);
    setDragStartStatus(null);
    setDraftGames(null);
    setActiveOverStatus(null);
  };

  const countsByStatus = useMemo(() => {
    const counts: Record<GameStatus, number> = {
      now_playing: 0,
      in_queue: 0,
      upcoming: 0,
      completed: 0,
      paused_dropped: 0,
    };
    for (const game of workingGames) {
      if (filteredIds.has(game.id)) {
        counts[game.status] = (counts[game.status] ?? 0) + 1;
      }
    }
    return counts;
  }, [workingGames, filteredIds]);

  const visibleStatusKeys = useMemo(
    () =>
      new Set(
        getVisibleCategoryStatuses({
          hiddenCategories,
          autoHideEmptyCategories,
          countsByStatus,
          isDragging: activeId !== null,
        })
      ),
    [hiddenCategories, autoHideEmptyCategories, countsByStatus, activeId]
  );

  const visibleStatuses = GAME_STATUSES.filter((s) => visibleStatusKeys.has(s.key));

  return (
    <DndContext
      sensors={isMobileDragDisabled ? [] : sensors}
      collisionDetection={customCollisionDetection}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div className="shrink-0 min-w-0 flex flex-col gap-1.5 pb-1">
        {visibleStatuses.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/[0.12] bg-[#120C21]/75 px-5 py-10 text-center">
            <p className="text-sm font-semibold text-slate-200">
              No visible categories right now
            </p>
            <p className="max-w-sm text-xs text-slate-400">
              {hiddenCategories.length === GAME_STATUSES.length
                ? 'All categories are currently hidden in Settings.'
                : 'No games match the current filters or auto-hide empty categories is enabled.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="rounded-lg border border-[#00F0FF]/40 bg-[#00F0FF]/15 px-3 py-1.5 text-xs font-semibold text-[#9CF7FF] hover:bg-[#00F0FF]/25 transition-colors"
                >
                  Open Settings
                </button>
              )}
              {onOpenAddModal && (
                <button
                  type="button"
                  onClick={onOpenAddModal}
                  className="rounded-lg bg-gradient-to-r from-[#FF2E97] to-[#FF9F43] px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110 transition-all"
                >
                  + Add Game
                </button>
              )}
            </div>
          </div>
        ) : (
          visibleStatuses.map((statusMeta) => {
            const sortMode = categorySorts?.[statusMeta.key] ?? 'manual';
            const effectiveSort =
              activeId !== null && dragStartStatus === statusMeta.key ? 'manual' : sortMode;
            const allInColumn = sortGamesForCategory(
              workingGames.filter((g) => g.status === statusMeta.key),
              effectiveSort
            );
            const visibleInColumn = allInColumn.filter((g) => filteredIds.has(g.id));
            const isPaused = statusMeta.key === 'paused_dropped';

            return (
              <KanbanColumn
                key={statusMeta.key}
                status={statusMeta.key}
                label={statusMeta.label}
                accent={statusMeta.accent}
                games={visibleInColumn}
                orderedIdsInStatus={allInColumn.map((g) => g.id)}
                layoutMode={layoutMode}
                ratingSystem={ratingSystem}
                dragDisabled={isMobileDragDisabled}
                selectedGameId={selectedGameId}
                sortMode={sortMode}
                isPausedColumn={isPaused}
                isCollapsed={isPaused && pausedColumnCollapsed}
                isActiveDropTarget={activeId !== null && activeOverStatus === statusMeta.key}
                onChangeSortMode={(mode) => onChangeCategorySort(statusMeta.key, mode)}
                onToggleCollapse={isPaused ? onTogglePausedCollapsed : undefined}
                onSelectGame={onSelectGame}
                onPreviewGame={onPreviewGame}
                onEditGame={onEditGame}
                onToggleSentiment={onToggleSentiment}
                onSetStarRating={onSetStarRating}
                onSetScoreRating={onSetScoreRating}
                onTogglePlatinum={onTogglePlatinum}
                onMoveStatus={onMoveStatus}
                onMoveStep={onMoveStep}
                onDeleteGame={onDeleteGame}
              />
            );
          })
        )}
      </div>

      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {activeGame ? (
          <div className={layoutMode === 'covers' ? 'w-[140px]' : 'w-[min(740px,88vw)]'}>
            <KanbanGameCard
              game={activeGame}
              layoutMode={layoutMode}
              ratingSystem={ratingSystem}
              canMoveUp={false}
              canMoveDown={false}
              isOverlay
              onSelect={() => {}}
              onToggleSentiment={() => {}}
              onMoveStatus={() => {}}
              onMoveStep={() => {}}
              onDelete={() => {}}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
