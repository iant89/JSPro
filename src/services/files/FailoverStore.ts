import type { Breakpoint } from "../../types/debugger";
import type { FileId, ProjectId } from "../../types/ids";
import type { EditorViewSnapshot, Project, ProjectNode } from "../../types/project";
import type { AppSettings, LayoutState } from "../../types/settings";
import type { DiagnosticTimelineEvent } from "../../types/timeline";
import type { VaultImage, VaultStoredRecords } from "../../types/vault";
import { IndexedDBError, type IndexedDBErrorListener } from "./IndexedDBService";
import { MemoryStore } from "./MemoryStore";
import type { PersistenceStore, SessionState } from "./PersistenceStore";

export type StorageMode = "persistent" | "memory";

/**
 * Uses the real store, and switches to the in-memory store for the whole session if the real
 * one reports `unavailable` while opening (private mode, blocked storage, no IndexedDB).
 *
 * It decides once, at the first `open()`. It never switches later: a quota or abort error in the
 * middle of a session must stay a visible error, not turn into silent in-memory data loss.
 */
export class FailoverStore implements PersistenceStore {
  private current: PersistenceStore;
  private probe: Promise<void> | null = null;
  private probing = false;
  private readonly memory = new MemoryStore();
  private readonly errorListeners = new Set<IndexedDBErrorListener>();
  private readonly modeListeners = new Set<(mode: StorageMode) => void>();

  constructor(private readonly primary: PersistenceStore) {
    this.current = primary;
    primary.onError((error) => {
      // The "unavailable" failure of the opening probe is expected here: it is shown as the banner, not a toast.
      if (this.probing && error.code === "unavailable") return;
      for (const l of [...this.errorListeners]) l(error);
    });
  }

  get persistent(): boolean {
    return this.current.persistent;
  }

  get mode(): StorageMode {
    return this.current === this.primary ? "persistent" : "memory";
  }

  /** Number of writes the in-memory store has taken (0 when persistent). */
  get memoryWriteCount(): number {
    return this.memory.writeCount;
  }

  onModeChange(listener: (mode: StorageMode) => void): () => void {
    this.modeListeners.add(listener);
    return () => this.modeListeners.delete(listener);
  }

  onError(listener: IndexedDBErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  open(): Promise<void> {
    if (this.probe === null) {
      this.probe = this.doProbe().catch((e: unknown) => {
        this.probe = null; // a non-fallback failure (blocked, newer version) may be retried
        throw e;
      });
    }
    return this.probe;
  }

  private async doProbe(): Promise<void> {
    this.probing = true;
    try {
      await this.primary.open();
    } catch (e) {
      if (!(e instanceof IndexedDBError) || e.code !== "unavailable") throw e;
      this.primary.close();
      this.current = this.memory;
      for (const l of [...this.modeListeners]) l("memory");
    } finally {
      this.probing = false;
    }
  }

  close(): void {
    this.primary.close();
  }

  private async use(): Promise<PersistenceStore> {
    await this.open();
    return this.current;
  }

  putProject = async (project: Project): Promise<void> => (await this.use()).putProject(project);
  getProject = async (id: ProjectId): Promise<Project | undefined> => (await this.use()).getProject(id);
  listProjects = async (): Promise<Project[]> => (await this.use()).listProjects();
  deleteProject = async (id: ProjectId): Promise<void> => (await this.use()).deleteProject(id);
  putFile = async (node: ProjectNode): Promise<void> => (await this.use()).putFile(node);
  putFiles = async (nodes: readonly ProjectNode[]): Promise<void> => (await this.use()).putFiles(nodes);
  getFile = async (id: FileId): Promise<ProjectNode | undefined> => (await this.use()).getFile(id);
  listFiles = async (projectId: ProjectId): Promise<ProjectNode[]> => (await this.use()).listFiles(projectId);
  deleteFiles = async (ids: readonly FileId[]): Promise<void> => (await this.use()).deleteFiles(ids);
  putEditorState = async (s: EditorViewSnapshot): Promise<void> => (await this.use()).putEditorState(s);
  getEditorState = async (id: FileId): Promise<EditorViewSnapshot | undefined> => (await this.use()).getEditorState(id);
  setBreakpoints = async (id: FileId, b: readonly Breakpoint[]): Promise<void> => (await this.use()).setBreakpoints(id, b);
  getBreakpoints = async (id: FileId): Promise<Breakpoint[]> => (await this.use()).getBreakpoints(id);
  listAllBreakpoints = async (): Promise<Breakpoint[]> => (await this.use()).listAllBreakpoints();
  addTimelineEvents = async (e: readonly DiagnosticTimelineEvent[]): Promise<void> => (await this.use()).addTimelineEvents(e);
  listTimeline = async (
    projectId: ProjectId,
    query?: { since?: number; limit?: number },
  ): Promise<DiagnosticTimelineEvent[]> => (await this.use()).listTimeline(projectId, query);
  deleteTimelineEvents = async (ids: readonly string[]): Promise<void> => (await this.use()).deleteTimelineEvents(ids);
  clearTimeline = async (projectId: ProjectId): Promise<void> => (await this.use()).clearTimeline(projectId);
  getAppSettings = async (): Promise<AppSettings | null> => (await this.use()).getAppSettings();
  putAppSettings = async (s: AppSettings): Promise<void> => (await this.use()).putAppSettings(s);
  getAppLayout = async (): Promise<LayoutState | null> => (await this.use()).getAppLayout();
  putAppLayout = async (l: LayoutState): Promise<void> => (await this.use()).putAppLayout(l);
  getSession = async (): Promise<SessionState | null> => (await this.use()).getSession();
  putSession = async (s: SessionState): Promise<void> => (await this.use()).putSession(s);
  getVaultRecords = async (): Promise<VaultStoredRecords> => (await this.use()).getVaultRecords();
  putVaultImage = async (image: VaultImage, expected: number | null): Promise<number> => (await this.use()).putVaultImage(image, expected);
  putVaultFailedAttempts = async (n: number): Promise<void> => (await this.use()).putVaultFailedAttempts(n);
  clearVault = async (): Promise<void> => (await this.use()).clearVault();
}
