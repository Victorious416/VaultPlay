import type { GameStatus, RatingSystem } from '../../shared/types';

/**
 * Shared layout tokens for desktop Hybrid/List game rows so all status categories
 * align vertically in consistent columns while leaving mobile/Android untouched.
 */
export const DESKTOP_GAME_ROW_LAYOUT = {
  rowBase:
    'group relative grid h-[38px] w-full items-center gap-2 rounded-lg border px-2 transition-colors select-none',
  gridCols: {
    default: 'grid-cols-[minmax(0,1fr)_112px_92px_64px_20px]',
    stars: 'grid-cols-[minmax(0,1fr)_112px_92px_108px_20px]',
  },
  rowStates: {
    overlay:
      'bg-[#231742]/95 border-[#00F0FF] ring-2 ring-[#00F0FF]/55 shadow-[0_14px_32px_rgba(0,240,255,0.28)] scale-[1.015] cursor-grabbing',
    dragging: 'opacity-30 border-dashed border-[#00F0FF]/55 bg-[#140D24]/55',
    selected:
      'bg-gradient-to-r from-[#FF2E97]/20 via-[#1E1436] to-[#00F0FF]/15 border-[#00F0FF]/60 ring-1 ring-[#00F0FF]/25 shadow-[0_0_16px_rgba(0,240,255,0.12)] cursor-pointer',
    idle:
      'bg-[#171029]/85 border-white/[0.06] hover:border-[#FF2E97]/45 hover:bg-[#1E1535] cursor-pointer',
  },
  columns: {
    title: 'flex min-w-0 items-center gap-2.5',
    dragGrip:
      'flex shrink-0 items-center text-slate-600 group-hover:text-slate-400 cursor-grab active:cursor-grabbing',
    coverThumb:
      'relative w-[22px] shrink-0 rounded-[4px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#00F0FF] cursor-pointer transition-transform',
    coverThumbOverlay:
      'ring-2 ring-[#00F0FF] scale-105 shadow-[0_0_12px_rgba(0,240,255,0.55)]',
    titleText: 'min-w-0 truncate text-[13px] font-medium leading-tight',
    noteIcon: 'inline-flex shrink-0 items-center text-slate-500 group-hover:text-[#00F0FF]/80',
    releaseDate: 'flex w-[112px] items-center justify-center',
    upcomingDatePill:
      'inline-flex max-w-full items-center justify-center gap-1 rounded-md border border-[#FF9F43]/40 bg-[#FF9F43]/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#FFC078] whitespace-nowrap',
    releaseDateText:
      'truncate text-center text-[11px] text-slate-400 tabular-nums whitespace-nowrap',
    platforms: 'flex w-[92px] items-center justify-end gap-1.5 overflow-hidden',
    platinumToggleBase:
      'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[13px] leading-none transition-all',
    platinumToggleActive:
      'border-[#FF9F43]/60 bg-gradient-to-r from-[#FF9F43]/25 to-[#00F0FF]/15 shadow-[0_0_10px_rgba(255,159,67,0.3)]',
    platinumToggleIdle:
      'border-transparent opacity-35 grayscale hover:opacity-100 hover:grayscale-0 hover:border-[#FF9F43]/40 hover:bg-[#FF9F43]/10',
    rating: 'flex items-center justify-center',
    menu: 'flex w-5 items-center justify-end',
    menuOverlaySpacer: 'h-5 w-5',
  },
} as const;

export function getDesktopGameRowGridClass(ratingSystem: RatingSystem): string {
  return ratingSystem === 'stars'
    ? DESKTOP_GAME_ROW_LAYOUT.gridCols.stars
    : DESKTOP_GAME_ROW_LAYOUT.gridCols.default;
}

export function getDesktopGameRowStateClass(opts: {
  isOverlay: boolean;
  isDragging: boolean;
  isSelected: boolean;
}): string {
  if (opts.isOverlay) return DESKTOP_GAME_ROW_LAYOUT.rowStates.overlay;
  if (opts.isDragging) return DESKTOP_GAME_ROW_LAYOUT.rowStates.dragging;
  if (opts.isSelected) return DESKTOP_GAME_ROW_LAYOUT.rowStates.selected;
  return DESKTOP_GAME_ROW_LAYOUT.rowStates.idle;
}

export function getDesktopPlatformClusterClass(platformCount: number): string {
  return `inline-flex items-center justify-end ${platformCount >= 4 ? 'gap-1' : 'gap-1.5'}`;
}

/**
 * Only Completed rows render the Platinum / 100% trophy toggle; non-completed rows
 * omit it entirely (no invisible spacer) so platform icons sit snugly against ratings.
 */
export function shouldShowDesktopPlatinumToggle(status: GameStatus): boolean {
  return status === 'completed';
}

/**
 * Slices a collapsed category list to `visibleLimit` while keeping an actively
 * dragged item mounted so cross-column transfers don't collapse or shift height.
 */
export function resolveColumnVisibleGames<T extends { id: string }>(
  games: readonly T[],
  visibleLimit: number,
  isListExpanded: boolean,
  activeDragId: string | null = null
): readonly T[] {
  if (games.length <= visibleLimit || isListExpanded) {
    return games;
  }
  const sliced = games.slice(0, visibleLimit);
  if (!activeDragId || sliced.some((g) => g.id === activeDragId)) {
    return sliced;
  }
  const activeGame = games.find((g) => g.id === activeDragId);
  if (!activeGame) {
    return sliced;
  }
  return [...games.slice(0, Math.max(0, visibleLimit - 1)), activeGame];
}

/**
 * Determines whether dropping `activeId` onto `overId` inside the same column
 * should insert after `overId`, matching `@dnd-kit/sortable`'s `arrayMove` parity.
 */
export function shouldInsertAfterOnSameColumnDrop(
  orderedColumnIds: readonly string[],
  activeId: string,
  overId: string,
  fallbackBelow: boolean
): boolean {
  const oldIndex = orderedColumnIds.indexOf(activeId);
  const newIndex = orderedColumnIds.indexOf(overId);
  if (oldIndex !== -1 && newIndex !== -1) {
    return oldIndex < newIndex;
  }
  return fallbackBelow;
}
