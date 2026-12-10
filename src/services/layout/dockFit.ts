export const DOCK_MIN_HEIGHT = 120;
export const DOCK_MAX_FRACTION = 0.7;
/** Height of the always-visible tab bar. */
export const DOCK_BAR_HEIGHT = 44;
/** On phones a reveal leaves the dock at most this fraction of the viewport, so the target line stays visible. */
export const DOCK_REVEAL_FRACTION = 0.5;

export function clampDockHeight(height: number, availableHeight: number): number {
  const max = Math.max(DOCK_MIN_HEIGHT, Math.floor(availableHeight * DOCK_MAX_FRACTION));
  return Math.min(max, Math.max(DOCK_MIN_HEIGHT, Math.round(height)));
}

export type DockRevealFit = { dockOpen: false } | { dockHeight: number } | null;

/**
 * What to change so that a revealed editor line is not hidden behind the dock (mobile only).
 * A full dock (at its maximum) is closed, a taller-than-half dock drops to half, anything else is left alone.
 */
export function dockFitForReveal(open: boolean, storedHeight: number, viewportHeight: number): DockRevealFit {
  if (!open) return null;
  const height = clampDockHeight(storedHeight, viewportHeight);
  const max = Math.max(DOCK_MIN_HEIGHT, Math.floor(viewportHeight * DOCK_MAX_FRACTION));
  if (height >= max) return { dockOpen: false };
  const half = Math.max(DOCK_MIN_HEIGHT, Math.floor(viewportHeight * DOCK_REVEAL_FRACTION));
  return height > half ? { dockHeight: half } : null;
}
