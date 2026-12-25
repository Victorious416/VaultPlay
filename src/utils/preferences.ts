import {
  GAME_STATUSES,
  type GameItem,
  type GameStatus,
  type RatingSystem,
} from '../../shared/types';
import { isNativeCapacitorApp } from '../api/client';

export const MIN_UI_ZOOM = 70;
export const MAX_UI_ZOOM = 150;
export const UI_ZOOM_STEP = 10;
export const DEFAULT_UI_ZOOM = 100;

export type NumericRatingFilter =
  | 'all'
  | 'rated'
  | 'unrated'
  | '5'
  | '4plus'
  | '3plus'
  | '9plus'
  | '8plus'
  | '7plus';

export interface VaultPlayDesktopBridge {
  isElectron: boolean;
  setZoomFactor: (factor: number) => void;
  getZoomFactor: () => number;
}

declare global {
  interface Window {
    vaultplayDesktop?: VaultPlayDesktopBridge;
  }
}

export function clampUiZoomPercent(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_UI_ZOOM;
  const snapped = Math.round(value / UI_ZOOM_STEP) * UI_ZOOM_STEP;
  return Math.min(MAX_UI_ZOOM, Math.max(MIN_UI_ZOOM, snapped));
}

export function stepUiZoomPercent(current: number, deltaSteps: -1 | 1): number {
  return clampUiZoomPercent(current + deltaSteps * UI_ZOOM_STEP);
}

/**
 * Applies desktop UI zoom via Electron's `webFrame.setZoomFactor` when running in Electron,
 * or falls back to CSS `zoom` on wide web viewports. Always stays at 100% on mobile/Android.
 */
export function applyDesktopUiZoom(
  percent: number,
  isDesktopViewport: boolean
): { cssZoomFactor: number } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { cssZoomFactor: 1 };
  }

  const clamped = clampUiZoomPercent(percent);
  const factor = clamped / 100;
  const shouldZoom = !isNativeCapacitorApp() && isDesktopViewport;

  if (window.vaultplayDesktop?.setZoomFactor) {
    window.vaultplayDesktop.setZoomFactor(shouldZoom ? factor : 1);
    document.documentElement.style.zoom = '';
    return { cssZoomFactor: 1 };
  }

  if (shouldZoom && clamped !== DEFAULT_UI_ZOOM) {
    document.documentElement.style.zoom = String(factor);
    return { cssZoomFactor: factor };
  }

  document.documentElement.style.zoom = '';
  return { cssZoomFactor: 1 };
}

/**
 * Returns the ordered list of category statuses to display after applying
 * explicit Show/Hide toggles and optional auto-hiding of empty categories.
 * Keeps all non-hidden categories visible while dragging so drops remain possible.
 */
export function getVisibleCategoryStatuses(params: {
  hiddenCategories?: GameStatus[];
  autoHideEmptyCategories?: boolean;
  countsByStatus: Record<GameStatus, number>;
  isDragging?: boolean;
}): GameStatus[] {
  const hiddenSet = new Set<GameStatus>(params.hiddenCategories ?? []);
  return GAME_STATUSES.map((s) => s.key).filter((status) => {
    if (hiddenSet.has(status)) return false;
    if (params.autoHideEmptyCategories && !params.isDragging) {
      return (params.countsByStatus[status] ?? 0) > 0;
    }
    return true;
  });
}

/**
 * Checks whether a game passes the active numeric rating filter for `stars` or `ten_point` mode.
 */
export function matchesNumericRatingFilter(
  game: GameItem,
  ratingSystem: RatingSystem,
  filter: NumericRatingFilter
): boolean {
  if (filter === 'all' || ratingSystem === 'reactions') return true;

  const value = ratingSystem === 'stars' ? game.starRating : game.scoreRating;
  const hasValue = typeof value === 'number' && Number.isFinite(value);

  if (filter === 'rated') return hasValue;
  if (filter === 'unrated') return !hasValue;
  if (!hasValue) return false;

  switch (filter) {
    case '5':
      return value === 5;
    case '4plus':
      return value >= 4;
    case '3plus':
      return value >= 3;
    case '9plus':
      return value >= 9;
    case '8plus':
      return value >= 8;
    case '7plus':
      return value >= 7;
    default:
      return true;
  }
}

export function getScoreRatingBadgeClass(score: number): string {
  if (score >= 9) {
    return 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200';
  }
  if (score >= 7) {
    return 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#9CF7FF]';
  }
  if (score >= 5) {
    return 'border-[#FF9F43]/50 bg-[#FF9F43]/15 text-[#FFD8A8]';
  }
  return 'border-rose-400/50 bg-rose-500/20 text-rose-200';
}
