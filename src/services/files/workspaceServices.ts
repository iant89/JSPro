import { notificationActions, projectActions, storageActions, workspaceActions, type AppStore, type NodeMeta } from "../../app/appStore";
import { ConfirmationGate } from "./confirm";
import { FileService } from "./FileService";
import { FailoverStore } from "./FailoverStore";
import { IndexedDBService } from "./IndexedDBService";
import type { PersistenceStore } from "./PersistenceStore";
import { ChoiceGate } from "../workspace/ChoiceGate";
import { TabService } from "../workspace/TabService";
import { ProjectService, type ProjectServiceOptions } from "./ProjectService";

export const STORAGE_UNAVAILABLE_MESSAGE =
  "Storage is unavailable, so projects can't be opened or saved in this browser.";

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
  const db = new FailoverStore(options.db ?? new IndexedDBService());
  const confirmations = new ConfirmationGate();
  const files = new FileService(db, { confirm: confirmations.confirm });
  const projects = new ProjectService(db, files, { ...options.project, confirm: confirmations.confirm });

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

  const unsubscribers = [
    db.onModeChange((mode) => storageActions.setMode(store, mode)),
    db.onError((error) => notificationActions.push(store, "error", error.message)),
    files.subscribe((event) => {
      if (event.type === "structure") syncNodes();
      else if (event.type === "dirty") workspaceActions.setDirty(store, files.dirtyIds());
      else workspaceActions.closeFiles(store, event.ids);
    }),
    projects.subscribe((event) => {
      if (event.type === "projects") projectActions.setList(store, projects.list());
      else {
        workspaceActions.setActiveProject(store, projects.activeProjectId);
        syncNodes();
      }
    }),
  ];

  // Autosave arrives with P3-05. Until then, flush when the page is hidden or closing
  // (pagehide/visibilitychange are the reliable signals on mobile) and warn if edits remain unsaved.
  const flush = () => {
    if (files.dirtyIds().length > 0) files.saveDirty().catch(() => undefined); // reported by db.onError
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

  return {
    db,
    files,
    projects,
    confirmations,
    choices,
    tabs,
    async start() {
      try {
        await db.open(); // decides persistent vs in-memory before anything is read or written
        await projects.init();
        memoryBaseline = db.memoryWriteCount; // seeding the starter project is not user work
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
      for (const u of unsubscribers) u();
      db.close();
    },
  };
}
