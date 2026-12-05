import { describe, expect, it, vi } from "vitest";
import { createAppStore } from "../../src/app/appStore";
import { FailoverStore } from "../../src/services/files/FailoverStore";
import { IndexedDBError, IndexedDBService } from "../../src/services/files/IndexedDBService";
import { createWorkspaceServices, STORAGE_UNAVAILABLE_MESSAGE } from "../../src/services/files/workspaceServices";

let n = 0;
const make = () => {
  const store = createAppStore();
  const db = new IndexedDBService({ name: `jspro-ws-${++n}` });
  const ws = createWorkspaceServices(store, { db });
  return { store, db, ws };
};

describe("createWorkspaceServices", () => {
  it("starts the starter project and mirrors it into the store without file content", async () => {
    const { store, ws } = make();
    expect(store.getState().projects.ready).toBe(false);
    await ws.start();
    const s = store.getState();
    expect(s.projects.ready).toBe(true);
    expect(s.projects.list.map((p) => p.name)).toEqual(["My First Project"]);
    expect(s.workspace.activeProjectId).toBe(s.projects.list[0]!.id);
    expect(s.projects.nodes.map((x) => x.name)).toEqual(["main.ts", "index.html", "styles.css"]);
    expect(s.projects.nodes.every((x) => !("content" in x))).toBe(true);
    ws.dispose();
  });

  it("mirrors dirty state and closes tabs of deleted files", async () => {
    const { store, ws } = make();
    await ws.start();
    const [first, second] = ws.files.list();
    store.setState((s) => ({ ...s, workspace: { ...s.workspace, openFileIds: [first!.id, second!.id], activeFileId: first!.id } }));
    ws.files.update(second!.id, "changed");
    expect(store.getState().workspace.dirtyFileIds).toEqual([second!.id]);
    ws.confirmations.setHandler(async () => true);
    await ws.files.delete(first!.id);
    expect(store.getState().workspace.openFileIds).toEqual([second!.id]);
    expect(store.getState().workspace.activeFileId).toBe(second!.id);
    expect(store.getState().projects.nodes.map((x) => x.id)).not.toContain(first!.id);
    ws.dispose();
  });

  it("turns IndexedDBService errors into one user-visible error notification", async () => {
    const { store, db, ws } = make();
    await ws.start();
    const error = new IndexedDBError("quota-exceeded", "putFile", "Browser storage is full.");
    // Same path real failures take: the service reports to listeners.
    (db as unknown as { report(e: IndexedDBError): void }).report(error);
    (db as unknown as { report(e: IndexedDBError): void }).report(error);
    expect(store.getState().notifications.items).toEqual([
      { id: 1, level: "error", message: "Browser storage is full." },
    ]);
    ws.dispose();
  });
});

describe("flush on leaving the page", () => {
  const setVisibility = (state: "hidden" | "visible") => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  };

  it("saves dirty files when the page is hidden or on pagehide", async () => {
    const { ws } = make();
    await ws.start();
    const f = ws.files.list()[0]!;
    ws.files.update(f.id, "hidden edit");
    setVisibility("visible");
    expect(ws.files.isDirty(f.id)).toBe(true);
    setVisibility("hidden");
    await vi.waitFor(() => expect(ws.files.isDirty(f.id)).toBe(false));
    expect(((await ws.db.getFile(f.id)) as { content: string }).content).toBe("hidden edit");

    ws.files.update(f.id, "pagehide edit");
    window.dispatchEvent(new Event("pagehide"));
    await vi.waitFor(() => expect(ws.files.isDirty(f.id)).toBe(false));
    ws.dispose();
    setVisibility("visible");
  });

  it("prompts before unload only while edits are unsaved, and stops after dispose", async () => {
    const { ws } = make();
    await ws.start();
    const f = ws.files.list()[0]!;
    const unload = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(unload()).toBe(false);
    ws.files.update(f.id, "x");
    expect(unload()).toBe(true);
    ws.dispose();
    expect(unload()).toBe(false);
  });
});

describe("in-memory mode (IndexedDB unavailable)", () => {
  const makeMemory = () => {
    const store = createAppStore();
    const ws = createWorkspaceServices(store, { db: new IndexedDBService({ name: "m", factory: null }) });
    return { store, ws };
  };

  it("seeds the starter project, flags the mode and raises no error toast", async () => {
    const { store, ws } = makeMemory();
    await ws.start();
    const s = store.getState();
    expect(s.storage.mode).toBe("memory");
    expect(s.projects.ready).toBe(true);
    expect(s.projects.startupError).toBeNull();
    expect(s.projects.nodes.map((x) => x.name)).toEqual(["main.ts", "index.html", "styles.css"]);
    expect(s.notifications.items).toEqual([]);
    ws.dispose();
  });

  it("shows the mode even when the store failed over before the services were built", async () => {
    const store = createAppStore();
    const db = new FailoverStore(new IndexedDBService({ name: "m", factory: null }));
    await db.open();
    const ws = createWorkspaceServices(store, { db });
    expect(ws.db).toBe(db);
    expect(store.getState().storage.mode).toBe("memory");
    ws.dispose();
  });

  it("allows editing, saving and project changes without repeated errors", async () => {
    const { store, ws } = makeMemory();
    await ws.start();
    const f = ws.files.list()[0]!;
    ws.files.update(f.id, "edited");
    await ws.files.saveDirty();
    await ws.files.saveDirty();
    await ws.projects.create("Second");
    expect(ws.files.get(f.id)!.content).toBe("edited");
    expect(ws.files.isDirty(f.id)).toBe(false);
    expect(store.getState().notifications.items).toEqual([]);
    ws.dispose();
  });

  it("warns before unload once the user has changed anything, even after a save", async () => {
    const { ws } = makeMemory();
    await ws.start();
    const unload = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(unload()).toBe(false); // the seeded starter is not user work
    const f = ws.files.list()[0]!;
    ws.files.update(f.id, "edited");
    await ws.files.saveDirty();
    expect(unload()).toBe(true);
    ws.dispose();
  });

  it("starts fresh on the next load: nothing is carried over", async () => {
    const first = makeMemory();
    await first.ws.start();
    await first.ws.projects.create("Gone after reload");
    first.ws.dispose();
    const second = makeMemory();
    await second.ws.start();
    expect(second.store.getState().projects.list.map((p) => p.name)).toEqual(["My First Project"]);
    second.ws.dispose();
  });
});

describe("startup failure", () => {
  it("records why the editor is empty when storage fails for another reason", async () => {
    const store = createAppStore();
    const db = new IndexedDBService({ name: `jspro-ws-fail-${++n}`, version: 1 });
    vi.spyOn(db, "open").mockRejectedValue(new IndexedDBError("version-mismatch", "open", "Newer version."));
    const ws = createWorkspaceServices(store, { db });
    await ws.start();
    expect(store.getState().projects.ready).toBe(true);
    expect(store.getState().projects.startupError).toBe(STORAGE_UNAVAILABLE_MESSAGE);
    ws.dispose();
  });
});
