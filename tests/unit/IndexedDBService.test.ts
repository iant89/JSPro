import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IndexedDBError,
  IndexedDBService,
  STORE,
  toIndexedDBError,
} from "../../src/services/files/IndexedDBService";
import { asFileId, asProjectId } from "../../src/types/ids";
import type { FileNode, FolderNode, Project } from "../../src/types/project";
import { DEFAULT_SETTINGS } from "../../src/types/settings";
import type { DiagnosticTimelineEvent } from "../../src/types/timeline";

let n = 0;
const services: IndexedDBService[] = [];
function make(opts: ConstructorParameters<typeof IndexedDBService>[0] = {}) {
  const svc = new IndexedDBService({ name: `jspro-test-${++n}`, ...opts });
  services.push(svc);
  return svc;
}
afterEach(() => {
  services.splice(0).forEach((s) => s.close());
});

const P1 = asProjectId("p1");
const P2 = asProjectId("p2");
const project = (id = P1): Project => ({ id, name: "Demo", entryFileId: null, createdAt: 1, updatedAt: 1 });
const file = (id: string, projectId = P1, content = "x"): FileNode => ({
  kind: "file", id: asFileId(id), projectId, parentId: null, name: `${id}.js`, content, createdAt: 1, updatedAt: 1,
});
const folder = (id: string): FolderNode => ({
  kind: "folder", id: asFileId(id), projectId: P1, parentId: null, name: id, createdAt: 1, updatedAt: 1,
});
const event = (id: string, projectId: typeof P1, timestamp: number): DiagnosticTimelineEvent => ({
  id, projectId, fileId: asFileId("f1"), diagnosticFingerprint: "fp", eventType: "created", timestamp, message: id,
});

describe("IndexedDBService schema and CRUD", () => {
  it("creates all seven stores (v2 adds the vault) and the indexes", async () => {
    const svc = make({ name: "jspro-schema" });
    await svc.open();
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open("jspro-schema");
      r.onsuccess = () => res(r.result);
    });
    expect([...db.objectStoreNames].sort()).toEqual(Object.values(STORE).sort());
    const tx = db.transaction([STORE.files, STORE.timeline]);
    expect([...tx.objectStore(STORE.files).indexNames]).toEqual(["projectId"]);
    expect([...tx.objectStore(STORE.timeline).indexNames]).toEqual(["projectId,timestamp"]);
    expect(db.version).toBe(2);
    db.close();
  });

  it("round-trips projects", async () => {
    const svc = make();
    await svc.putProject(project());
    expect(await svc.getProject(P1)).toEqual(project());
    expect(await svc.getProject(P2)).toBeUndefined();
    await svc.putProject(project(P2));
    expect((await svc.listProjects()).map((p) => p.id).sort()).toEqual([P1, P2]);
  });

  it("stores file content byte-exact and lists per project", async () => {
    const svc = make();
    const tricky = "  \r\n\té\u{1F600} no trailing newline";
    await svc.putFiles([file("a", P1, tricky), folder("d"), file("b", P2)]);
    const list = await svc.listFiles(P1);
    expect(list.map((f) => f.id).sort()).toEqual(["a", "d"]);
    const a = await svc.getFile(asFileId("a"));
    expect(a?.kind === "file" && a.content).toBe(tricky);
  });

  it("deleteFiles removes nodes, editor state and breakpoints", async () => {
    const svc = make();
    const id = asFileId("a");
    await svc.putFile(file("a"));
    await svc.putEditorState({ fileId: id, selectionAnchor: 1, selectionHead: 2, scrollTop: 3 });
    await svc.setBreakpoints(id, [{ fileId: id, line: 2, enabled: true }]);
    expect(await svc.getEditorState(id)).toMatchObject({ scrollTop: 3 });
    await svc.deleteFiles([id]);
    expect(await svc.getFile(id)).toBeUndefined();
    expect(await svc.getEditorState(id)).toBeUndefined();
    expect(await svc.getBreakpoints(id)).toEqual([]);
  });

  it("breakpoints: set, replace, clear, list all", async () => {
    const svc = make();
    const a = asFileId("a");
    const b = asFileId("b");
    await svc.setBreakpoints(a, [{ fileId: a, line: 1, enabled: true }, { fileId: a, line: 5, enabled: false }]);
    await svc.setBreakpoints(b, [{ fileId: b, line: 9, enabled: true }]);
    expect(await svc.getBreakpoints(a)).toHaveLength(2);
    expect(await svc.listAllBreakpoints()).toHaveLength(3);
    await svc.setBreakpoints(a, []);
    expect(await svc.getBreakpoints(a)).toEqual([]);
    expect(await svc.listAllBreakpoints()).toHaveLength(1);
  });

  it("timeline: ordered by timestamp, scoped to project, since/limit, clear", async () => {
    const svc = make();
    await svc.addTimelineEvents([event("c", P1, 30), event("a", P1, 10), event("b", P1, 20), event("z", P2, 15)]);
    expect((await svc.listTimeline(P1)).map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect((await svc.listTimeline(P1, { since: 20 })).map((e) => e.id)).toEqual(["b", "c"]);
    expect((await svc.listTimeline(P1, { limit: 2 })).map((e) => e.id)).toEqual(["b", "c"]);
    await svc.deleteTimelineEvents(["a"]);
    expect((await svc.listTimeline(P1)).map((e) => e.id)).toEqual(["b", "c"]);
    await svc.clearTimeline(P1);
    expect(await svc.listTimeline(P1)).toEqual([]);
    expect(await svc.listTimeline(P2)).toHaveLength(1);
  });

  it("deleteProject cascades to every store but leaves other projects", async () => {
    const svc = make();
    const a = asFileId("a");
    const keep = asFileId("keep");
    await svc.putProject(project());
    await svc.putProject(project(P2));
    await svc.putFiles([file("a"), file("keep", P2)]);
    await svc.putEditorState({ fileId: a, selectionAnchor: 0, selectionHead: 0, scrollTop: 0 });
    await svc.setBreakpoints(a, [{ fileId: a, line: 1, enabled: true }]);
    await svc.setBreakpoints(keep, [{ fileId: keep, line: 1, enabled: true }]);
    await svc.addTimelineEvents([event("e1", P1, 1), event("e2", P2, 1)]);
    await svc.deleteProject(P1);
    expect(await svc.getProject(P1)).toBeUndefined();
    expect(await svc.listFiles(P1)).toEqual([]);
    expect(await svc.getEditorState(a)).toBeUndefined();
    expect(await svc.getBreakpoints(a)).toEqual([]);
    expect(await svc.listTimeline(P1)).toEqual([]);
    expect(await svc.getProject(P2)).toBeDefined();
    expect(await svc.listFiles(P2)).toHaveLength(1);
    expect(await svc.getBreakpoints(keep)).toHaveLength(1);
    expect(await svc.listTimeline(P2)).toHaveLength(1);
  });

  it("settings: null before first save, sanitized on read", async () => {
    const svc = make();
    expect(await svc.getAppSettings()).toBeNull();
    await svc.putAppSettings({ ...DEFAULT_SETTINGS, tabSize: 2 });
    expect((await svc.getAppSettings())?.tabSize).toBe(2);
    await svc.putAppSettings({ ...DEFAULT_SETTINGS, tabSize: 999 });
    expect((await svc.getAppSettings())?.tabSize).toBe(8);
  });

  it("persists across service instances (reload)", async () => {
    const name = "jspro-reload";
    const first = new IndexedDBService({ name });
    await first.putProject(project());
    first.close();
    const second = new IndexedDBService({ name });
    services.push(second);
    expect(await second.getProject(P1)).toEqual(project());
  });
});

describe("IndexedDBService failure paths", () => {
  it("maps DOM errors to typed codes", () => {
    const code = (name: string) => toIndexedDBError(new DOMException("x", name), "op").code;
    expect(code("QuotaExceededError")).toBe("quota-exceeded");
    expect(code("InvalidStateError")).toBe("unavailable");
    expect(code("SecurityError")).toBe("unavailable");
    expect(code("VersionError")).toBe("version-mismatch");
    expect(code("AbortError")).toBe("aborted");
    expect(code("SomethingElse")).toBe("unknown");
    expect(toIndexedDBError(new Error("boom"), "op").code).toBe("unknown");
  });

  it("reports unavailable when IndexedDB does not exist (old Safari private mode)", async () => {
    const svc = make({ factory: null });
    const seen: IndexedDBError[] = [];
    svc.onError((e) => seen.push(e));
    await expect(svc.putProject(project())).rejects.toMatchObject({ code: "unavailable", operation: "open" });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.message).toMatch(/private browsing/i);
  });

  it("reports unavailable when open throws InvalidStateError (Firefox private mode)", async () => {
    const factory = { open: () => { throw new DOMException("denied", "InvalidStateError"); } } as unknown as IDBFactory;
    const svc = make({ factory });
    await expect(svc.listProjects()).rejects.toMatchObject({ code: "unavailable" });
  });

  it("surfaces quota errors from a write, notifies listeners, and keeps working afterwards", async () => {
    const svc = make();
    await svc.putFile(file("a", P1, "old"));
    const seen: IndexedDBError[] = [];
    svc.onError((e) => seen.push(e));
    const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await expect(svc.putFile(file("a", P1, "new"))).rejects.toMatchObject({ code: "quota-exceeded", operation: "putFiles" });
    expect(seen.map((e) => e.code)).toEqual(["quota-exceeded"]);
    expect(seen[0]!.message).toMatch(/storage is full/i);
    spy.mockRestore();
    // Failed write left the old data intact and the service usable.
    const a = await svc.getFile(asFileId("a"));
    expect(a?.kind === "file" && a.content).toBe("old");
    await svc.putFile(file("a", P1, "new"));
  });

  it("a failing multi-file write is atomic (nothing is partially saved)", async () => {
    const svc = make();
    let calls = 0;
    const real = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args) {
      if (++calls === 2) throw new DOMException("full", "QuotaExceededError");
      return real.apply(this, args as Parameters<typeof real>);
    });
    await expect(svc.putFiles([file("a"), file("b")])).rejects.toMatchObject({ code: "quota-exceeded" });
    vi.restoreAllMocks();
    expect(await svc.listFiles(P1)).toEqual([]);
  });

  it("an asynchronous abort with no error is typed as aborted", async () => {
    const svc = make();
    await svc.open();
    const real = IDBTransaction.prototype.objectStore;
    vi.spyOn(IDBTransaction.prototype, "objectStore").mockImplementationOnce(function (this: IDBTransaction, name: string) {
      const store = real.call(this, name);
      const put = store.put.bind(store);
      store.put = (...a: Parameters<typeof put>) => {
        const req = put(...a);
        queueMicrotask(() => this.abort());
        return req;
      };
      return store;
    });
    await expect(svc.putProject(project())).rejects.toMatchObject({ code: "aborted" });
    vi.restoreAllMocks();
    expect(await svc.getProject(P1)).toBeUndefined();
  });

  it("a quota error delivered asynchronously via transaction.error is typed (Chromium/WebKit path)", async () => {
    const svc = make();
    await svc.open();
    const seen: IndexedDBError[] = [];
    svc.onError((e) => seen.push(e));
    const quota = new DOMException("full", "QuotaExceededError");
    const real = IDBTransaction.prototype.objectStore;
    vi.spyOn(IDBTransaction.prototype, "objectStore").mockImplementationOnce(function (this: IDBTransaction, name: string) {
      const store = real.call(this, name);
      Object.defineProperty(this, "error", { configurable: true, get: () => quota, set: () => {} });
      queueMicrotask(() => this.abort());
      return store;
    });
    await expect(svc.putProject(project())).rejects.toMatchObject({ code: "quota-exceeded", operation: "putProject" });
    vi.restoreAllMocks();
    expect(seen.map((e) => e.code)).toEqual(["quota-exceeded"]);
    expect(await svc.getProject(P1)).toBeUndefined();
  });

  it("reopens once when the cached connection was closed without a close event", async () => {
    const svc = make();
    await svc.putProject(project());
    const seen: IndexedDBError[] = [];
    svc.onError((e) => seen.push(e));
    // Simulate iOS dropping the connection: close() fires no "close" event, so the cache is stale.
    (svc as unknown as { db: IDBDatabase }).db.close();
    await svc.putProject(project(P2));
    expect((await svc.listProjects()).map((p) => p.id).sort()).toEqual([P1, P2]);
    expect(seen).toEqual([]);
  });

  it("reports blocked upgrade, then opens once the other connection closes", async () => {
    const name = "jspro-blocked";
    // An "old tab" holding v1 open and refusing to close.
    const old = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("x");
      r.onsuccess = () => res(r.result);
    });
    const svc = make({ name, version: 2 });
    const seen: IndexedDBError[] = [];
    svc.onError((e) => seen.push(e));
    const opened = svc.open();
    await vi.waitFor(() => expect(seen.map((e) => e.code)).toContain("blocked"));
    expect(seen[0]!.message).toMatch(/close the other/i);
    old.close();
    await expect(opened).resolves.toBeUndefined();
    await svc.putProject(project());
    expect(await svc.getProject(P1)).toBeDefined();
  });

  it("closes its connection when another tab upgrades, and reopens lazily", async () => {
    const name = "jspro-versionchange";
    const svc = new IndexedDBService({ name });
    services.push(svc);
    await svc.putProject(project());
    // Another "tab" requests v3: our connection must step aside, not block it.
    await new Promise<void>((res, rej) => {
      const r = indexedDB.open(name, 3);
      r.onsuccess = () => { r.result.close(); res(); };
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error("service did not release its connection"));
    });
    // Newer on-disk version than this build: surfaced as version-mismatch, not a crash.
    await expect(svc.getProject(P1)).rejects.toMatchObject({ code: "version-mismatch" });
  });

  it("rejects the failing operation but later operations can still succeed after open failure", async () => {
    const svc = make({ factory: null });
    await expect(svc.open()).rejects.toBeInstanceOf(IndexedDBError);
    await expect(svc.open()).rejects.toBeInstanceOf(IndexedDBError); // not stuck on a cached rejection
  });

  it("a throwing error listener cannot mask the real error", async () => {
    const svc = make({ factory: null });
    svc.onError(() => { throw new Error("listener bug"); });
    await expect(svc.open()).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("IndexedDBService v1 -> v2 upgrade (credential vault store)", () => {
  /** Builds a real v1 database the way the shipped v1 build did: six stores, no vault. */
  async function makeV1(name: string): Promise<void> {
    await new Promise<void>((res, rej) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore("projects", { keyPath: "id" });
        db.createObjectStore("files", { keyPath: "id" }).createIndex("projectId", "projectId");
        db.createObjectStore("editorState", { keyPath: "fileId" });
        db.createObjectStore("timeline", { keyPath: "id" }).createIndex("projectId,timestamp", ["projectId", "timestamp"]);
        db.createObjectStore("breakpoints", { keyPath: "fileId" });
        db.createObjectStore("settings");
      };
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction(["projects", "files", "settings"], "readwrite");
        tx.objectStore("projects").put(project());
        tx.objectStore("files").put(file("f1", P1, "keep me"));
        tx.objectStore("settings").put({ some: "layout" }, "layout");
        tx.oncomplete = () => (db.close(), res());
        tx.onerror = () => rej(tx.error);
      };
      r.onerror = () => rej(r.error);
    });
  }

  it("keeps every existing record and adds an empty vault store", async () => {
    const name = "jspro-upgrade-v1";
    await makeV1(name);
    const svc = make({ name });
    expect(await svc.getProject(P1)).toEqual(project());
    expect(await svc.getFile(asFileId("f1"))).toMatchObject({ content: "keep me" });
    expect(await svc.listFiles(P1)).toHaveLength(1);
    expect(await svc.getVaultRecords()).toEqual({ header: null, manifest: null, items: [], failedAttempts: 0, generation: null });
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => res(r.result);
    });
    expect(db.version).toBe(2);
    expect(db.objectStoreNames.contains("vault")).toBe(true);
    db.close();
  });

  it("an upgrade blocked by an old tab waits and then completes without losing data", async () => {
    const name = "jspro-upgrade-blocked";
    await makeV1(name);
    const oldTab = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open(name, 1);
      r.onsuccess = () => res(r.result);
    });
    const svc = make({ name });
    const seen: IndexedDBError[] = [];
    svc.onError((e) => seen.push(e));
    const opened = svc.open();
    await vi.waitFor(() => expect(seen.map((e) => e.code)).toContain("blocked"));
    oldTab.close();
    await expect(opened).resolves.toBeUndefined();
    expect(await svc.getProject(P1)).toBeDefined();
  });

  it("an old tab still holding v1 steps aside when this build upgrades (versionchange)", async () => {
    const name = "jspro-upgrade-versionchange";
    await makeV1(name);
    let closedByEvent = false;
    const oldTab = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open(name, 1);
      r.onsuccess = () => {
        r.result.onversionchange = () => {
          closedByEvent = true;
          r.result.close();
        };
        res(r.result);
      };
    });
    void oldTab;
    const svc = make({ name });
    await svc.open();
    expect(closedByEvent).toBe(true);
  });
});

describe("IndexedDBService vault store", () => {
  const bytes = (...n: number[]) => new Uint8Array(n);

  it("round-trips an image and the counter, replacing items and keeping the counter", async () => {
    const svc = make();
    await svc.putVaultFailedAttempts(3);
    await svc.putVaultImage({ header: bytes(1), manifest: bytes(2), items: [{ id: "a".repeat(32), record: bytes(3) }, { id: "b".repeat(32), record: bytes(4) }] }, null);
    let rec = await svc.getVaultRecords();
    expect(rec.failedAttempts).toBe(3);
    expect([...rec.header!]).toEqual([1]);
    expect(rec.items.map((i) => i.id).sort()).toEqual(["a".repeat(32), "b".repeat(32)]);
    await svc.putVaultImage({ header: bytes(9), manifest: bytes(8), items: [{ id: "b".repeat(32), record: bytes(7) }] }, 1);
    rec = await svc.getVaultRecords();
    expect(rec.failedAttempts).toBe(3);
    expect(rec.items.map((i) => [i.id, [...i.record]])).toEqual([["b".repeat(32), [7]]]);
  });

  it("clearVault removes everything, including the counter", async () => {
    const svc = make();
    await svc.putVaultImage({ header: bytes(1), manifest: bytes(2), items: [] }, null);
    await svc.putVaultFailedAttempts(2);
    await svc.clearVault();
    expect(await svc.getVaultRecords()).toEqual({ header: null, manifest: null, items: [], failedAttempts: 0, generation: null });
  });

  it("does not touch project data and is not part of deleteProject", async () => {
    const svc = make();
    await svc.putProject(project());
    await svc.putVaultImage({ header: bytes(1), manifest: bytes(2), items: [] }, null);
    await svc.deleteProject(P1);
    expect((await svc.getVaultRecords()).header).not.toBeNull();
  });

  it("refuses a save from a stale generation and writes nothing (compare-and-set in one transaction)", async () => {
    const svc = make();
    const gen1 = await svc.putVaultImage({ header: bytes(1), manifest: bytes(2), items: [] }, null);
    expect(gen1).toBe(1);
    const gen2 = await svc.putVaultImage({ header: bytes(3), manifest: bytes(4), items: [] }, 1);
    expect(gen2).toBe(2);
    await expect(svc.putVaultImage({ header: bytes(9), manifest: bytes(9), items: [] }, 1)).rejects.toMatchObject({ code: "conflict" });
    const rec = await svc.getVaultRecords();
    expect([...rec.header!]).toEqual([3]);
    expect(rec.generation).toBe(2);
  });

  it("refuses creating over an existing vault, and any save after the vault was cleared", async () => {
    const svc = make();
    await svc.putVaultImage({ header: bytes(1), manifest: bytes(2), items: [] }, null);
    await expect(svc.putVaultImage({ header: bytes(5), manifest: bytes(5), items: [] }, null)).rejects.toMatchObject({ code: "conflict" });
    await svc.clearVault();
    await expect(svc.putVaultImage({ header: bytes(9), manifest: bytes(9), items: [] }, 1)).rejects.toMatchObject({ code: "conflict" });
    expect((await svc.getVaultRecords()).header).toBeNull();
  });
});
