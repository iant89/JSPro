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
  mobileMenuOpen: boolean;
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
    ui: { settingsOpen: false, mobileMenuOpen: false },
  };
}

export type AppStore = Store<AppState>;

export function createAppStore(initial: AppState = createInitialState()): AppStore {
  return createStore(initial);
}

/* Slice actions. Services and commands call these; components do not mutate state. */

export const layoutActions = {
  toggleExplorer: (store: AppStore) =>
    store.setState((s) => ({ ...s, layout: { ...s.layout, explorerOpen: !s.layout.explorerOpen } })),
  togglePreview: (store: AppStore) =>
    store.setState((s) => ({ ...s, layout: { ...s.layout, previewOpen: !s.layout.previewOpen } })),
  toggleDock: (store: AppStore) =>
    store.setState((s) => ({ ...s, layout: { ...s.layout, dockOpen: !s.layout.dockOpen } })),
  showDockTab: (store: AppStore, tab: BottomDockTab) =>
    store.setState((s) => ({ ...s, layout: { ...s.layout, dockOpen: true, dockTab: tab } })),
  patch: (store: AppStore, patch: Partial<LayoutState>) =>
    store.setState((s) => ({ ...s, layout: { ...s.layout, ...patch } })),
};

export const settingsActions = {
  patch: (store: AppStore, patch: Partial<AppSettings>) =>
    store.setState((s) => ({ ...s, settings: { ...s.settings, ...patch } })),
};

export const uiActions = {
  setSettingsOpen: (store: AppStore, open: boolean) =>
    store.setState((s) =>
      s.ui.settingsOpen === open ? s : { ...s, ui: { ...s.ui, settingsOpen: open } },
    ),
  setMobileMenuOpen: (store: AppStore, open: boolean) =>
    store.setState((s) =>
      s.ui.mobileMenuOpen === open ? s : { ...s, ui: { ...s.ui, mobileMenuOpen: open } },
    ),
};
