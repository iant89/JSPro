import type { EditorView } from "@codemirror/view";
import type { EditorSession } from "../components/Editor/EditorSession";
import { getEditorSession } from "../components/Editor/editorSessionRegistry";
import type { CommandRegistry } from "./commands";
import { isApplePlatform } from "../utils/shortcuts";
import { notificationActions } from "./appStore";

function activeSession(): EditorSession | null {
  const session = getEditorSession();
  return session !== null && session.activeFileId !== null ? session : null;
}

/** Text inputs outside the editor (settings, rename) keep their native undo/select-all. */
function foreignTextFieldFocused(view: EditorView): boolean {
  const el = document.activeElement;
  if (el === null || view.dom.contains(el)) return false;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

export function whenEditor(extra?: (session: EditorSession) => boolean): () => boolean {
  return () => {
    const session = activeSession();
    return session !== null && !foreignTextFieldFocused(session.view) && (extra?.(session) ?? true);
  };
}

export function withSession(action: (session: EditorSession) => void): () => void {
  return () => {
    const session = activeSession();
    if (session === null) return;
    action(session);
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

/** Edit menu commands that act on the shared editor view. Menus, mobile drawer and shortcuts all use these ids. */
export function registerEditCommands(registry: CommandRegistry): void {
  registry.register({
    id: "edit.undo",
    title: "Undo",
    category: "Edit",
    shortcut: "Mod+Z",
    when: whenEditor((s) => s.canUndo()),
    run: withSession((s) => {
      s.undo();
      s.view.focus();
    }),
  });
  registry.register({
    id: "edit.redo",
    title: "Redo",
    category: "Edit",
    shortcut: "Mod+Shift+Z",
    when: whenEditor((s) => s.canRedo()),
    run: withSession((s) => {
      s.redo();
      s.view.focus();
    }),
  });
  registry.register({
    id: "edit.find",
    title: "Find",
    category: "Edit",
    shortcut: "Mod+F",
    when: whenEditor(),
    run: withSession((s) => {
      s.openSearch();
      focusSearchField(s.view, "search");
    }),
  });
  registry.register({
    id: "edit.replace",
    title: "Find and Replace",
    category: "Edit",
    // Cmd+H is reserved by macOS (Hide), so Apple platforms use Cmd+Option+F instead.
    shortcut: isApplePlatform() ? "Mod+Alt+F" : "Mod+H",
    when: whenEditor(),
    run: withSession((s) => {
      if (!s.isSearchOpen()) s.openSearch();
      focusSearchField(s.view, "replace");
    }),
  });
  // No shortcuts: the browser's own Mod+X/C/V already work in the editor. These serve the context menu.
  registry.register({
    id: "edit.cut",
    hidden: true,
    title: "Cut",
    category: "Edit",
    when: whenEditor((s) => s.hasSelection()),
    run: async ({ store }) => {
      const session = activeSession();
      if (session === null) return;
      const text = session.selectedText();
      if (text === "") return;
      try {
        await navigator.clipboard.writeText(text);
        session.replaceSelection("", "delete.cut");
      } catch {
        notificationActions.push(store, "warning", "The browser blocked clipboard access, so nothing was cut.");
      }
      session.view.focus();
    },
  });
  registry.register({
    id: "edit.copy",
    hidden: true,
    title: "Copy",
    category: "Edit",
    when: whenEditor((s) => s.hasSelection()),
    run: async ({ store }) => {
      const session = activeSession();
      if (session === null) return;
      const text = session.selectedText();
      if (text === "") return;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        notificationActions.push(store, "warning", "The browser blocked clipboard access, so nothing was copied.");
      }
      session.view.focus();
    },
  });
  registry.register({
    id: "edit.paste",
    hidden: true,
    title: "Paste",
    category: "Edit",
    when: whenEditor(),
    run: async ({ store }) => {
      const session = activeSession();
      if (session === null) return;
      try {
        const text = await navigator.clipboard.readText();
        session.replaceSelection(text, "input.paste");
      } catch {
        notificationActions.push(store, "warning", "The browser blocked clipboard access. Use your keyboard's paste instead.");
      }
      session.view.focus();
    },
  });
  registry.register({
    id: "edit.selectAll",
    title: "Select All",
    category: "Edit",
    shortcut: "Mod+A",
    when: whenEditor(),
    run: withSession((s) => {
      s.selectAll();
      s.view.focus();
    }),
  });
  registry.register({
    id: "edit.foldAtCursor",
    title: "Fold at Cursor",
    category: "Edit",
    when: whenEditor((s) => s.canFoldAtCursor()),
    run: withSession((s) => {
      s.foldAtCursor();
      s.view.focus();
    }),
  });
  registry.register({
    id: "edit.unfoldAtCursor",
    title: "Unfold at Cursor",
    category: "Edit",
    when: whenEditor((s) => s.canUnfoldAtCursor()),
    run: withSession((s) => {
      s.unfoldAtCursor();
      s.view.focus();
    }),
  });
  registry.register({
    id: "edit.foldAll",
    title: "Fold All",
    category: "Edit",
    when: whenEditor((s) => s.canFoldAll()),
    run: withSession((s) => {
      s.foldAll();
      s.view.focus();
    }),
  });
  registry.register({
    id: "edit.unfoldAll",
    title: "Unfold All",
    category: "Edit",
    when: whenEditor((s) => s.canUnfoldAll()),
    run: withSession((s) => {
      s.unfoldAll();
      s.view.focus();
    }),
  });
  registry.register({
    id: "edit.closeFind",
    title: "Close Find",
    category: "Edit",
    when: whenEditor((s) => s.isSearchOpen()),
    run: withSession((s) => {
      s.closeSearch();
    }),
  });
}
