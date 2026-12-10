import { describe, expect, it, vi } from "vitest";
import { asProjectId } from "../../src/types/ids";
import { FailoverStore } from "../../src/services/files/FailoverStore";
import { IndexedDBError, IndexedDBService } from "../../src/services/files/IndexedDBService";

let n = 0;
const project = { id: asProjectId("p"), name: "P", entryFileId: null, createdAt: 1, updatedAt: 1 };

describe("FailoverStore", () => {
  it("uses IndexedDB when it works", async () => {
    const s = new FailoverStore(new IndexedDBService({ name: `jspro-fo-${++n}` }));
    await s.open();
    expect(s.mode).toBe("persistent");
    expect(s.persistent).toBe(true);
    await s.putProject(project);
    expect(await s.listProjects()).toHaveLength(1);
    s.close();
  });

  it("falls back to memory when IndexedDB is unavailable, without reporting an error", async () => {
    const s = new FailoverStore(new IndexedDBService({ name: "x", factory: null }));
    const errors = vi.fn();
    const modes = vi.fn();
    s.onError(errors);
    s.onModeChange(modes);
    await s.open();
    expect(s.mode).toBe("memory");
    expect(s.persistent).toBe(false);
    expect(modes).toHaveBeenCalledWith("memory");
    await s.putProject(project);
    expect(await s.listProjects()).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
  });

  it("falls back when opening throws a SecurityError", async () => {
    const factory = {
      open() {
        throw new DOMException("denied", "SecurityError");
      },
    } as unknown as IDBFactory;
    const s = new FailoverStore(new IndexedDBService({ name: "x", factory }));
    await s.putProject(project); // lazy open through any call
    expect(s.mode).toBe("memory");
  });

  it("does not fall back for other open failures (newer database version)", async () => {
    const name = `jspro-fo-${++n}`;
    const newer = new IndexedDBService({ name, version: 3 });
    await newer.open();
    newer.close();
    const s = new FailoverStore(new IndexedDBService({ name }));
    const errors = vi.fn();
    s.onError(errors);
    await expect(s.open()).rejects.toMatchObject({ code: "version-mismatch" });
    expect(s.mode).toBe("persistent");
    expect(errors).toHaveBeenCalledTimes(1);
  });

  it("never switches mid-session: a later failure stays an error", async () => {
    const primary = new IndexedDBService({ name: `jspro-fo-${++n}` });
    const s = new FailoverStore(primary);
    await s.open();
    vi.spyOn(primary, "putProject").mockRejectedValue(new IndexedDBError("quota-exceeded", "putProject", "full"));
    await expect(s.putProject(project)).rejects.toMatchObject({ code: "quota-exceeded" });
    expect(s.mode).toBe("persistent");
    s.close();
  });
});
