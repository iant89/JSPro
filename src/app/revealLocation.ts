import type { FileId } from "../types/ids";
import { dockFitForReveal } from "../services/layout/dockFit";
import type { CommandContext } from "./commands";
import { layoutActions, notificationActions } from "./appStore";

/**
 * The shared first step of every "go to this place in a file" command (Problems, Statements, Timeline,
 * Debugger). It opens the file's tab and, on the phone layout, makes room so the target line is visible:
 * a full dock closes and a taller-than-half dock drops to half. It never focuses the editor (no keyboard pop-up).
 * Returns false after showing a toast when the file is gone, so a stale entry never jumps somewhere wrong.
 * The editor does the rest (scroll, cursor, highlight) when it consumes the focus request, and toasts if
 * the line itself no longer exists.
 */
export function prepareReveal(ctx: CommandContext, fileId: FileId): boolean {
  const { store, workspace } = ctx;
  if (workspace === undefined) return false;
  if (workspace.files.pathOf(fileId) === undefined || !workspace.tabs.open(fileId)) {
    notificationActions.push(store, "warning", "That file no longer exists, so there is nowhere to go.");
    return false;
  }
  const { ui, layout } = store.getState();
  if (ui.mobileLayout) {
    const viewport = typeof window === "undefined" ? 0 : (window.visualViewport?.height ?? window.innerHeight);
    const fit = viewport > 0 ? dockFitForReveal(layout.dockOpen, layout.dockHeight, viewport) : null;
    if (fit !== null) layoutActions.patch(store, fit);
  }
  return true;
}
