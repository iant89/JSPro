import type { DocumentSource } from "../../components/Editor/documents";
import { asFileId, type FileId, type ProjectId } from "../../types/ids";
import type { FileNode, FolderNode, ProjectNode } from "../../types/project";
import type { ConfirmHandler } from "./confirm";
import { newId } from "./ids";
import type { PersistenceStore } from "./PersistenceStore";
import { checkName, NAME_PROBLEM_MESSAGES, nameKey, type NameProblem } from "./names";

export type FileServiceErrorCode = NameProblem | "duplicate" | "not-found" | "not-a-folder" | "project-not-loaded" | "invalid-path";

/** A user-correctable failure (bad name, duplicate path). Storage failures are `IndexedDBError`s instead. */
export class FileServiceError extends Error {
  readonly code: FileServiceErrorCode;
  constructor(code: FileServiceErrorCode, message: string) {
    super(message);
    this.name = "FileServiceError";
    this.code = code;
  }
}

export type FileServiceEvent =
  | { type: "structure"; projectId: ProjectId }
  | { type: "dirty" }
  /** Every content edit (not only the first). Autosave debounces on this. */
  | { type: "edit"; id: FileId }
  | { type: "deleted"; projectId: ProjectId; ids: FileId[] };

export interface FileServiceOptions {
  confirm: ConfirmHandler;
  now?: () => number;
  newId?: () => string;
}

export interface NewFileEntry {
  /** Slash-separated path from the project root, e.g. `src/util/math.ts`. */
  path: string;
  content: string;
}

/**
 * Owns the project tree and file contents.
 *
 * Reads and `update` are synchronous against an in-memory cache (the editor's `DocumentSource`
 * is synchronous). Structure changes write through to IndexedDB first and touch the cache only on
 * success, so a failed write leaves the cache truthful. Content edits mark a file dirty;
 * `save`/`saveDirty` persist them (`AutosaveService` decides when).
 */
export class FileService implements DocumentSource {
  private readonly nodes = new Map<FileId, ProjectNode>();
  private readonly loaded = new Set<ProjectId>();
  private readonly dirty = new Set<FileId>();
  private readonly listeners = new Set<(event: FileServiceEvent) => void>();
  private active: ProjectId | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;
  private readonly makeId: () => string;
  private readonly confirm: ConfirmHandler;

  constructor(
    private readonly db: PersistenceStore,
    options: FileServiceOptions,
  ) {
    this.confirm = options.confirm;
    this.now = options.now ?? Date.now;
    this.makeId = options.newId ?? newId;
  }

  subscribe(listener: (event: FileServiceEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: FileServiceEvent): void {
    for (const l of [...this.listeners]) l(event);
  }

  // ---- loading ----

  get activeProjectId(): ProjectId | null {
    return this.active;
  }

  /** Reads the project's nodes into the cache (replacing any cached copy) and makes it active. */
  async loadProject(projectId: ProjectId): Promise<void> {
    const stored = await this.db.listFiles(projectId);
    for (const [id, n] of this.nodes) if (n.projectId === projectId) this.nodes.delete(id);
    for (const n of stored) this.nodes.set(n.id, n);
    this.loaded.add(projectId);
    this.active = projectId;
    this.emit({ type: "structure", projectId });
  }

  /** Drops a project from the cache (it was deleted, or the user moved away from it). */
  unloadProject(projectId: ProjectId): void {
    const ids: FileId[] = [];
    for (const [id, n] of this.nodes) {
      if (n.projectId !== projectId) continue;
      this.nodes.delete(id);
      this.dirty.delete(id);
      ids.push(id);
    }
    this.loaded.delete(projectId);
    if (this.active === projectId) this.active = null;
    this.emit({ type: "structure", projectId });
    this.emit({ type: "dirty" });
    if (ids.length > 0) this.emit({ type: "deleted", projectId, ids });
  }

  // ---- synchronous reads (DocumentSource and tree queries) ----

  /** Files of the active project, oldest first. */
  list(): FileNode[] {
    return this.filesOf(this.active);
  }

  get(id: FileId): FileNode | undefined {
    const n = this.nodes.get(id);
    return n?.kind === "file" ? n : undefined;
  }

  getNode(id: FileId): ProjectNode | undefined {
    return this.nodes.get(id);
  }

  /** All nodes (files and folders) of a loaded project, ordered by creation time. */
  nodesOf(projectId: ProjectId | null): ProjectNode[] {
    if (projectId === null) return [];
    const out: ProjectNode[] = [];
    for (const n of this.nodes.values()) if (n.projectId === projectId) out.push(n);
    return out.sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name));
  }

  private filesOf(projectId: ProjectId | null): FileNode[] {
    return this.nodesOf(projectId).filter((n): n is FileNode => n.kind === "file");
  }

  /** Slash-separated path from the project root, or undefined for an unknown id. */
  pathOf(id: FileId): string | undefined {
    const parts: string[] = [];
    let cur = this.nodes.get(id);
    if (cur === undefined) return undefined;
    for (let guard = 0; cur !== undefined && guard < 1000; guard++) {
      parts.unshift(cur.name);
      cur = cur.parentId === null ? undefined : this.nodes.get(cur.parentId);
    }
    return parts.join("/");
  }

  findByPath(projectId: ProjectId, path: string): ProjectNode | undefined {
    let parent: FileId | null = null;
    let found: ProjectNode | undefined;
    for (const part of splitPath(path)) {
      found = this.childNamed(projectId, parent, part);
      if (found === undefined) return undefined;
      parent = found.id;
    }
    return found;
  }

  private childNamed(projectId: ProjectId, parentId: FileId | null, name: string): ProjectNode | undefined {
    const key = nameKey(name);
    for (const n of this.nodes.values()) {
      if (n.projectId === projectId && n.parentId === parentId && nameKey(n.name) === key) return n;
    }
    return undefined;
  }

  // ---- content edits ----

  /** Synchronous: updates the cache and marks the file dirty. Persist with `save`. */
  update(id: FileId, content: string): void {
    const node = this.get(id);
    if (node === undefined || node.content === content) return;
    this.nodes.set(id, { ...node, content, updatedAt: this.now() });
    if (!this.dirty.has(id)) {
      this.dirty.add(id);
      this.emit({ type: "dirty" });
    }
    this.emit({ type: "edit", id });
  }

  isDirty(id: FileId): boolean {
    return this.dirty.has(id);
  }

  dirtyIds(): FileId[] {
    return [...this.dirty];
  }

  /** Writes one file. On failure it stays dirty and the error propagates (already reported by IndexedDBService). */
  async save(id: FileId): Promise<void> {
    if (!this.dirty.has(id)) return;
    const node = this.get(id);
    if (node === undefined) {
      this.dirty.delete(id);
      this.emit({ type: "dirty" });
      return;
    }
    await this.db.putFile(node);
    // Edited again while the write was in flight: keep it dirty.
    if (this.get(id)?.content === node.content) this.markClean(id);
  }

  /** Throws away unsaved edits: the cached file goes back to what is stored. */
  async revert(id: FileId): Promise<void> {
    if (!this.dirty.has(id)) return;
    const stored = await this.db.getFile(id);
    if (stored !== undefined && this.nodes.has(id)) this.nodes.set(id, stored);
    this.markClean(id);
  }

  async saveDirty(): Promise<void> {
    const results = await Promise.allSettled(this.dirtyIds().map((id) => this.save(id)));
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw (failed as PromiseRejectedResult).reason;
  }

  private markClean(id: FileId): void {
    if (this.dirty.delete(id)) this.emit({ type: "dirty" });
  }

  // ---- structural operations (serialized) ----

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  createFile(projectId: ProjectId, parentId: FileId | null, name: string, content = ""): Promise<FileNode> {
    return this.enqueue(async () => {
      this.assertCanCreate(projectId, parentId, name, "file");
      const node: FileNode = { ...this.base(projectId, parentId, name), kind: "file", content };
      await this.db.putFile(node);
      this.nodes.set(node.id, node);
      this.emit({ type: "structure", projectId });
      return node;
    });
  }

  createFolder(projectId: ProjectId, parentId: FileId | null, name: string): Promise<FolderNode> {
    return this.enqueue(async () => {
      this.assertCanCreate(projectId, parentId, name, "folder");
      const node: FolderNode = { ...this.base(projectId, parentId, name), kind: "folder" };
      await this.db.putFile(node);
      this.nodes.set(node.id, node);
      this.emit({ type: "structure", projectId });
      return node;
    });
  }

  /**
   * Creates files by path, making any missing folders, in one atomic write. Fails without
   * writing anything if a path is invalid or already exists. Used for starter content and imports.
   * `projectId` must be loaded, or a brand-new project that has no files yet (the cache is only
   * updated for loaded projects).
   */
  createFromPaths(projectId: ProjectId, entries: readonly NewFileEntry[]): Promise<FileNode[]> {
    return this.enqueue(async () => {
      const staged = new Map<string, ProjectNode>(); // key: lower-cased full path
      const created: ProjectNode[] = [];
      const files: FileNode[] = [];
      let tick = 0;
      for (const entry of entries) {
        const parts = splitPath(entry.path);
        if (parts.length === 0) throw new FileServiceError("invalid-path", `Invalid path: "${entry.path}".`);
        let parentId: FileId | null = null;
        let prefix = "";
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i]!;
          const last = i === parts.length - 1;
          const kind = last ? "file" : "folder";
          const problem = checkName(part, kind);
          if (problem !== null) throw new FileServiceError(problem, `${NAME_PROBLEM_MESSAGES[problem]} ("${part}")`);
          prefix = prefix === "" ? nameKey(part) : `${prefix}/${nameKey(part)}`;
          const existing: ProjectNode | undefined =
            staged.get(prefix) ?? this.childNamed(projectId, parentId, part);
          if (last) {
            if (existing !== undefined) throw duplicate(entry.path);
            const node: FileNode = {
              ...this.base(projectId, parentId, part, tick++),
              kind: "file",
              content: entry.content,
            };
            staged.set(prefix, node);
            created.push(node);
            files.push(node);
          } else if (existing === undefined) {
            const node: FolderNode = { ...this.base(projectId, parentId, part, tick++), kind: "folder" };
            staged.set(prefix, node);
            created.push(node);
            parentId = node.id;
          } else if (existing.kind !== "folder") {
            throw new FileServiceError("not-a-folder", `"${part}" is a file, not a folder.`);
          } else {
            parentId = existing.id;
          }
        }
      }
      await this.db.putFiles(created);
      if (this.loaded.has(projectId)) {
        for (const n of created) this.nodes.set(n.id, n);
        this.emit({ type: "structure", projectId });
      }
      return files;
    });
  }

  rename(id: FileId, newName: string): Promise<ProjectNode> {
    return this.enqueue(async () => {
      const node = this.requireNode(id);
      if (node.name === newName) return node;
      const problem = checkName(newName, node.kind);
      if (problem !== null) throw new FileServiceError(problem, NAME_PROBLEM_MESSAGES[problem]);
      const clash = this.childNamed(node.projectId, node.parentId, newName);
      if (clash !== undefined && clash.id !== id) throw duplicate(newName);
      const renamed = { ...node, name: newName, updatedAt: this.now() } as ProjectNode;
      await this.db.putFile(renamed); // persists the cached content too
      const current = this.nodes.get(id);
      // Edits made during the write are newer than what was persisted: keep them and stay dirty.
      const merged = current?.kind === "file" && renamed.kind === "file"
        ? ({ ...renamed, content: current.content } as FileNode)
        : renamed;
      this.nodes.set(id, merged);
      if (merged.kind === "file" && renamed.kind === "file" && merged.content === renamed.content) this.markClean(id);
      this.emit({ type: "structure", projectId: node.projectId });
      return merged;
    });
  }

  /**
   * Deletes a file, or a folder with everything inside it, after the confirmation handler agrees.
   * Resolves false when the user declined.
   */
  async delete(id: FileId): Promise<boolean> {
    const node = this.requireNode(id);
    const path = this.pathOf(id) ?? node.name;
    const descendants = this.descendantIds(id);
    const approved = await this.confirm(
      node.kind === "folder"
        ? { kind: "delete-folder", name: node.name, path, descendantCount: descendants.length }
        : { kind: "delete-file", name: node.name, path },
    );
    if (!approved) return false;
    return this.enqueue(async () => {
      const current = this.nodes.get(id);
      if (current === undefined) return true; // already gone
      const ids = [id, ...this.descendantIds(id)];
      await this.db.deleteFiles(ids);
      this.removeFromCache(current.projectId, ids);
      return true;
    });
  }

  /** Removes nodes from the cache and tells listeners. Used after the database rows are gone. */
  private removeFromCache(projectId: ProjectId, ids: FileId[]): void {
    let dirtyChanged = false;
    for (const i of ids) {
      this.nodes.delete(i);
      dirtyChanged = this.dirty.delete(i) || dirtyChanged;
    }
    this.emit({ type: "structure", projectId });
    if (dirtyChanged) this.emit({ type: "dirty" });
    this.emit({ type: "deleted", projectId, ids });
  }

  /** Ids of everything below `id` (not including it). */
  descendantIds(id: FileId): FileId[] {
    const out: FileId[] = [];
    const walk = (parent: FileId) => {
      for (const n of this.nodes.values()) {
        if (n.parentId === parent) {
          out.push(n.id);
          walk(n.id);
        }
      }
    };
    walk(id);
    return out;
  }

  // ---- helpers ----

  private base(projectId: ProjectId, parentId: FileId | null, name: string, tick = 0) {
    const t = this.now() + tick;
    return { id: asFileId(this.makeId()), projectId, parentId, name, createdAt: t, updatedAt: t };
  }

  private assertLoaded(projectId: ProjectId): void {
    if (!this.loaded.has(projectId)) {
      throw new FileServiceError("project-not-loaded", "That project is not open.");
    }
  }

  private requireNode(id: FileId): ProjectNode {
    const node = this.nodes.get(id);
    if (node === undefined) throw new FileServiceError("not-found", "That file no longer exists.");
    return node;
  }

  private assertCanCreate(projectId: ProjectId, parentId: FileId | null, name: string, kind: "file" | "folder"): void {
    this.assertLoaded(projectId);
    if (parentId !== null) {
      const parent = this.nodes.get(parentId);
      if (parent === undefined || parent.projectId !== projectId) {
        throw new FileServiceError("not-found", "The destination folder no longer exists.");
      }
      if (parent.kind !== "folder") throw new FileServiceError("not-a-folder", "Files can only be created inside folders.");
    }
    const problem = checkName(name, kind);
    if (problem !== null) throw new FileServiceError(problem, NAME_PROBLEM_MESSAGES[problem]);
    if (this.childNamed(projectId, parentId, name) !== undefined) throw duplicate(name);
  }
}

function duplicate(name: string): FileServiceError {
  return new FileServiceError("duplicate", `"${name}" already exists in this folder.`);
}

function splitPath(path: string): string[] {
  return path.split("/").filter((p) => p.length > 0);
}
