import { asProjectId, type FileId, type ProjectId } from "../../types/ids";
import type { HiddenWarnings, ProjectAnalysisDefault } from "../../types/diagnostics";
import type { Project, ProjectSource } from "../../types/project";
import type { ConfirmHandler } from "./confirm";
import type { FileService, NewFileEntry } from "./FileService";
import { newId } from "./ids";
import { STARTER_TEMPLATE } from "../templates/projectTemplates";
import type { PersistenceStore } from "./PersistenceStore";

export type ProjectServiceErrorCode = "empty-name" | "name-too-long" | "not-found";

export class ProjectServiceError extends Error {
  readonly code: ProjectServiceErrorCode;
  constructor(code: ProjectServiceErrorCode, message: string) {
    super(message);
    this.name = "ProjectServiceError";
    this.code = code;
  }
}

export type ProjectServiceEvent = { type: "projects" } | { type: "active" };

export interface ProjectServiceOptions {
  confirm: ConfirmHandler;
  now?: () => number;
  newId?: () => string;
  /** Files created in the first project on a fresh install. */
  starterFiles?: readonly NewFileEntry[];
  /** Name of that first project. */
  starterName?: string;
}

export const MAX_PROJECT_NAME_LENGTH = 100;

export const DEFAULT_STARTER_FILES: readonly NewFileEntry[] = STARTER_TEMPLATE.files();

/** Multiple projects over IndexedDB. Exactly one is active; its files live in the FileService cache. */
export class ProjectService {
  private projects = new Map<ProjectId, Project>();
  private active: ProjectId | null = null;
  private readonly listeners = new Set<(event: ProjectServiceEvent) => void>();
  private readonly now: () => number;
  private readonly makeId: () => string;
  private readonly confirm: ConfirmHandler;
  private readonly starterFiles: readonly NewFileEntry[];
  private readonly starterName: string;

  constructor(
    private readonly db: PersistenceStore,
    private readonly files: FileService,
    options: ProjectServiceOptions,
  ) {
    this.confirm = options.confirm;
    this.now = options.now ?? Date.now;
    this.makeId = options.newId ?? newId;
    this.starterFiles = options.starterFiles ?? DEFAULT_STARTER_FILES;
    this.starterName = options.starterName ?? "My First Project";
    // A deleted file can no longer be the entry point.
    files.subscribe((event) => {
      if (event.type !== "deleted") return;
      const project = this.projects.get(event.projectId);
      if (project?.entryFileId != null && event.ids.includes(project.entryFileId)) {
        void this.setEntryFile(project.id, null).catch(() => undefined); // already reported by IndexedDBService
      }
    });
  }

  subscribe(listener: (event: ProjectServiceEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: ProjectServiceEvent): void {
    for (const l of [...this.listeners]) l(event);
  }

  get activeProjectId(): ProjectId | null {
    return this.active;
  }

  /** Projects, most recently updated first. */
  list(): Project[] {
    return [...this.projects.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
  }

  get(id: ProjectId): Project | undefined {
    return this.projects.get(id);
  }

  /**
   * Startup: loads every project and opens `preferredId` (or the most recently updated one).
   * A fresh install gets one starter project, so the editor is never empty.
   */
  async init(preferredId?: ProjectId | null): Promise<Project> {
    const stored = await this.db.listProjects();
    this.projects = new Map(stored.map((p) => [p.id, p]));
    this.emit({ type: "projects" });
    const target = (preferredId != null ? this.projects.get(preferredId) : undefined) ?? this.list()[0];
    if (target !== undefined) {
      await this.open(target.id);
      return this.projects.get(target.id)!;
    }
    const project = await this.create(this.starterName, { starter: true });
    await this.open(project.id);
    return this.projects.get(project.id)!;
  }

  async create(name: string, options: { starter?: boolean; source?: ProjectSource } = {}): Promise<Project> {
    const clean = this.validateName(name);
    const t = this.now();
    const project: Project = { id: asProjectId(this.makeId()), name: clean, entryFileId: null, createdAt: t, updatedAt: t };
    if (options.source !== undefined) project.source = options.source;
    await this.db.putProject(project);
    this.projects.set(project.id, project);
    this.emit({ type: "projects" });
    if (options.starter) {
      // A brand-new project has no files, so it can be seeded without loading it.
      const created = await this.files.createFromPaths(project.id, this.starterFiles);
      const entry = created[0];
      if (entry !== undefined) await this.setEntryFile(project.id, entry.id);
    }
    return this.projects.get(project.id)!;
  }

  async rename(id: ProjectId, name: string): Promise<Project> {
    const project = this.require(id);
    const renamed = { ...project, name: this.validateName(name), updatedAt: this.now() };
    await this.db.putProject(renamed);
    this.projects.set(id, renamed);
    this.emit({ type: "projects" });
    return renamed;
  }

  async setEntryFile(id: ProjectId, fileId: FileId | null): Promise<void> {
    const project = this.require(id);
    if (project.entryFileId === fileId) return;
    const updated = { ...project, entryFileId: fileId, updatedAt: this.now() };
    await this.db.putProject(updated);
    this.projects.set(id, updated);
    this.emit({ type: "projects" });
  }

  /** Replaces where a project came from, e.g. after a push moved its baseline to the new commit. */
  async setSource(id: ProjectId, source: ProjectSource): Promise<void> {
    const project = this.require(id);
    const updated = { ...project, source, updatedAt: this.now() };
    await this.db.putProject(updated);
    this.projects.set(id, updated);
    this.emit({ type: "projects" });
  }

  /** Sets how JavaScript files are analyzed. The default ("javascript") is stored as an absent field. */
  async setAnalysisMode(id: ProjectId, mode: ProjectAnalysisDefault): Promise<void> {
    const project = this.require(id);
    if ((project.analysisMode ?? "javascript") === mode) return;
    const { analysisMode: _previous, ...rest } = project;
    const updated: Project = mode === "javascript" ? { ...rest, updatedAt: this.now() } : { ...rest, analysisMode: mode, updatedAt: this.now() };
    await this.db.putProject(updated);
    this.projects.set(id, updated);
    this.emit({ type: "projects" });
  }

  /** Stores the warnings hidden in a project. Empty rules are stored as an absent field. */
  async setHiddenWarnings(id: ProjectId, hidden: HiddenWarnings): Promise<void> {
    const project = this.require(id);
    const { hiddenWarnings: _previous, ...rest } = project;
    const empty = hidden.codes.length === 0 && hidden.fingerprints.length === 0;
    const updated: Project = empty ? { ...rest, updatedAt: this.now() } : { ...rest, hiddenWarnings: hidden, updatedAt: this.now() };
    await this.db.putProject(updated);
    this.projects.set(id, updated);
    this.emit({ type: "projects" });
  }

  /** Makes a project active. Unsaved edits in the current project are written first. */
  async open(id: ProjectId): Promise<void> {
    this.require(id);
    if (this.active === id) return;
    await this.files.saveDirty(); // never discard edits when switching
    const previous = this.active;
    await this.files.loadProject(id);
    if (previous !== null && previous !== id) this.files.unloadProject(previous);
    this.active = id;
    this.emit({ type: "active" });
  }

  /** Deletes a project and all its files after confirmation. Resolves false if declined. */
  async delete(id: ProjectId): Promise<boolean> {
    const project = this.require(id);
    const fileCount =
      this.active === id
        ? this.files.nodesOf(id).filter((n) => n.kind === "file").length
        : (await this.db.listFiles(id)).filter((n) => n.kind === "file").length;
    const approved = await this.confirm({ kind: "delete-project", name: project.name, fileCount });
    if (!approved) return false;
    await this.db.deleteProject(id);
    this.projects.delete(id);
    this.files.unloadProject(id);
    this.emit({ type: "projects" });
    if (this.active === id) {
      this.active = null;
      const next = this.list()[0];
      if (next !== undefined) await this.open(next.id);
      else this.emit({ type: "active" });
    }
    return true;
  }

  /**
   * Removes a project and its files without asking. Only for rolling back a project this code just
   * created (a failed or cancelled import); user-initiated deletion goes through `delete`.
   */
  async discard(id: ProjectId): Promise<void> {
    if (!this.projects.has(id)) return;
    await this.db.deleteProject(id);
    this.projects.delete(id);
    this.files.unloadProject(id);
    this.emit({ type: "projects" });
  }

  private require(id: ProjectId): Project {
    const project = this.projects.get(id);
    if (project === undefined) throw new ProjectServiceError("not-found", "That project no longer exists.");
    return project;
  }

  private validateName(name: string): string {
    const clean = name.trim();
    if (clean.length === 0) throw new ProjectServiceError("empty-name", "Enter a project name.");
    if (clean.length > MAX_PROJECT_NAME_LENGTH) {
      throw new ProjectServiceError("name-too-long", `Project names can be at most ${MAX_PROJECT_NAME_LENGTH} characters.`);
    }
    return clean;
  }
}
