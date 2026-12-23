import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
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
import { useCallback, useMemo, useState } from 'react';
import {
  GAME_STATUSES,
  type CategorySortMode,
  type GameItem,
  type GameStatus,
  type Sentiment,
} from '../../shared/types';
import { moveOrReorderGames, sortGamesForCategory } from '../hooks/useLibrary';
import { KanbanColumn } from './KanbanColumn';
import { KanbanGameCard } from './KanbanGameCard';

const STATUS_KEYS = new Set<string>(GAME_STATUSES.map((s) => s.key));

interface KanbanBoardProps {
  allGames: GameItem[];
  filteredIds: Set<string>;
  selectedGameId: string | null;
  categorySorts?: Partial<Record<GameStatus, CategorySortMode>>;
  pausedColumnCollapsed: boolean;
  onChangeCategorySort: (status: GameStatus, mode: CategorySortMode) => void;
  onTogglePausedCollapsed: () => void;
  onCommitReorder: (nextGames: GameItem[]) => void;
  onSelectGame: (game: GameItem) => void;
  onEditGame: (game: GameItem) => void;
  onToggleSentiment: (gameId: string, sentiment: Exclude<Sentiment, null>) => void;
  onTogglePlatinum: (gameId: string) => void;
  onMoveStatus: (gameId: string, status: GameStatus) => void;
  onMoveBoundary: (gameId: string, boundary: 'top' | 'bottom') => void;
  onDeleteGame: (gameId: string) => void;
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
  categorySorts,
  pausedColumnCollapsed,
  onChangeCategorySort,
  onTogglePausedCollapsed,
  onCommitReorder,
  onSelectGame,
  onEditGame,
  onToggleSentiment,
  onTogglePlatinum,
  onMoveStatus,
  onMoveBoundary,
  onDeleteGame,
}: KanbanBoardProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragStartStatus, setDragStartStatus] = useState<GameStatus | null>(null);
  const [draftGames, setDraftGames] = useState<GameItem[] | null>(null);
  const [activeOverStatus, setActiveOverStatus] = useState<GameStatus | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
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

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={customCollisionDetection}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div className="shrink-0 min-w-0 flex flex-col gap-1.5 pb-1">
        {GAME_STATUSES.map((statusMeta) => {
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
              totalCountInStatus={allInColumn.length}
              selectedGameId={selectedGameId}
              sortMode={sortMode}
              isPausedColumn={isPaused}
              isCollapsed={isPaused && pausedColumnCollapsed}
              isActiveDropTarget={activeId !== null && activeOverStatus === statusMeta.key}
              onChangeSortMode={(mode) => onChangeCategorySort(statusMeta.key, mode)}
              onToggleCollapse={isPaused ? onTogglePausedCollapsed : undefined}
              onSelectGame={onSelectGame}
              onEditGame={onEditGame}
              onToggleSentiment={onToggleSentiment}
              onTogglePlatinum={onTogglePlatinum}
              onMoveStatus={onMoveStatus}
              onMoveBoundary={onMoveBoundary}
              onDeleteGame={onDeleteGame}
            />
          );
        })}
      </div>

      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
        {activeGame ? (
          <div className="w-[min(740px,88vw)]">
            <KanbanGameCard
              game={activeGame}
              canReorderBoundary={false}
              isOverlay
              onSelect={() => {}}
              onToggleSentiment={() => {}}
              onMoveStatus={() => {}}
              onMoveBoundary={() => {}}
              onDelete={() => {}}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
