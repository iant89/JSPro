import { notificationActions, projectActions, storageActions, workspaceActions, type AppStore, type NodeMeta } from "../../app/appStore";
import { ConfirmationGate } from "./confirm";
import { AutosaveService } from "./AutosaveService";
import { FileService } from "./FileService";
import { FailoverStore } from "./FailoverStore";
import { IndexedDBService } from "./IndexedDBService";
import type { PersistenceStore, SessionState } from "./PersistenceStore";
import { startDebouncedSync, type DebouncedSyncHandle } from "../persistence/debouncedSync";
import { BreakpointManager } from "../debugger/BreakpointManager";
import { EditorViewStateService } from "../workspace/EditorViewStateService";
import { ChoiceGate } from "../workspace/ChoiceGate";
import { TabService } from "../workspace/TabService";
import { ProjectService, type ProjectServiceOptions } from "./ProjectService";

export const STORAGE_UNAVAILABLE_MESSAGE =
  "Storage is unavailable, so projects can't be opened or saved in this browser.";

/** Short, because a tab closed just before a reload should stay closed. */
const SESSION_DEBOUNCE_MS = 150;

function sessionOf(store: AppStore): SessionState {
  const { activeProjectId, openFileIds, activeFileId } = store.getState().workspace;
  return { activeProjectId, openFileIds: [...openFileIds], activeFileId };
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

export interface WorkspaceServices {
  /** The real store, or the in-memory fallback when IndexedDB is unavailable (see `db.mode`). */
  db: FailoverStore;
  files: FileService;
  projects: ProjectService;
  /** The Explorer registers its confirmation dialog here (P3-07). Until then deletes are declined. */
  confirmations: ConfirmationGate;
  /** Multi-way questions (e.g. unsaved changes). The UI registers its dialog here. */
  choices: ChoiceGate;
  /** Editor tabs: open, activate, close (with the unsaved guard) and save. */
  tabs: TabService;
  /** Cursor and scroll per file, saved with the session and restored on reload. */
  viewStates: EditorViewStateService;
  /** Breakpoints per file: mirrored into the store and saved to IndexedDB (P5-03). */
  breakpoints: BreakpointManager;
  /** Opens the last/first project and marks the store ready. Failures are reported as notifications. */
  start(): Promise<void>;
  dispose(): void;
}

export interface WorkspaceServicesOptions {
  db?: PersistenceStore;
  project?: Omit<ProjectServiceOptions, "confirm">;
}

/**
 * Builds the persistence services and connects them to the store:
 * storage errors become notifications, and tree, project and dirty changes are mirrored
 * into the `projects` and `workspace` slices.
 */
export function createWorkspaceServices(store: AppStore, options: WorkspaceServicesOptions = {}): WorkspaceServices {
  const db = options.db instanceof FailoverStore ? options.db : new FailoverStore(options.db ?? new IndexedDBService());
  const confirmations = new ConfirmationGate();
  const files = new FileService(db, { confirm: confirmations.confirm });
  const projects = new ProjectService(db, files, { ...options.project, confirm: confirmations.confirm });

  const viewStates = new EditorViewStateService(db);
  const breakpoints = new BreakpointManager(store, db);
  const choices = new ChoiceGate();
  const tabs = new TabService(store, files, choices.choose);

  const syncNodes = () => {
    const nodes: NodeMeta[] = files.nodesOf(files.activeProjectId).map((n) => {
      if (n.kind === "folder") return n;
      const { content: _content, ...meta } = n;
      return meta;
    });
    projectActions.setNodes(store, nodes);
  };

  storageActions.setMode(store, db.mode); // the store may have been opened (and failed over) before this point
  const unsubscribers = [
    db.onModeChange((mode) => storageActions.setMode(store, mode)),
    db.onError((error) => notificationActions.push(store, "error", error.message)),
    files.subscribe((event) => {
      if (event.type === "structure") syncNodes();
      else if (event.type === "dirty") workspaceActions.setDirty(store, files.dirtyIds());
      else if (event.type === "deleted") {
        viewStates.forget(event.ids);
        breakpoints.forget(event.ids);
        workspaceActions.closeFiles(store, event.ids);
      }
    }),
    projects.subscribe((event) => {
      if (event.type === "projects") projectActions.setList(store, projects.list());
      else {
        workspaceActions.setActiveProject(store, projects.activeProjectId);
        syncNodes();
      }
    }),
  ];

  const autosave = new AutosaveService({
    files,
    getSettings: () => store.getState().settings,
    subscribeSettings: store.subscribe,
    isPersistent: () => db.persistent,
  });

  // Independent of the autosave setting: flush when the page is hidden or closing
  // (pagehide/visibilitychange are the reliable signals on mobile) and warn if edits remain unsaved.
  const flush = () => {
    if (files.dirtyIds().length > 0) files.saveDirty().catch(() => undefined); // reported by db.onError
    void viewStates.flush();
    void breakpoints.flush();
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") flush();
  };
  // In memory mode a reload loses everything, so any edit since startup is at risk, saved or not.
  let memoryBaseline = 0;
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    const atRisk = db.mode === "memory" && db.memoryWriteCount > memoryBaseline;
    if (files.dirtyIds().length === 0 && !atRisk) return;
    event.preventDefault();
    event.returnValue = "";
  };
  if (typeof window !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", onBeforeUnload);
    unsubscribers.push(() => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", onBeforeUnload);
    });
  }

  let session$: DebouncedSyncHandle | null = null;

  /** Reopens the tabs of the last session, keeping only files that still exist in the opened project. */
  const restoreTabs = async (session: SessionState | null) => {
    if (session === null || session.activeProjectId !== projects.activeProjectId) return;
    const ids = session.openFileIds.filter((id) => files.get(id) !== undefined);
    if (ids.length === 0) return;
    await viewStates.load(ids);
    workspaceActions.restoreTabs(store, ids, session.activeFileId);
  };

  return {
    db,
    files,
    projects,
    confirmations,
    choices,
    tabs,
    viewStates,
    breakpoints,
    async start() {
      try {
        await db.open(); // decides persistent vs in-memory before anything is read or written
        const session = await db.getSession().catch(() => null);
        await projects.init(session?.activeProjectId);
        memoryBaseline = db.memoryWriteCount; // seeding the starter project is not user work
        await breakpoints.load((id) => files.get(id) !== undefined);
        await restoreTabs(session);
        session$ = startDebouncedSync({
          get: () => sessionOf(store),
          subscribe: store.subscribe,
          write: (value) => db.putSession(value),
          debounceMs: SESSION_DEBOUNCE_MS,
          changed: (a, b) => a.activeProjectId !== b.activeProjectId || a.activeFileId !== b.activeFileId || !sameIds(a.openFileIds, b.openFileIds),
        });
      } catch (error) {
        // IndexedDB failures were already reported by `db.onError`; anything else is shown here.
        if (!(error instanceof Error) || error.name !== "IndexedDBError") {
          notificationActions.push(store, "error", "JSPro could not open your projects.");
        }
        projectActions.setStartupError(store, STORAGE_UNAVAILABLE_MESSAGE);
      } finally {
        projectActions.setReady(store, true);
      }
    },
    dispose() {
      autosave.dispose();
      session$?.dispose();
      viewStates.dispose();
      breakpoints.dispose();
      for (const u of unsubscribers) u();
      db.close();
    },
  };
}
