import {
  cursorCharLeft,
  cursorCharRight,
  cursorLineBoundaryBackward,
  cursorLineBoundaryForward,
  cursorLineDown,
  cursorLineUp,
  cursorPageDown,
  cursorPageUp,
  deleteCharForward,
} from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";

export type NavKeyId = "left" | "right" | "up" | "down" | "delete" | "home" | "end" | "pageUp" | "pageDown";

const NAV_ACTIONS: Record<NavKeyId, (view: EditorView) => boolean> = {
  left: cursorCharLeft,
  right: cursorCharRight,
  up: cursorLineUp,
  down: cursorLineDown,
  delete: deleteCharForward,
  home: cursorLineBoundaryBackward,
  end: cursorLineBoundaryForward,
  pageUp: cursorPageUp,
  pageDown: cursorPageDown,
};

/** Runs a navigation/delete key against the editor (the same commands the hardware keys use). */
export function runNavKey(view: EditorView, key: NavKeyId): boolean {
  NAV_ACTIONS[key](view);
  return true;
}
