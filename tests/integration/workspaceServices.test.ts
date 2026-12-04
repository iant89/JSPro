import { describe, expect, it } from "vitest";
import { createAppStore } from "../../src/app/appStore";
import { IndexedDBError, IndexedDBService } from "../../src/services/files/IndexedDBService";
import { createWorkspaceServices } from "../../src/services/files/workspaceServices";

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

  it("still becomes ready and shows the error when storage is unavailable", async () => {
    const store = createAppStore();
    const db = new IndexedDBService({ name: "x", factory: null });
    const ws = createWorkspaceServices(store, { db });
    await ws.start();
    expect(store.getState().projects.ready).toBe(true);
    expect(store.getState().notifications.items[0]).toMatchObject({ level: "error" });
    expect(store.getState().notifications.items[0]!.message).toMatch(/storage is unavailable/i);
    ws.dispose();
  });
});
