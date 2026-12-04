import { notificationActions, projectActions, workspaceActions, type AppStore, type NodeMeta } from "../../app/appStore";
import { ConfirmationGate } from "./confirm";
import { FileService } from "./FileService";
import { IndexedDBService } from "./IndexedDBService";
import { ProjectService, type ProjectServiceOptions } from "./ProjectService";

export interface WorkspaceServices {
  db: IndexedDBService;
  files: FileService;
  projects: ProjectService;
  /** The Explorer registers its confirmation dialog here (P3-07). Until then deletes are declined. */
  confirmations: ConfirmationGate;
  /** Opens the last/first project and marks the store ready. Failures are reported as notifications. */
  start(): Promise<void>;
  dispose(): void;
}

export interface WorkspaceServicesOptions {
  db?: IndexedDBService;
  project?: Omit<ProjectServiceOptions, "confirm">;
}

/**
 * Builds the persistence services and connects them to the store:
 * storage errors become notifications, and tree, project and dirty changes are mirrored
 * into the `projects` and `workspace` slices.
 */
export function createWorkspaceServices(store: AppStore, options: WorkspaceServicesOptions = {}): WorkspaceServices {
  const db = options.db ?? new IndexedDBService();
  const confirmations = new ConfirmationGate();
  const files = new FileService(db, { confirm: confirmations.confirm });
  const projects = new ProjectService(db, files, { ...options.project, confirm: confirmations.confirm });

  const syncNodes = () => {
    const nodes: NodeMeta[] = files.nodesOf(files.activeProjectId).map((n) => {
      if (n.kind === "folder") return n;
      const { content: _content, ...meta } = n;
      return meta;
    });
    projectActions.setNodes(store, nodes);
  };

  const unsubscribers = [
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

  return {
    db,
    files,
    projects,
    confirmations,
    async start() {
      try {
        await projects.init();
      } catch (error) {
        // IndexedDB failures were already reported by `db.onError`; anything else is shown here.
        if (!(error instanceof Error) || error.name !== "IndexedDBError") {
          notificationActions.push(store, "error", "JSPro could not open your projects.");
        }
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
