export const ROW_LONG_PRESS_MS = 475;
export const ROW_LONG_PRESS_MOVE_TOLERANCE_PX = 9;
export const MOBILE_TOUCH_DRAG_ACTIVATION = {
  delay: 220,
  tolerance: 8,
} as const;
export const POST_GESTURE_CLICK_SUPPRESS_MS = 250;
export const TOUCH_CONTEXT_MENU_GUARD_MS = 1500;

/**
 * Returns true when touch movement exceeds the allowed jitter radius during a long-press,
 * cancelling the hold timer so scrolling or dragging proceeds cleanly.
 */
export function hasExceededLongPressMoveTolerance(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  tolerancePx = ROW_LONG_PRESS_MOVE_TOLERANCE_PX
): boolean {
  if (
    !Number.isFinite(startX) ||
    !Number.isFinite(startY) ||
    !Number.isFinite(currentX) ||
    !Number.isFinite(currentY)
  ) {
    return true;
  }
  return Math.hypot(currentX - startX, currentY - startY) > tolerancePx;
}
