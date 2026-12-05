import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppStore, layoutActions, settingsActions } from "../../src/app/appStore";
import { IndexedDBService } from "../../src/services/files/IndexedDBService";
import { loadLayout, startLayoutPersistence } from "../../src/services/layout/LayoutPersistence";
import { createWorkspaceServices, type WorkspaceServices } from "../../src/services/files/workspaceServices";
import { loadSettings, startSettingsPersistence } from "../../src/services/settings/SettingsPersistence";

let n = 0;
const open: WorkspaceServices[] = [];

/** One "page load" over a named database; a second call with the same name is a reload. */
async function boot(name: string) {
  const store = createAppStore();
  const db = new IndexedDBService({ name });
  const ws = createWorkspaceServices(store, { db });
  open.push(ws);
  await ws.start();
  return { store, ws, db };
}

afterEach(() => {
  for (const ws of open.splice(0)) ws.dispose();
});

describe("reload restore", () => {
  it("restores the project, open tabs and the active file", async () => {
    const name = `jspro-restore-${++n}`;
    const first = await boot(name);
    const [a, b, c] = first.ws.files.list();
    first.ws.tabs.open(a!.id);
    first.ws.tabs.open(c!.id);
    first.ws.tabs.open(b!.id);
    first.ws.tabs.activate(c!.id);
    await vi.waitFor(async () => expect((await first.db.getSession())?.activeFileId).toBe(c!.id));
    first.ws.dispose();

    const second = await boot(name);
    const w = second.store.getState().workspace;
    expect(w.activeProjectId).toBe(second.ws.projects.activeProjectId);
    expect(w.openFileIds).toEqual([a!.id, c!.id, b!.id]);
    expect(w.activeFileId).toBe(c!.id);
  });

  it("drops tabs whose files no longer exist and reopens the last project", async () => {
    const name = `jspro-restore-${++n}`;
    const first = await boot(name);
    const [a, b] = first.ws.files.list();
    first.ws.tabs.open(a!.id);
    first.ws.tabs.open(b!.id);
    await vi.waitFor(async () => expect((await first.db.getSession())?.openFileIds).toHaveLength(2));
    first.ws.dispose();
    const raw = new IndexedDBService({ name });
    await raw.deleteFiles([b!.id]);
    raw.close();

    const second = await boot(name);
    expect(second.store.getState().workspace.openFileIds).toEqual([a!.id]);
    expect(second.store.getState().workspace.activeFileId).toBe(a!.id);
  });

  it("restores edits saved by autosave and the cursor/scroll of each tab", async () => {
    const name = `jspro-restore-${++n}`;
    const first = await boot(name);
    settingsActions.patch(first.store, { autosaveDebounceMs: 30 });
    const a = first.ws.files.list()[0]!;
    first.ws.tabs.open(a.id);
    first.ws.files.update(a.id, "let restored = 1;\n");
    first.ws.viewStates.record({ fileId: a.id, selectionAnchor: 4, selectionHead: 12, scrollTop: 120 });
    await vi.waitFor(() => expect(first.ws.files.isDirty(a.id)).toBe(false));
    await first.ws.viewStates.flush();
    await vi.waitFor(async () => expect((await first.db.getSession())?.openFileIds).toEqual([a.id]));
    first.ws.dispose();

    const second = await boot(name);
    expect(second.ws.files.get(a.id)?.content).toBe("let restored = 1;\n");
    expect(second.ws.viewStates.get(a.id)).toEqual({ fileId: a.id, selectionAnchor: 4, selectionHead: 12, scrollTop: 120 });
  });

  it("starts with no tabs when nothing was open, and ignores a session for a deleted project", async () => {
    const name = `jspro-restore-${++n}`;
    const first = await boot(name);
    await first.db.putSession({ activeProjectId: "gone" as never, openFileIds: ["x" as never], activeFileId: "x" as never });
    first.ws.dispose();
    const second = await boot(name);
    expect(second.store.getState().workspace.openFileIds).toEqual([]);
    expect(second.store.getState().projects.ready).toBe(true);
  });
});

describe("settings and layout in IndexedDB", () => {
  it("round-trip through a reload", async () => {
    const db = new IndexedDBService({ name: `jspro-prefs-${++n}` });
    const store = createAppStore();
    const s = startSettingsPersistence({ getSettings: () => store.getState().settings, subscribe: store.subscribe }, db, 20);
    const l = startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe }, db, 20);
    settingsActions.patch(store, { tabSize: 6, autosaveEnabled: false });
    layoutActions.patch(store, { dockHeight: 321 });
    await vi.waitFor(async () => expect((await db.getAppLayout())?.dockHeight).toBe(321));
    await vi.waitFor(async () => expect((await db.getAppSettings())?.tabSize).toBe(6));
    s.dispose();
    l.dispose();
    expect((await loadSettings(db, null)).autosaveEnabled).toBe(false);
    expect((await loadLayout(db, null)).dockHeight).toBe(321);
    db.close();
  });
});
