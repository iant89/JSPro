import type { ExecutionStatus } from "../types/execution";
import type { FileId, ProjectId } from "../types/ids";
import {
  DEFAULT_LAYOUT,
  DEFAULT_SETTINGS,
  type AppSettings,
  type BottomDockTab,
  type LayoutState,
} from "../types/settings";
import { createStore, type Store } from "./createStore";

export interface WorkspaceSlice {
  activeProjectId: ProjectId | null;
  openFileIds: FileId[];
  activeFileId: FileId | null;
  dirtyFileIds: FileId[];
}

export interface ExecutionSlice {
  status: ExecutionStatus;
  lastDurationMs: number | null;
}

export interface UiSlice {
  settingsOpen: boolean;
  /** Mobile slide-over menu drawer. Mutually exclusive with the explorer/preview drawers on mobile. */
  mobileMenuOpen: boolean;
  aboutOpen: boolean;
  /** Mirrors the mobile breakpoint (set by AppLayout) so store actions can enforce one-slide-over-at-a-time. */
  mobileLayout: boolean;
}

export interface AppState {
  workspace: WorkspaceSlice;
  layout: LayoutState;
  settings: AppSettings;
  execution: ExecutionSlice;
  ui: UiSlice;
}

export function createInitialState(): AppState {
  return {
    workspace: { activeProjectId: null, openFileIds: [], activeFileId: null, dirtyFileIds: [] },
    layout: { ...DEFAULT_LAYOUT },
    settings: { ...DEFAULT_SETTINGS },
    execution: { status: "Idle", lastDurationMs: null },
    ui: { settingsOpen: false, mobileMenuOpen: false, aboutOpen: false, mobileLayout: false },
  };
}

export type AppStore = Store<AppState>;

export function createAppStore(initial: AppState = createInitialState()): AppStore {
  return createStore(initial);
}

/* Slice actions. Services and commands call these; components do not mutate state. */

/**
 * On the mobile layout the explorer, preview and menu are slide-overs and only
 * one may be open at a time. Opening one closes the others.
 */
function openExclusive(state: AppState, which: "explorer" | "preview" | "menu" | "settings"): AppState {
  if (!state.ui.mobileLayout) return state;
  return {
    ...state,
    layout: {
      ...state.layout,
      explorerOpen: which === "explorer",
      previewOpen: which === "preview",
    },
    ui: { ...state.ui, mobileMenuOpen: which === "menu", settingsOpen: which === "settings" },
  };
}

export const layoutActions = {
  setExplorerOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => {
      if (s.layout.explorerOpen === open) return s;
      const next = { ...s, layout: { ...s.layout, explorerOpen: open } };
      return open ? openExclusive(next, "explorer") : next;
    }),
  setPreviewOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => {
      if (s.layout.previewOpen === open) return s;
      const next = { ...s, layout: { ...s.layout, previewOpen: open } };
      return open ? openExclusive(next, "preview") : next;
    }),
  toggleExplorer: (store: AppStore) =>
    layoutActions.setExplorerOpen(store, !store.getState().layout.explorerOpen),
  togglePreview: (store: AppStore) =>
    layoutActions.setPreviewOpen(store, !store.getState().layout.previewOpen),
  toggleDock: (store: AppStore) =>
    store.setState((s) => ({ ...s, layout: { ...s.layout, dockOpen: !s.layout.dockOpen } })),
  showDockTab: (store: AppStore, tab: BottomDockTab) =>
    store.setState((s) => ({ ...s, layout: { ...s.layout, dockOpen: true, dockTab: tab } })),
  patch: (store: AppStore, patch: Partial<LayoutState>) =>
    store.setState((s) => ({ ...s, layout: { ...s.layout, ...patch } })),
  /** Restores every layout field to `DEFAULT_LAYOUT`. */
  reset: (store: AppStore) => store.setState((s) => ({ ...s, layout: { ...DEFAULT_LAYOUT } })),
};

export const settingsActions = {
  patch: (store: AppStore, patch: Partial<AppSettings>) =>
    store.setState((s) => ({ ...s, settings: { ...s.settings, ...patch } })),
  /** Restores every setting to `DEFAULT_SETTINGS`. */
  reset: (store: AppStore) => store.setState((s) => ({ ...s, settings: { ...DEFAULT_SETTINGS } })),
};

export const uiActions = {
  setSettingsOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => {
      if (s.ui.settingsOpen === open) return s;
      const next = { ...s, ui: { ...s.ui, settingsOpen: open } };
      return open ? openExclusive(next, "settings") : next;
    }),
  setMobileMenuOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => {
      if (s.ui.mobileMenuOpen === open) return s;
      const next = { ...s, ui: { ...s.ui, mobileMenuOpen: open } };
      return open ? openExclusive(next, "menu") : next;
    }),
  setAboutOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => (s.ui.aboutOpen === open ? s : { ...s, ui: { ...s.ui, aboutOpen: open } })),
  /**
   * Called by AppLayout when the breakpoint changes. Entering the mobile layout
   * closes the drawers (they overlay content there, so a restored "open" flag
   * from a wider layout must not cover the editor); leaving it closes the menu drawer.
   */
  setMobileLayout: (store: AppStore, mobile: boolean) =>
    store.setState((s) => {
      if (s.ui.mobileLayout === mobile) return s;
      if (mobile) {
        return {
          ...s,
          layout: { ...s.layout, explorerOpen: false, previewOpen: false },
          ui: { ...s.ui, mobileLayout: true },
        };
      }
      return { ...s, ui: { ...s.ui, mobileLayout: false, mobileMenuOpen: false } };
    }),
};

export const workspaceActions = {
  /** Opens files as tabs (skipping ones already open) and activates the first if nothing is active. */
  openFiles: (store: AppStore, ids: readonly FileId[]) =>
    store.setState((s) => {
      const open = [...s.workspace.openFileIds];
      for (const id of ids) if (!open.includes(id)) open.push(id);
      const activeFileId = s.workspace.activeFileId ?? open[0] ?? null;
      return { ...s, workspace: { ...s.workspace, openFileIds: open, activeFileId } };
    }),
  /** Activates an already-open file. */
  activate: (store: AppStore, id: FileId) =>
    store.setState((s) =>
      s.workspace.activeFileId === id || !s.workspace.openFileIds.includes(id)
        ? s
        : { ...s, workspace: { ...s.workspace, activeFileId: id } },
    ),
};
