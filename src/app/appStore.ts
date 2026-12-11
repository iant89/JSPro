import type { FileId, ProjectId } from "../types/ids";
import type { FileNode, FolderNode, Project } from "../types/project";
import {
  DEFAULT_LAYOUT,
  DEFAULT_SETTINGS,
  type AppSettings,
  type BottomDockTab,
  type LayoutState,
} from "../types/settings";
import { createStore, type Store } from "./createStore";
import { createConsoleSlice, type ConsoleSlice } from "./slices/console";
import { createDebuggerSlice, type DebuggerSlice } from "./slices/debugger";
import { createDiagnosticsSlice, type DiagnosticsSlice } from "./slices/diagnostics";
import { createExecutionSlice, type ExecutionSlice } from "./slices/execution";
import { createPreviewSlice, type PreviewSlice } from "./slices/preview";
import { createProjectDialogsSlice, type ProjectDialogsSlice } from "./slices/projects";
import { createStatementsSlice, type StatementsSlice } from "./slices/statements";
import { createTimelineSlice, type TimelineSlice } from "./slices/timeline";
import { createUserscriptSlice, type UserscriptSlice } from "./slices/userscript";
import { createVaultSlice, type VaultSlice } from "./slices/vault";
import { createGitSlice, type GitSlice } from "./slices/git";

export type { ConsoleSlice, DebuggerSlice, DiagnosticsSlice, ExecutionSlice, GitSlice, PreviewSlice, ProjectDialogsSlice, StatementsSlice, TimelineSlice, UserscriptSlice, VaultSlice };
export { consoleActions } from "./slices/console";
export { debuggerActions } from "./slices/debugger";
export { diagnosticsActions } from "./slices/diagnostics";
export { executionActions } from "./slices/execution";
export { previewActions } from "./slices/preview";
export { projectDialogActions } from "./slices/projects";
export { statementsActions } from "./slices/statements";
export { timelineActions } from "./slices/timeline";
export { userscriptActions } from "./slices/userscript";
export { vaultActions } from "./slices/vault";
export { gitActions } from "./slices/git";

export interface WorkspaceSlice {
  activeProjectId: ProjectId | null;
  openFileIds: FileId[];
  activeFileId: FileId | null;
  dirtyFileIds: FileId[];
}

/** A node without its content: keeps keystrokes out of the store. Content lives in FileService. */
export type NodeMeta = Omit<FileNode, "content"> | FolderNode;

export interface ProjectsSlice {
  /** False until the first project is open (startup restore in progress). */
  ready: boolean;
  list: Project[];
  /** Files and folders of the active project. */
  nodes: NodeMeta[];
  /** Set when startup could not open any project (storage unavailable). */
  startupError: string | null;
}

export type NotificationLevel = "error" | "warning" | "info";

export interface AppNotification {
  id: number;
  level: NotificationLevel;
  message: string;
  /** Optional button that runs a registered command (e.g. a fallback download). */
  action?: NotificationAction;
}

export interface NotificationAction {
  label: string;
  commandId: string;
}

export interface NotificationsSlice {
  items: AppNotification[];
  nextId: number;
}

/** Ids of the Settings dialog sections (D-L). The registry in `components/Settings/sections` gives each its label and body. */
export const SETTINGS_SECTION_IDS = ["appearance", "editor", "files", "run", "diagnostics", "security", "general"] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export interface UiSlice {
  settingsOpen: boolean;
  /**
   * Section shown by the Settings dialog. null = none chosen: the phone list view, or the first section on wide screens.
   * Reset to null when the dialog closes.
   */
  settingsSection: SettingsSectionId | null;
  /** Mobile slide-over menu drawer. Mutually exclusive with the explorer/preview drawers on mobile. */
  mobileMenuOpen: boolean;
  aboutOpen: boolean;
  /** Build id of a newer deployed version the user has not dismissed yet, or null. */
  updateAvailable: string | null;
  /** Mirrors the mobile breakpoint (set by AppLayout) so store actions can enforce one-slide-over-at-a-time. */
  mobileLayout: boolean;
}

/** Open state of the lightweight lookup dialogs (P7-01). Both are lazy chunks mounted by AppLayout. */
export interface DialogsSlice {
  openFile: boolean;
  shortcuts: boolean;
}

export type NamePrompt =
  | { mode: "new-folder"; parentId: FileId | null }
  | { mode: "rename"; nodeId: FileId };

export interface ExplorerSlice {
  /** Target of New File/Folder, Rename and Delete. null = project root. */
  selectedId: FileId | null;
  /** Pending New File / New Folder / Rename name prompt. */
  namePrompt: NamePrompt | null;
}

export interface StorageSlice {
  /** "memory" when IndexedDB is unavailable: the app works, but nothing is saved (P3-10). */
  mode: "persistent" | "memory";
}

export interface AppState {
  storage: StorageSlice;
  explorer: ExplorerSlice;
  workspace: WorkspaceSlice;
  projects: ProjectsSlice;
  projectDialogs: ProjectDialogsSlice;
  notifications: NotificationsSlice;
  layout: LayoutState;
  settings: AppSettings;
  execution: ExecutionSlice;
  console: ConsoleSlice;
  diagnostics: DiagnosticsSlice;
  statements: StatementsSlice;
  preview: PreviewSlice;
  debugger: DebuggerSlice;
  timeline: TimelineSlice;
  userscript: UserscriptSlice;
  vault: VaultSlice;
  git: GitSlice;
  ui: UiSlice;
  dialogs: DialogsSlice;
}

export function createInitialState(): AppState {
  return {
    storage: { mode: "persistent" },
    explorer: { selectedId: null, namePrompt: null },
    workspace: { activeProjectId: null, openFileIds: [], activeFileId: null, dirtyFileIds: [] },
    projects: { ready: false, list: [], nodes: [], startupError: null },
    projectDialogs: createProjectDialogsSlice(),
    notifications: { items: [], nextId: 1 },
    layout: { ...DEFAULT_LAYOUT },
    settings: { ...DEFAULT_SETTINGS },
    execution: createExecutionSlice(),
    console: createConsoleSlice(),
    diagnostics: createDiagnosticsSlice(),
    statements: createStatementsSlice(),
    preview: createPreviewSlice(),
    debugger: createDebuggerSlice(),
    timeline: createTimelineSlice(),
    userscript: createUserscriptSlice(),
    vault: createVaultSlice(),
    git: createGitSlice(),
    ui: { settingsOpen: false, settingsSection: null, mobileMenuOpen: false, aboutOpen: false, updateAvailable: null, mobileLayout: false },
    dialogs: { openFile: false, shortcuts: false },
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
    ui: {
      ...state.ui,
      mobileMenuOpen: which === "menu",
      settingsOpen: which === "settings",
      settingsSection: which === "settings" ? state.ui.settingsSection : null,
    },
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

export const dialogActions = {
  setOpenFileOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => (s.dialogs.openFile === open ? s : { ...s, dialogs: { ...s.dialogs, openFile: open } })),
  setShortcutsOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => (s.dialogs.shortcuts === open ? s : { ...s, dialogs: { ...s.dialogs, shortcuts: open } })),
};

export const uiActions = {
  setSettingsOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => {
      if (s.ui.settingsOpen === open) return s;
      const next = { ...s, ui: { ...s.ui, settingsOpen: open, settingsSection: open ? s.ui.settingsSection : null } };
      return open ? openExclusive(next, "settings") : next;
    }),
  /** Opens Settings, at `section` when given (deep link) or at the section list / first section otherwise. */
  openSettings: (store: AppStore, section: SettingsSectionId | null = null) =>
    store.setState((s) => {
      const next = { ...s, ui: { ...s.ui, settingsOpen: true, settingsSection: section } };
      return s.ui.settingsOpen ? next : openExclusive(next, "settings");
    }),
  /** Switches the visible section (tab click, list item) or, with null, returns to the phone list. */
  setSettingsSection: (store: AppStore, section: SettingsSectionId | null) =>
    store.setState((s) => (s.ui.settingsSection === section ? s : { ...s, ui: { ...s.ui, settingsSection: section } })),
  setMobileMenuOpen: (store: AppStore, open: boolean) =>
    store.setState((s) => {
      if (s.ui.mobileMenuOpen === open) return s;
      const next = { ...s, ui: { ...s.ui, mobileMenuOpen: open } };
      return open ? openExclusive(next, "menu") : next;
    }),
  setUpdateAvailable: (store: AppStore, version: string | null) =>
    store.setState((s) => (s.ui.updateAvailable === version ? s : { ...s, ui: { ...s.ui, updateAvailable: version } })),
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
  /** Opens one file as a tab (if not already open) and makes it the active tab. */
  openFile: (store: AppStore, id: FileId) =>
    store.setState((s) => {
      const { openFileIds, activeFileId } = s.workspace;
      if (openFileIds.includes(id) && activeFileId === id) return s;
      const open = openFileIds.includes(id) ? openFileIds : [...openFileIds, id];
      return { ...s, workspace: { ...s.workspace, openFileIds: open, activeFileId: id } };
    }),
  /** Switches project: tabs of the previous project are closed. */
  setActiveProject: (store: AppStore, id: ProjectId | null) =>
    store.setState((s) =>
      s.workspace.activeProjectId === id
        ? s
        : { ...s, workspace: { ...s.workspace, activeProjectId: id, openFileIds: [], activeFileId: null } },
    ),
  /** Closes tabs for files that were deleted. The neighbouring tab becomes active. */
  closeFiles: (store: AppStore, ids: readonly FileId[]) =>
    store.setState((s) => {
      const gone = new Set(ids);
      const { openFileIds, activeFileId } = s.workspace;
      if (!openFileIds.some((id) => gone.has(id))) return s;
      const remaining = openFileIds.filter((id) => !gone.has(id));
      let next = activeFileId;
      if (activeFileId !== null && gone.has(activeFileId)) {
        const at = openFileIds.indexOf(activeFileId);
        next = openFileIds.slice(at + 1).find((id) => !gone.has(id)) ?? remaining[remaining.length - 1] ?? null;
      }
      return { ...s, workspace: { ...s.workspace, openFileIds: remaining, activeFileId: next } };
    }),
  setDirty: (store: AppStore, ids: readonly FileId[]) =>
    store.setState((s) => {
      const cur = s.workspace.dirtyFileIds;
      return cur.length === ids.length && cur.every((id, i) => id === ids[i])
        ? s
        : { ...s, workspace: { ...s.workspace, dirtyFileIds: [...ids] } };
    }),
  /** Restores tabs from a previous session. Ids must already be validated against real files. */
  restoreTabs: (store: AppStore, openFileIds: readonly FileId[], activeFileId: FileId | null) =>
    store.setState((s) => ({
      ...s,
      workspace: {
        ...s.workspace,
        openFileIds: [...openFileIds],
        activeFileId: activeFileId !== null && openFileIds.includes(activeFileId) ? activeFileId : (openFileIds[0] ?? null),
      },
    })),
  /** Activates an already-open file. */
  activate: (store: AppStore, id: FileId) =>
    store.setState((s) =>
      s.workspace.activeFileId === id || !s.workspace.openFileIds.includes(id)
        ? s
        : { ...s, workspace: { ...s.workspace, activeFileId: id } },
    ),
};

export const explorerActions = {
  select: (store: AppStore, selectedId: FileId | null) =>
    store.setState((s) => (s.explorer.selectedId === selectedId ? s : { ...s, explorer: { ...s.explorer, selectedId } })),
  setNamePrompt: (store: AppStore, namePrompt: NamePrompt | null) =>
    store.setState((s) => ({ ...s, explorer: { ...s.explorer, namePrompt } })),
};

export const MAX_NOTIFICATIONS = 5;

export const notificationActions = {
  /** Adds a notification. An identical message already showing is not repeated. */
  push: (store: AppStore, level: NotificationLevel, message: string, action?: NotificationAction) =>
    store.setState((s) => {
      const { items, nextId } = s.notifications;
      if (items.some((n) => n.level === level && n.message === message)) return s;
      const next = [...items, action === undefined ? { id: nextId, level, message } : { id: nextId, level, message, action }].slice(-MAX_NOTIFICATIONS);
      return { ...s, notifications: { items: next, nextId: nextId + 1 } };
    }),
  dismiss: (store: AppStore, id: number) =>
    store.setState((s) =>
      s.notifications.items.some((n) => n.id === id)
        ? { ...s, notifications: { ...s.notifications, items: s.notifications.items.filter((n) => n.id !== id) } }
        : s,
    ),
};

export const storageActions = {
  setMode: (store: AppStore, mode: StorageSlice["mode"]) =>
    store.setState((s) => (s.storage.mode === mode ? s : { ...s, storage: { mode } })),
};

export const projectActions = {
  setReady: (store: AppStore, ready: boolean) =>
    store.setState((s) => (s.projects.ready === ready ? s : { ...s, projects: { ...s.projects, ready } })),
  setList: (store: AppStore, list: Project[]) =>
    store.setState((s) => ({ ...s, projects: { ...s.projects, list } })),
  setStartupError: (store: AppStore, startupError: string | null) =>
    store.setState((s) => ({ ...s, projects: { ...s.projects, startupError } })),
  setNodes: (store: AppStore, nodes: NodeMeta[]) =>
    store.setState((s) => ({ ...s, projects: { ...s.projects, nodes } })),
};
