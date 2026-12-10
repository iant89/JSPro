import type { Breakpoint } from "../../types/debugger";
import type { FileId, ProjectId } from "../../types/ids";
import type { EditorViewSnapshot, Project, ProjectNode } from "../../types/project";
import type { AppSettings, LayoutState } from "../../types/settings";
import type { DiagnosticTimelineEvent } from "../../types/timeline";
import type { VaultImage, VaultStoredRecords } from "../../types/vault";
import type { IndexedDBErrorListener } from "./IndexedDBService";

/** What survives a reload besides projects and files: which project and tabs were open. */
export interface SessionState {
  activeProjectId: ProjectId | null;
  openFileIds: FileId[];
  activeFileId: FileId | null;
}

export const EMPTY_SESSION: SessionState = { activeProjectId: null, openFileIds: [], activeFileId: null };

/**
 * The persistence seam. FileService, ProjectService and the settings/layout/session
 * persistence depend on this interface, never on `IndexedDBService` directly, so another
 * backend (the in-memory fallback, P3-10) can be plugged in. `IndexedDBService` is the real one.
 * Methods reject with `IndexedDBError` and also report it through `onError`.
 */
export interface PersistenceStore {
  /** False for a backend that does not survive a reload (in-memory fallback). */
  readonly persistent: boolean;
  onError(listener: IndexedDBErrorListener): () => void;
  open(): Promise<void>;
  close(): void;

  putProject(project: Project): Promise<void>;
  getProject(id: ProjectId): Promise<Project | undefined>;
  listProjects(): Promise<Project[]>;
  deleteProject(id: ProjectId): Promise<void>;

  putFile(node: ProjectNode): Promise<void>;
  putFiles(nodes: readonly ProjectNode[]): Promise<void>;
  getFile(id: FileId): Promise<ProjectNode | undefined>;
  listFiles(projectId: ProjectId): Promise<ProjectNode[]>;
  deleteFiles(ids: readonly FileId[]): Promise<void>;

  putEditorState(snapshot: EditorViewSnapshot): Promise<void>;
  getEditorState(fileId: FileId): Promise<EditorViewSnapshot | undefined>;

  setBreakpoints(fileId: FileId, breakpoints: readonly Breakpoint[]): Promise<void>;
  getBreakpoints(fileId: FileId): Promise<Breakpoint[]>;
  listAllBreakpoints(): Promise<Breakpoint[]>;

  addTimelineEvents(events: readonly DiagnosticTimelineEvent[]): Promise<void>;
  listTimeline(projectId: ProjectId, query?: { since?: number; limit?: number }): Promise<DiagnosticTimelineEvent[]>;
  /** Removes events by id (the Timeline service prunes the oldest beyond its cap). */
  deleteTimelineEvents(ids: readonly string[]): Promise<void>;
  clearTimeline(projectId: ProjectId): Promise<void>;

  /** Validated settings, or null if none were saved yet. */
  getAppSettings(): Promise<AppSettings | null>;
  putAppSettings(settings: AppSettings): Promise<void>;
  /** Validated layout, or null if none were saved yet. */
  getAppLayout(): Promise<LayoutState | null>;
  putAppLayout(layout: LayoutState): Promise<void>;
  /** Open project/tabs from the last session, or null. */
  getSession(): Promise<SessionState | null>;
  putSession(session: SessionState): Promise<void>;

  /**
   * Credential vault ciphertext (DB v2 `vault` store). Only the Vault client calls these; the bytes are
   * encrypted, and the vault is never part of any export.
   */
  getVaultRecords(): Promise<VaultStoredRecords>;
  /**
   * Replaces header, manifest and every item in one transaction. Keeps the failed-attempt counter.
   * `expectedGeneration` is the generation this tab loaded (null when creating a vault). If storage holds a
   * different one, or none because the vault was erased, nothing is written and it rejects with an
   * IndexedDBError of code "conflict". Returns the new generation.
   */
  putVaultImage(image: VaultImage, expectedGeneration: number | null): Promise<number>;
  putVaultFailedAttempts(count: number): Promise<void>;
  /** Removes everything in the vault store, counter included. */
  clearVault(): Promise<void>;
}
