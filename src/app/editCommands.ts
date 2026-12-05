import { redo, redoDepth, selectAll, undo, undoDepth } from "@codemirror/commands";
import { foldable, foldCode, foldedRanges, unfoldCode } from "@codemirror/language";
import { closeSearchPanel, openSearchPanel, searchPanelOpen } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { getEditorSession } from "../components/Editor/editorSessionRegistry";
import type { CommandRegistry } from "./commands";
import { isApplePlatform } from "../utils/shortcuts";

function activeView(): EditorView | null {
  const session = getEditorSession();
  return session !== null && session.activeFileId !== null ? session.view : null;
}

/** Text inputs outside the editor (settings, rename) keep their native undo/select-all. */
function foreignTextFieldFocused(view: EditorView): boolean {
  const el = document.activeElement;
  if (el === null || view.dom.contains(el)) return false;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

function whenEditor(extra?: (view: EditorView) => boolean): () => boolean {
  return () => {
    const view = activeView();
    return view !== null && !foreignTextFieldFocused(view) && (extra?.(view) ?? true);
  };
}

function withView(action: (view: EditorView) => void): () => void {
  return () => {
    const view = activeView();
    if (view === null) return;
    action(view);
  };
}

/**
 * Focuses a search panel field. Menus and drawers restore focus to their trigger after a
 * command runs, so it is applied again on the next frame to win that race.
 */
function focusSearchField(view: EditorView, name: "search" | "replace"): void {
  const focus = () => {
    const field = view.dom.querySelector<HTMLInputElement>(`.cm-panel.cm-search input[name=${name}]`);
    field?.focus();
    field?.select();
  };
  focus();
  requestAnimationFrame(focus);
}

/** True when a folded range starts on this line, so Unfold has something to reveal. */
function lineHasFold(view: EditorView, from: number, to: number): boolean {
  let folded = false;
  foldedRanges(view.state).between(from, to, () => {
    folded = true;
    return false;
  });
  return folded;
}

/** Edit menu commands that act on the shared editor view. Menus, mobile drawer and shortcuts all use these ids. */
export function registerEditCommands(registry: CommandRegistry): void {
  registry.register({
    id: "edit.undo",
    title: "Undo",
    category: "Edit",
    shortcut: "Mod+Z",
    when: whenEditor((v) => undoDepth(v.state) > 0),
    run: withView((v) => {
      undo(v);
      v.focus();
    }),
  });
  registry.register({
    id: "edit.redo",
    title: "Redo",
    category: "Edit",
    shortcut: "Mod+Shift+Z",
    when: whenEditor((v) => redoDepth(v.state) > 0),
    run: withView((v) => {
      redo(v);
      v.focus();
    }),
  });
  registry.register({
    id: "edit.find",
    title: "Find",
    category: "Edit",
    shortcut: "Mod+F",
    when: whenEditor(),
    run: withView((v) => {
      openSearchPanel(v);
      focusSearchField(v, "search");
    }),
  });
  registry.register({
    id: "edit.replace",
    title: "Find and Replace",
    category: "Edit",
    // Cmd+H is reserved by macOS (Hide), so Apple platforms use Cmd+Option+F instead.
    shortcut: isApplePlatform() ? "Mod+Alt+F" : "Mod+H",
    when: whenEditor(),
    run: withView((v) => {
      if (!searchPanelOpen(v.state)) openSearchPanel(v);
      focusSearchField(v, "replace");
    }),
  });
  registry.register({
    id: "edit.selectAll",
    title: "Select All",
    category: "Edit",
    shortcut: "Mod+A",
    when: whenEditor(),
    run: withView((v) => {
      selectAll(v);
      v.focus();
    }),
  });
  registry.register({
    id: "edit.foldAtCursor",
    title: "Fold at Cursor",
    category: "Edit",
    when: whenEditor((v) => {
      const line = v.state.doc.lineAt(v.state.selection.main.head);
      return foldable(v.state, line.from, line.to) !== null && !lineHasFold(v, line.from, line.to);
    }),
    run: withView((v) => {
      foldCode(v);
      v.focus();
    }),
  });
  registry.register({
    id: "edit.unfoldAtCursor",
    title: "Unfold at Cursor",
    category: "Edit",
    when: whenEditor((v) => {
      const line = v.state.doc.lineAt(v.state.selection.main.head);
      return lineHasFold(v, line.from, line.to);
    }),
    run: withView((v) => {
      unfoldCode(v);
      v.focus();
    }),
  });
  registry.register({
    id: "edit.closeFind",
    title: "Close Find",
    category: "Edit",
    when: whenEditor((v) => searchPanelOpen(v.state)),
    run: withView((v) => {
      closeSearchPanel(v);
    }),
  });
}
