import type { Breakpoint } from "../../types/debugger";
import type { FileId, ProjectId } from "../../types/ids";
import type { EditorViewSnapshot, Project, ProjectNode } from "../../types/project";
import type { AppSettings, LayoutState } from "../../types/settings";
import type { DiagnosticTimelineEvent } from "../../types/timeline";
import type { VaultImage, VaultStoredRecords } from "../../types/vault";
import { IndexedDBError, type IndexedDBErrorListener } from "./IndexedDBService";
import type { PersistenceStore, SessionState } from "./PersistenceStore";

const copy = <T>(value: T): T => structuredClone(value);

/**
 * The in-memory fallback backend (P3-10), used when IndexedDB is unavailable.
 *
 * It behaves like the real store while the tab lives, so the whole app works, but nothing
 * survives a reload: `persistent` is false and the UI says so. Values are cloned on the way in
 * and out so callers cannot mutate stored data by accident, as with IndexedDB. It never fails,
 * so it never reports an error.
 */
export class MemoryStore implements PersistenceStore {
  readonly persistent = false;
  private projects = new Map<ProjectId, Project>();
  private files = new Map<FileId, ProjectNode>();
  private editorStates = new Map<FileId, EditorViewSnapshot>();
  private breakpoints = new Map<FileId, Breakpoint[]>();
  private timeline: DiagnosticTimelineEvent[] = [];
  private settings: AppSettings | null = null;
  private layout: LayoutState | null = null;
  private session: SessionState | null = null;
  private vault: VaultStoredRecords = { header: null, manifest: null, items: [], failedAttempts: 0, generation: null };
  /** Counts every write; the workspace uses it to know whether there is anything to lose. */
  private writes = 0;

  get writeCount(): number {
    return this.writes;
  }

  onError(_listener: IndexedDBErrorListener): () => void {
    return () => undefined;
  }
  async open(): Promise<void> {}
  close(): void {}

  async putProject(project: Project): Promise<void> {
    this.writes++;
    this.projects.set(project.id, copy(project));
  }
  async getProject(id: ProjectId): Promise<Project | undefined> {
    const p = this.projects.get(id);
    return p === undefined ? undefined : copy(p);
  }
  async listProjects(): Promise<Project[]> {
    return [...this.projects.values()].map(copy);
  }
  async deleteProject(id: ProjectId): Promise<void> {
    this.writes++;
    this.projects.delete(id);
    for (const [fileId, node] of [...this.files]) {
      if (node.projectId !== id) continue;
      this.files.delete(fileId);
      this.editorStates.delete(fileId);
      this.breakpoints.delete(fileId);
    }
    this.timeline = this.timeline.filter((e) => e.projectId !== id);
  }

  async putFile(node: ProjectNode): Promise<void> {
    await this.putFiles([node]);
  }
  async putFiles(nodes: readonly ProjectNode[]): Promise<void> {
    this.writes++;
    for (const n of nodes) this.files.set(n.id, copy(n));
  }
  async getFile(id: FileId): Promise<ProjectNode | undefined> {
    const n = this.files.get(id);
    return n === undefined ? undefined : copy(n);
  }
  async listFiles(projectId: ProjectId): Promise<ProjectNode[]> {
    return [...this.files.values()].filter((n) => n.projectId === projectId).map(copy);
  }
  async deleteFiles(ids: readonly FileId[]): Promise<void> {
    this.writes++;
    for (const id of ids) {
      this.files.delete(id);
      this.editorStates.delete(id);
      this.breakpoints.delete(id);
    }
  }

  async putEditorState(snapshot: EditorViewSnapshot): Promise<void> {
    this.writes++;
    this.editorStates.set(snapshot.fileId, copy(snapshot));
  }
  async getEditorState(fileId: FileId): Promise<EditorViewSnapshot | undefined> {
    const s = this.editorStates.get(fileId);
    return s === undefined ? undefined : copy(s);
  }

  async setBreakpoints(fileId: FileId, breakpoints: readonly Breakpoint[]): Promise<void> {
    this.writes++;
    if (breakpoints.length === 0) this.breakpoints.delete(fileId);
    else this.breakpoints.set(fileId, copy([...breakpoints]));
  }
  async getBreakpoints(fileId: FileId): Promise<Breakpoint[]> {
    return copy(this.breakpoints.get(fileId) ?? []);
  }
  async listAllBreakpoints(): Promise<Breakpoint[]> {
    return [...this.breakpoints.values()].flatMap(copy);
  }

  async addTimelineEvents(events: readonly DiagnosticTimelineEvent[]): Promise<void> {
    this.writes++;
    const byId = new Map(this.timeline.map((e) => [e.id, e]));
    for (const e of events) byId.set(e.id, copy(e));
    this.timeline = [...byId.values()];
  }
  async listTimeline(
    projectId: ProjectId,
    query: { since?: number; limit?: number } = {},
  ): Promise<DiagnosticTimelineEvent[]> {
    const all = this.timeline
      .filter((e) => e.projectId === projectId && e.timestamp >= (query.since ?? -Infinity))
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(copy);
    return query.limit !== undefined && all.length > query.limit ? all.slice(all.length - query.limit) : all;
  }
  async deleteTimelineEvents(ids: readonly string[]): Promise<void> {
    this.writes++;
    const drop = new Set(ids);
    this.timeline = this.timeline.filter((e) => !drop.has(e.id));
  }
  async clearTimeline(projectId: ProjectId): Promise<void> {
    this.writes++;
    this.timeline = this.timeline.filter((e) => e.projectId !== projectId);
  }

  async getAppSettings(): Promise<AppSettings | null> {
    return this.settings === null ? null : copy(this.settings);
  }
  async putAppSettings(settings: AppSettings): Promise<void> {
    this.settings = copy(settings);
  }
  async getAppLayout(): Promise<LayoutState | null> {
    return this.layout === null ? null : copy(this.layout);
  }
  async putAppLayout(layout: LayoutState): Promise<void> {
    this.layout = copy(layout);
  }
  async getSession(): Promise<SessionState | null> {
    return this.session === null ? null : copy(this.session);
  }
  async putSession(session: SessionState): Promise<void> {
    this.session = copy(session);
  }

  async getVaultRecords(): Promise<VaultStoredRecords> {
    return copy(this.vault);
  }
  async putVaultImage(image: VaultImage, expectedGeneration: number | null): Promise<number> {
    if (this.vault.generation !== expectedGeneration) {
      throw new IndexedDBError("conflict", "putVaultImage", "The credential vault was changed in another tab. Unlock it again.");
    }
    const generation = (this.vault.generation ?? 0) + 1;
    this.vault = { ...this.vault, header: copy(image.header), manifest: image.manifest === null ? null : copy(image.manifest), items: copy(image.items), generation };
    return generation;
  }
  async putVaultFailedAttempts(count: number): Promise<void> {
    this.vault = { ...this.vault, failedAttempts: count };
  }
  async clearVault(): Promise<void> {
    this.vault = { header: null, manifest: null, items: [], failedAttempts: 0, generation: null };
  }
}
