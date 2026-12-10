import type { Breakpoint } from "../../types/debugger";
import type { FileId, ProjectId } from "../../types/ids";
import type { EditorViewSnapshot, ProjectNode, Project } from "../../types/project";
import type { AppSettings, LayoutState } from "../../types/settings";
import type { DiagnosticTimelineEvent } from "../../types/timeline";
import type { VaultImage, VaultStoredRecords } from "../../types/vault";
import { sanitizeLayout } from "../layout/LayoutPersistence";
import { sanitizeSettings } from "../settings/SettingsPersistence";
import { EMPTY_SESSION, type PersistenceStore, type SessionState } from "./PersistenceStore";

/**
 * The only module allowed to touch `indexedDB` (CLAUDE.md boundary 5).
 * Schema is documented in docs/ARCHITECTURE.md section 4.
 */

export const DB_NAME = "jspro";
export const DB_VERSION = 2;

export const STORE = {
  projects: "projects",
  files: "files",
  editorState: "editorState",
  timeline: "timeline",
  breakpoints: "breakpoints",
  settings: "settings",
  vault: "vault",
} as const;
export type StoreName = (typeof STORE)[keyof typeof STORE];

export const FILES_BY_PROJECT = "projectId";
export const TIMELINE_BY_PROJECT_TIME = "projectId,timestamp";
export const SETTINGS_KEY = "app";
export const LAYOUT_KEY = "layout";
export const SESSION_KEY = "session";
export const VAULT_HEADER_KEY = "header";
export const VAULT_MANIFEST_KEY = "manifest";
export const VAULT_ATTEMPTS_KEY = "attempts";
export const VAULT_GENERATION_KEY = "generation";
export const VAULT_ITEM_PREFIX = "item:";

export type IndexedDBErrorCode =
  /** Disk quota exhausted: the write did NOT happen. */
  | "quota-exceeded"
  /** Another tab holds an older version open and blocks an upgrade. */
  | "blocked"
  /** IndexedDB missing or refused (private mode, blocked storage, old browsers). */
  | "unavailable"
  /** Stored database is newer than this build understands. */
  | "version-mismatch"
  /** Transaction aborted for another reason. */
  | "aborted"
  /** The credential vault was changed by another tab since this one loaded it. */
  | "conflict"
  | "unknown";

/** Typed failure. `message` is written for end users; `cause` keeps the raw error. */
export class IndexedDBError extends Error {
  readonly code: IndexedDBErrorCode;
  readonly operation: string;
  constructor(code: IndexedDBErrorCode, operation: string, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "IndexedDBError";
    this.code = code;
    this.operation = operation;
  }
}

const USER_MESSAGES: Record<IndexedDBErrorCode, string> = {
  "quota-exceeded": "Browser storage is full, so your changes were not saved. Free up space or export your project.",
  blocked: "JSPro needs to update its storage, but another JSPro tab is still open. Close the other tabs to continue.",
  unavailable:
    "Browser storage is unavailable (private browsing or blocked storage?). Your work will not be saved after you close this tab.",
  "version-mismatch": "Your saved data was created by a newer version of JSPro. Reload to get the latest version.",
  conflict: "The credential vault was changed in another tab. Unlock it again.",
  aborted: "A save was cancelled by the browser. Your changes may not have been saved.",
  unknown: "Saving to browser storage failed unexpectedly.",
};

function errorName(e: unknown): string {
  return typeof e === "object" && e !== null && "name" in e ? String((e as { name: unknown }).name) : "";
}

/** Maps any thrown/DOM error onto an IndexedDBError. Exported for tests. */
export function toIndexedDBError(cause: unknown, operation: string): IndexedDBError {
  if (cause instanceof IndexedDBError) return cause;
  const name = errorName(cause);
  const code: IndexedDBErrorCode =
    name === "QuotaExceededError" || (cause as { code?: unknown } | null)?.code === 22
      ? "quota-exceeded"
      : name === "VersionError"
        ? "version-mismatch"
        : name === "InvalidStateError" || name === "SecurityError" || name === "NotSupportedError"
          ? "unavailable"
          : name === "AbortError"
            ? "aborted"
            : "unknown";
  return new IndexedDBError(code, operation, USER_MESSAGES[code], cause);
}

export type IndexedDBErrorListener = (error: IndexedDBError) => void;

export interface IndexedDBServiceOptions {
  /** Defaults to the global `indexedDB`. Injectable for tests. */
  factory?: IDBFactory | null;
  name?: string;
  /** @internal Tests only: open a higher version to exercise blocked upgrades. */
  version?: number;
}

export interface TimelineQuery {
  /** Only events with timestamp >= since. */
  since?: number;
  /** Newest-first cap. */
  limit?: number;
}

export interface BreakpointRecord {
  fileId: FileId;
  breakpoints: Breakpoint[];
}

type Stores = Record<string, IDBObjectStore>;

/** Why a transaction was aborted on purpose (a typed error), read by `run`'s abort handler. */
const abortReasons = new WeakMap<IDBTransaction, unknown>();

export class IndexedDBService implements PersistenceStore {
  readonly persistent = true;
  private readonly name: string;
  private readonly version: number;
  private readonly factoryOption: IDBFactory | null | undefined;
  private db: IDBDatabase | null = null;
  private opening: Promise<IDBDatabase> | null = null;
  private readonly listeners = new Set<IndexedDBErrorListener>();

  constructor(options: IndexedDBServiceOptions = {}) {
    this.name = options.name ?? DB_NAME;
    this.version = options.version ?? DB_VERSION;
    this.factoryOption = options.factory;
  }

  /** Subscribe to every failure (for the toast/notification slice). Returns unsubscribe. */
  onError(listener: IndexedDBErrorListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private report(error: IndexedDBError): IndexedDBError {
    for (const l of [...this.listeners]) {
      try {
        l(error);
      } catch {
        /* a bad listener must not mask the real error */
      }
    }
    return error;
  }

  private getFactory(): IDBFactory | null {
    if (this.factoryOption !== undefined) return this.factoryOption;
    try {
      return globalThis.indexedDB ?? null;
    } catch {
      return null; // accessing it can throw SecurityError
    }
  }

  /** Opens (and upgrades) the database. Safe to call repeatedly; other methods call it lazily. */
  open(): Promise<void> {
    return this.connection().then(() => undefined);
  }

  private connection(): Promise<IDBDatabase> {
    if (this.db) return Promise.resolve(this.db);
    if (this.opening) return this.opening;
    const attempt = this.doOpen().then(
      (db) => {
        this.db = db;
        this.opening = null;
        return db;
      },
      (e: unknown) => {
        this.opening = null;
        throw this.report(toIndexedDBError(e, "open"));
      },
    );
    this.opening = attempt;
    return attempt;
  }

  private doOpen(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const factory = this.getFactory();
      if (!factory) {
        reject(new IndexedDBError("unavailable", "open", USER_MESSAGES.unavailable));
        return;
      }
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(this.name, this.version);
      } catch (e) {
        reject(e);
        return;
      }
      request.onupgradeneeded = (event) => {
        try {
          createSchema(request.result, event.oldVersion);
        } catch (e) {
          request.transaction?.abort();
          reject(e);
        }
      };
      // Not fatal: the open proceeds once the other tab closes. Tell the user why it is waiting.
      request.onblocked = () => {
        this.report(new IndexedDBError("blocked", "open", USER_MESSAGES.blocked));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        // Let another tab upgrade the schema; reopen lazily on next use.
        db.onversionchange = () => {
          db.close();
          if (this.db === db) this.db = null;
        };
        db.onclose = () => {
          if (this.db === db) this.db = null;
        };
        resolve(db);
      };
    });
  }

  /** Closes the connection. A later call reopens it. */
  close(): void {
    this.db?.close();
    this.db = null;
  }

  /**
   * Starts a transaction. If the cached connection was closed without a `close` event
   * (iOS Safari drops it while the tab is backgrounded; a racing `versionchange`), the
   * browser throws InvalidStateError: reopen once and retry. Safe because nothing was issued yet.
   */
  private async begin(operation: string, storeNames: StoreName[], mode: IDBTransactionMode): Promise<IDBTransaction> {
    const db = await this.connection();
    try {
      return db.transaction(storeNames, mode);
    } catch (e) {
      if (errorName(e) !== "InvalidStateError") throw this.report(toIndexedDBError(e, operation));
      db.close();
      if (this.db === db) this.db = null;
    }
    const fresh = await this.connection();
    try {
      return fresh.transaction(storeNames, mode);
    } catch (e) {
      throw this.report(toIndexedDBError(e, operation));
    }
  }

  /**
   * Runs `work` in one transaction. `work` issues requests synchronously and returns a thunk
   * that reads results; the thunk runs only after the transaction committed.
   */
  private async run<T>(
    operation: string,
    storeNames: StoreName[],
    mode: IDBTransactionMode,
    work: (stores: Stores, tx: IDBTransaction) => () => T,
  ): Promise<T> {
    const transaction = await this.begin(operation, storeNames, mode);
    return new Promise<T>((resolve, reject) => {
      let read: () => T;
      const fail = (e: unknown) => reject(this.report(toIndexedDBError(e, operation)));
      try {
        const stores: Stores = {};
        for (const n of storeNames) stores[n] = transaction.objectStore(n);
        transaction.oncomplete = () => {
          try {
            resolve(read());
          } catch (e) {
            fail(e);
          }
        };
        transaction.onabort = () =>
          fail(abortReasons.get(transaction) ?? transaction.error ?? new DOMException("Transaction aborted", "AbortError"));
        transaction.onerror = () => {
          /* the abort event follows and carries the error */
        };
        read = work(stores, transaction);
      } catch (e) {
        try {
          transaction.abort();
        } catch {
          /* already finished */
        }
        fail(e);
      }
    });
  }

  // ---- projects ----

  putProject(project: Project): Promise<void> {
    return this.run("putProject", [STORE.projects], "readwrite", (s) => {
      s[STORE.projects]!.put(project);
      return () => undefined;
    });
  }

  getProject(id: ProjectId): Promise<Project | undefined> {
    return this.run("getProject", [STORE.projects], "readonly", (s) => {
      const r = s[STORE.projects]!.get(id);
      return () => r.result as Project | undefined;
    });
  }

  listProjects(): Promise<Project[]> {
    return this.run("listProjects", [STORE.projects], "readonly", (s) => {
      const r = s[STORE.projects]!.getAll();
      return () => r.result as Project[];
    });
  }

  /** Deletes the project and everything that belongs to it, atomically. */
  deleteProject(id: ProjectId): Promise<void> {
    const names = [STORE.projects, STORE.files, STORE.editorState, STORE.breakpoints, STORE.timeline];
    return this.run("deleteProject", names, "readwrite", (s) => {
      s[STORE.projects]!.delete(id);
      const files = s[STORE.files]!;
      const cursor = files.index(FILES_BY_PROJECT).openKeyCursor(IDBKeyRange.only(id));
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return;
        const fileId = c.primaryKey;
        files.delete(fileId);
        s[STORE.editorState]!.delete(fileId);
        s[STORE.breakpoints]!.delete(fileId);
        c.continue();
      };
      deleteTimelineRange(s[STORE.timeline]!, id);
      return () => undefined;
    });
  }

  // ---- files ----

  putFile(node: ProjectNode): Promise<void> {
    return this.putFiles([node]);
  }

  /** Atomic: either every node is written or none. */
  putFiles(nodes: readonly ProjectNode[]): Promise<void> {
    return this.run("putFiles", [STORE.files], "readwrite", (s) => {
      for (const n of nodes) s[STORE.files]!.put(n);
      return () => undefined;
    });
  }

  getFile(id: FileId): Promise<ProjectNode | undefined> {
    return this.run("getFile", [STORE.files], "readonly", (s) => {
      const r = s[STORE.files]!.get(id);
      return () => r.result as ProjectNode | undefined;
    });
  }

  listFiles(projectId: ProjectId): Promise<ProjectNode[]> {
    return this.run("listFiles", [STORE.files], "readonly", (s) => {
      const r = s[STORE.files]!.index(FILES_BY_PROJECT).getAll(IDBKeyRange.only(projectId));
      return () => r.result as ProjectNode[];
    });
  }

  /** Deletes nodes plus their editor state and breakpoints, atomically. */
  deleteFiles(ids: readonly FileId[]): Promise<void> {
    return this.run(
      "deleteFiles",
      [STORE.files, STORE.editorState, STORE.breakpoints],
      "readwrite",
      (s) => {
        for (const id of ids) {
          s[STORE.files]!.delete(id);
          s[STORE.editorState]!.delete(id);
          s[STORE.breakpoints]!.delete(id);
        }
        return () => undefined;
      },
    );
  }

  // ---- editor view state ----

  putEditorState(snapshot: EditorViewSnapshot): Promise<void> {
    return this.run("putEditorState", [STORE.editorState], "readwrite", (s) => {
      s[STORE.editorState]!.put(snapshot);
      return () => undefined;
    });
  }

  getEditorState(fileId: FileId): Promise<EditorViewSnapshot | undefined> {
    return this.run("getEditorState", [STORE.editorState], "readonly", (s) => {
      const r = s[STORE.editorState]!.get(fileId);
      return () => r.result as EditorViewSnapshot | undefined;
    });
  }

  // ---- breakpoints ----

  /** Replaces the file's breakpoints. An empty list removes the record. */
  setBreakpoints(fileId: FileId, breakpoints: readonly Breakpoint[]): Promise<void> {
    return this.run("setBreakpoints", [STORE.breakpoints], "readwrite", (s) => {
      if (breakpoints.length === 0) s[STORE.breakpoints]!.delete(fileId);
      else s[STORE.breakpoints]!.put({ fileId, breakpoints: [...breakpoints] } satisfies BreakpointRecord);
      return () => undefined;
    });
  }

  getBreakpoints(fileId: FileId): Promise<Breakpoint[]> {
    return this.run("getBreakpoints", [STORE.breakpoints], "readonly", (s) => {
      const r = s[STORE.breakpoints]!.get(fileId);
      return () => (r.result as BreakpointRecord | undefined)?.breakpoints ?? [];
    });
  }

  listAllBreakpoints(): Promise<Breakpoint[]> {
    return this.run("listAllBreakpoints", [STORE.breakpoints], "readonly", (s) => {
      const r = s[STORE.breakpoints]!.getAll();
      return () => (r.result as BreakpointRecord[]).flatMap((rec) => rec.breakpoints);
    });
  }

  // ---- timeline ----

  addTimelineEvents(events: readonly DiagnosticTimelineEvent[]): Promise<void> {
    return this.run("addTimelineEvents", [STORE.timeline], "readwrite", (s) => {
      for (const e of events) s[STORE.timeline]!.put(e);
      return () => undefined;
    });
  }

  /** Events for a project, oldest first. `limit` keeps the newest N. */
  listTimeline(projectId: ProjectId, query: TimelineQuery = {}): Promise<DiagnosticTimelineEvent[]> {
    return this.run("listTimeline", [STORE.timeline], "readonly", (s) => {
      const range = IDBKeyRange.bound([projectId, query.since ?? -Infinity], [projectId, Infinity]);
      const r = s[STORE.timeline]!.index(TIMELINE_BY_PROJECT_TIME).getAll(range);
      return () => {
        const all = r.result as DiagnosticTimelineEvent[];
        return query.limit !== undefined && all.length > query.limit ? all.slice(all.length - query.limit) : all;
      };
    });
  }

  deleteTimelineEvents(ids: readonly string[]): Promise<void> {
    return this.run("deleteTimelineEvents", [STORE.timeline], "readwrite", (s) => {
      for (const id of ids) s[STORE.timeline]!.delete(id);
      return () => undefined;
    });
  }

  clearTimeline(projectId: ProjectId): Promise<void> {
    return this.run("clearTimeline", [STORE.timeline], "readwrite", (s) => {
      deleteTimelineRange(s[STORE.timeline]!, projectId);
      return () => undefined;
    });
  }

  // ---- settings ----

  /** Returns validated settings, or null if none were saved yet. */
  getAppSettings(): Promise<AppSettings | null> {
    return this.run("getAppSettings", [STORE.settings], "readonly", (s) => {
      const r = s[STORE.settings]!.get(SETTINGS_KEY);
      return () => (r.result === undefined ? null : sanitizeSettings(r.result));
    });
  }

  putAppSettings(settings: AppSettings): Promise<void> {
    return this.run("putAppSettings", [STORE.settings], "readwrite", (s) => {
      s[STORE.settings]!.put(settings, SETTINGS_KEY);
      return () => undefined;
    });
  }

  // ---- layout and session (same key-value store as settings) ----

  /** Returns validated layout, or null if none was saved yet. */
  getAppLayout(): Promise<LayoutState | null> {
    return this.run("getAppLayout", [STORE.settings], "readonly", (s) => {
      const r = s[STORE.settings]!.get(LAYOUT_KEY);
      return () => (r.result === undefined ? null : sanitizeLayout(r.result));
    });
  }

  putAppLayout(layout: LayoutState): Promise<void> {
    return this.run("putAppLayout", [STORE.settings], "readwrite", (s) => {
      s[STORE.settings]!.put(layout, LAYOUT_KEY);
      return () => undefined;
    });
  }

  /** Returns the last session's open project and tabs, or null. Unknown shapes are dropped. */
  getSession(): Promise<SessionState | null> {
    return this.run("getSession", [STORE.settings], "readonly", (s) => {
      const r = s[STORE.settings]!.get(SESSION_KEY);
      return () => (r.result === undefined ? null : sanitizeSession(r.result));
    });
  }

  putSession(session: SessionState): Promise<void> {
    return this.run("putSession", [STORE.settings], "readwrite", (s) => {
      s[STORE.settings]!.put(session, SESSION_KEY);
      return () => undefined;
    });
  }

  // ---- credential vault (ciphertext only) ----

  /** Raw stored bytes. Anything that is not a byte array is returned empty so the vault's checks flag it. */
  getVaultRecords(): Promise<VaultStoredRecords> {
    return this.run("getVaultRecords", [STORE.vault], "readonly", (s) => {
      const r = s[STORE.vault]!.getAll();
      const k = s[STORE.vault]!.getAllKeys();
      return () => {
        const out: VaultStoredRecords = { header: null, manifest: null, items: [], failedAttempts: 0, generation: null };
        const values = r.result as unknown[];
        (k.result as IDBValidKey[]).forEach((key, i) => {
          const value = values[i];
          const bytes = toBytes(value);
          if (key === VAULT_HEADER_KEY) out.header = bytes;
          else if (key === VAULT_MANIFEST_KEY) out.manifest = bytes;
          else if (key === VAULT_GENERATION_KEY) out.generation = typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
          else if (key === VAULT_ATTEMPTS_KEY) out.failedAttempts = typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
          else if (typeof key === "string" && key.startsWith(VAULT_ITEM_PREFIX)) out.items.push({ id: key.slice(VAULT_ITEM_PREFIX.length), record: bytes });
        });
        return out;
      };
    });
  }

  /** Compare-and-set on the generation inside one readwrite transaction, so a stale tab cannot overwrite the vault. */
  putVaultImage(image: VaultImage, expectedGeneration: number | null): Promise<number> {
    return this.run("putVaultImage", [STORE.vault], "readwrite", (s, tx) => {
      const store = s[STORE.vault]!;
      const current = store.get(VAULT_GENERATION_KEY);
      let next = 0;
      current.onsuccess = () => {
        const stored = typeof current.result === "number" ? current.result : null;
        if (stored !== expectedGeneration) {
          abortReasons.set(tx, new IndexedDBError("conflict", "putVaultImage", USER_MESSAGES.conflict));
          tx.abort();
          return;
        }
        next = (stored ?? 0) + 1;
        // Drop old items first (an item may have been deleted), keep the counter.
        store.delete(IDBKeyRange.bound(VAULT_ITEM_PREFIX, VAULT_ITEM_PREFIX + "\uffff"));
        store.put(image.header, VAULT_HEADER_KEY);
        if (image.manifest === null) store.delete(VAULT_MANIFEST_KEY);
        else store.put(image.manifest, VAULT_MANIFEST_KEY);
        for (const item of image.items) store.put(item.record, VAULT_ITEM_PREFIX + item.id);
        store.put(next, VAULT_GENERATION_KEY);
      };
      return () => next;
    });
  }

  putVaultFailedAttempts(count: number): Promise<void> {
    return this.run("putVaultFailedAttempts", [STORE.vault], "readwrite", (s) => {
      s[STORE.vault]!.put(count, VAULT_ATTEMPTS_KEY);
      return () => undefined;
    });
  }

  clearVault(): Promise<void> {
    return this.run("clearVault", [STORE.vault], "readwrite", (s) => {
      s[STORE.vault]!.clear();
      return () => undefined;
    });
  }
}

/** Stored bytes as a Uint8Array, or an empty array for anything else (the vault's own checks then flag it). */
function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  return ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(0);
}

/** Validates untrusted stored data; ids stay opaque strings (they are checked against real files on restore). */
export function sanitizeSession(raw: unknown): SessionState {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ...EMPTY_SESSION };
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : null);
  const open = Array.isArray(r.openFileIds) ? r.openFileIds.filter((v): v is string => typeof v === "string") : [];
  return {
    activeProjectId: str(r.activeProjectId) as SessionState["activeProjectId"],
    openFileIds: [...new Set(open)] as SessionState["openFileIds"],
    activeFileId: str(r.activeFileId) as SessionState["activeFileId"],
  };
}

function deleteTimelineRange(store: IDBObjectStore, projectId: ProjectId): void {
  const cursor = store
    .index(TIMELINE_BY_PROJECT_TIME)
    .openKeyCursor(IDBKeyRange.bound([projectId, -Infinity], [projectId, Infinity]));
  cursor.onsuccess = () => {
    const c = cursor.result;
    if (!c) return;
    store.delete(c.primaryKey);
    c.continue();
  };
}

/** Idempotent: creates whatever is missing, so a half-created DB heals. */
function createSchema(db: IDBDatabase, _oldVersion: number): void {
  const has = (n: string) => db.objectStoreNames.contains(n);
  if (!has(STORE.projects)) db.createObjectStore(STORE.projects, { keyPath: "id" });
  if (!has(STORE.files)) {
    db.createObjectStore(STORE.files, { keyPath: "id" }).createIndex(FILES_BY_PROJECT, "projectId");
  }
  if (!has(STORE.editorState)) db.createObjectStore(STORE.editorState, { keyPath: "fileId" });
  if (!has(STORE.timeline)) {
    db.createObjectStore(STORE.timeline, { keyPath: "id" }).createIndex(TIMELINE_BY_PROJECT_TIME, [
      "projectId",
      "timestamp",
    ]);
  }
  if (!has(STORE.breakpoints)) db.createObjectStore(STORE.breakpoints, { keyPath: "fileId" });
  if (!has(STORE.settings)) db.createObjectStore(STORE.settings);
  // v2: credential vault ciphertext. v1 databases keep every existing store and record.
  if (!has(STORE.vault)) db.createObjectStore(STORE.vault);
}

/** Deletes the whole database (tests, "reset everything"). Fails with `blocked` if still open elsewhere. */
export function deleteDatabase(name: string = DB_NAME, factory: IDBFactory | null = globalThis.indexedDB ?? null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!factory) {
      reject(new IndexedDBError("unavailable", "deleteDatabase", USER_MESSAGES.unavailable));
      return;
    }
    const req = factory.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(toIndexedDBError(req.error, "deleteDatabase"));
    req.onblocked = () => reject(new IndexedDBError("blocked", "deleteDatabase", USER_MESSAGES.blocked));
  });
}
