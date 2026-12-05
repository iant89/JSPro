import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppStore, settingsActions } from "../../src/app/appStore";
import { IndexedDBService } from "../../src/services/files/IndexedDBService";
import { createWorkspaceServices, type WorkspaceServices } from "../../src/services/files/workspaceServices";

let n = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const open: WorkspaceServices[] = [];

async function make(settings: Parameters<typeof settingsActions.patch>[1] = {}, db = new IndexedDBService({ name: `jspro-autosave-${++n}` })) {
  const store = createAppStore();
  settingsActions.patch(store, { autosaveDebounceMs: 60, ...settings });
  const ws = createWorkspaceServices(store, { db });
  open.push(ws);
  await ws.start();
  const putFile = vi.spyOn(ws.db, "putFile");
  return { store, ws, putFile, file: ws.files.list()[0]! };
}

afterEach(() => {
  for (const ws of open.splice(0)) ws.dispose();
});

describe("autosave", () => {
  it("does not save on every keystroke: one write after the user pauses", async () => {
    const { ws, putFile, file } = await make();
    for (let i = 1; i <= 5; i++) {
      ws.files.update(file.id, `edit ${i}`);
      await sleep(20); // shorter than the interval, so the timer keeps restarting
    }
    expect(putFile).not.toHaveBeenCalled();
    expect(ws.files.isDirty(file.id)).toBe(true);
    await vi.waitFor(() => expect(ws.files.isDirty(file.id)).toBe(false));
    expect(putFile).toHaveBeenCalledTimes(1);
    expect(((await ws.db.getFile(file.id)) as { content: string }).content).toBe("edit 5");
  });

  it("honors the interval setting", async () => {
    const { ws, putFile, file } = await make({ autosaveDebounceMs: 400 });
    ws.files.update(file.id, "slow");
    await sleep(200);
    expect(putFile).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(putFile).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });

  it("saves nothing when autosave is off, but the file stays dirty for manual save", async () => {
    const { ws, putFile, file } = await make({ autosaveEnabled: false });
    ws.files.update(file.id, "manual");
    await sleep(250);
    expect(putFile).not.toHaveBeenCalled();
    expect(ws.files.isDirty(file.id)).toBe(true);
    await ws.tabs.save(file.id);
    expect(ws.files.isDirty(file.id)).toBe(false);
  });

  it("turning autosave off cancels a pending save", async () => {
    const { store, ws, putFile, file } = await make({ autosaveDebounceMs: 150 });
    ws.files.update(file.id, "soon");
    settingsActions.patch(store, { autosaveEnabled: false });
    await sleep(350);
    expect(putFile).not.toHaveBeenCalled();
  });

  it("does nothing when the backend is not persistent", async () => {
    const db = new IndexedDBService({ name: `jspro-autosave-${++n}` });
    const { ws, putFile, file } = await make({}, Object.assign(db, { persistent: false }) as IndexedDBService);
    ws.files.update(file.id, "volatile");
    await sleep(250);
    expect(putFile).not.toHaveBeenCalled();
  });

  it("keeps save-on-hide working with autosave off", async () => {
    const { ws, file } = await make({ autosaveEnabled: false });
    ws.files.update(file.id, "hide");
    window.dispatchEvent(new Event("pagehide"));
    await vi.waitFor(() => expect(ws.files.isDirty(file.id)).toBe(false));
  });
});
