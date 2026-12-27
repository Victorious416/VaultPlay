import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  closestCorners,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { shouldInsertAfterOnSameColumnDrop } from '../utils/gameRowLayout';
import {
  MOBILE_TOUCH_DRAG_ACTIVATION,
  POST_GESTURE_CLICK_SUPPRESS_MS,
} from '../utils/longPress';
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
  onDeleteGame: (gameId: string) => void;
  onOpenSettings?: () => void;
  onOpenAddModal?: () => void;
}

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
  onDeleteGame,
  onOpenSettings,
  onOpenAddModal,
}: KanbanBoardProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragStartStatus, setDragStartStatus] = useState<GameStatus | null>(null);
  const [draftGames, setDraftGames] = useState<GameItem[] | null>(null);
  const [activeOverStatus, setActiveOverStatus] = useState<GameStatus | null>(null);
  const isDraggingRef = useRef(false);
  const suppressClickUntilRef = useRef(0);
  const [isMobileView, setIsMobileView] = useState<boolean>(() => {
    if (isNativeCapacitorApp()) return true;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 639px)').matches;
  });

  useEffect(() => {
    if (isNativeCapacitorApp()) {
      setIsMobileView(true);
      return;
    }
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const handleChange = () => setIsMobileView(mq.matches);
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
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: MOBILE_TOUCH_DRAG_ACTIVATION.delay,
        tolerance: MOBILE_TOUCH_DRAG_ACTIVATION.tolerance,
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

  // Scope collisions to card items inside the hovered column so passing over 2px row gaps
  // never falls back to the parent column droppable and causes bottom-of-list flicker.
  const collisionDetection: CollisionDetection = useCallback(
    (args) => {
      const pointerHits = pointerWithin(args);
      const primaryHits =
        pointerHits.length > 0
          ? pointerHits
          : (() => {
              const rectHits = rectIntersection(args);
              return rectHits.length > 0 ? rectHits : closestCorners(args);
            })();

      const firstHitId = primaryHits[0]?.id;
      const target = resolveTarget(workingGames, firstHitId);
      if (!target) {
        return primaryHits;
      }

      if (target.status === 'paused_dropped' && pausedColumnCollapsed) {
        return [{ id: target.status }];
      }

      const gameById = new Map(workingGames.map((g) => [g.id, g]));
      const columnCardContainers = args.droppableContainers.filter((container) => {
        const cid = String(container.id);
        if (STATUS_KEYS.has(cid)) return false;
        const g = gameById.get(cid);
        return Boolean(g && g.status === target.status && filteredIds.has(g.id));
      });

      if (columnCardContainers.length === 0) {
        return [{ id: target.status }];
      }

      return closestCenter({
        ...args,
        droppableContainers: columnCardContainers,
      });
    },
    [workingGames, filteredIds, pausedColumnCollapsed, resolveTarget]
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

    isDraggingRef.current = true;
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

      setActiveOverStatus((prevStatus) =>
        prevStatus === target.status ? prevStatus : target.status
      );

      const dragged = source.find((g) => g.id === activeKey);
      if (!dragged) return source;

      // Let SortableContext displace same-column siblings purely via CSS translate3d
      // without mutating draftGames on every touchmove (eliminates midpoint oscillation).
      if (dragged.status === target.status) {
        return source;
      }

      const activeRect = active.rect.current.translated;
      const overRect = event.over?.rect;
      const isBelowOver =
        Boolean(activeRect && overRect) &&
        activeRect!.top + activeRect!.height / 2 >
          overRect!.top + overRect!.height / 2;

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
        const effectiveTargetSort =
          dragStartStatus === target.status
            ? 'manual'
            : categorySorts?.[target.status] ?? 'manual';
        const orderedInTarget = sortGamesForCategory(
          finalGames.filter((g) => g.status === target.status),
          effectiveTargetSort
        ).map((g) => g.id);

        const activeRect = active.rect.current.translated;
        const overRect = over.rect;
        const fallbackBelow =
          Boolean(activeRect && overRect) &&
          activeRect!.top + activeRect!.height / 2 >
            overRect.top + overRect.height / 2;

        if (target.overGameId && target.overGameId !== activeKey) {
          const insertAfter = shouldInsertAfterOnSameColumnDrop(
            orderedInTarget,
            activeKey,
            target.overGameId,
            fallbackBelow
          );
          finalGames = moveOrReorderGames(
            finalGames,
            activeKey,
            target.status,
            target.overGameId,
            insertAfter
          );
        } else if (target.overGameId === null) {
          finalGames = moveOrReorderGames(
            finalGames,
            activeKey,
            target.status,
            null,
            false
          );
        }

        if (
          dragStartStatus &&
          target.status === dragStartStatus &&
          (categorySorts?.[target.status] ?? 'manual') !== 'manual'
        ) {
          onChangeCategorySort(target.status, 'manual');
        }
      }
    }

    isDraggingRef.current = false;
    suppressClickUntilRef.current = Date.now() + POST_GESTURE_CLICK_SUPPRESS_MS;
    setActiveId(null);
    setDragStartStatus(null);
    setDraftGames(null);
    setActiveOverStatus(null);
    onCommitReorder(finalGames);
  };

  const handleDragCancel = () => {
    isDraggingRef.current = false;
    suppressClickUntilRef.current = Date.now() + POST_GESTURE_CLICK_SUPPRESS_MS;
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
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div
        onClickCapture={(e) => {
          if (isDraggingRef.current || Date.now() < suppressClickUntilRef.current) {
            suppressClickUntilRef.current = 0;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className="shrink-0 min-w-0 flex flex-col gap-1.5 pb-1"
      >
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
                layoutMode={layoutMode}
                ratingSystem={ratingSystem}
                isMobileView={isMobileView}
                selectedGameId={selectedGameId}
                sortMode={sortMode}
                isPausedColumn={isPaused}
                isCollapsed={isPaused && pausedColumnCollapsed}
                isActiveDropTarget={activeId !== null && activeOverStatus === statusMeta.key}
                activeDragId={activeId}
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
                onDeleteGame={onDeleteGame}
              />
            );
          })
        )}
      </div>

      <DragOverlay
        adjustScale={false}
        dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}
      >
        {activeGame ? (
          <div className="h-full w-full">
            <KanbanGameCard
              game={activeGame}
              layoutMode={layoutMode}
              ratingSystem={ratingSystem}
              isMobileView={isMobileView}
              isOverlay
              onSelect={() => {}}
              onToggleSentiment={() => {}}
              onMoveStatus={() => {}}
              onDelete={() => {}}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
