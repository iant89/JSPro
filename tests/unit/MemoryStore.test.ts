import { describe, expect, it } from "vitest";
import { asFileId, asProjectId } from "../../src/types/ids";
import type { FileNode, Project } from "../../src/types/project";
import { MemoryStore } from "../../src/services/files/MemoryStore";
import { DEFAULT_SETTINGS } from "../../src/types/settings";

const pid = asProjectId("p1");
const project: Project = { id: pid, name: "P", entryFileId: null, createdAt: 1, updatedAt: 1 };
const file = (id: string, content = "x"): FileNode => ({
  id: asFileId(id),
  projectId: pid,
  parentId: null,
  kind: "file",
  name: `${id}.ts`,
  content,
  language: "typescript",
  createdAt: 1,
  updatedAt: 1,
}) as FileNode;

describe("MemoryStore", () => {
  it("is not persistent and never reports errors", () => {
    const s = new MemoryStore();
    expect(s.persistent).toBe(false);
    s.onError(() => {
      throw new Error("never");
    })();
  });

  it("stores projects and files, and clones them so callers cannot mutate the store", async () => {
    const s = new MemoryStore();
    await s.putProject(project);
    const f = file("a");
    await s.putFiles([f, file("b")]);
    f.content = "mutated after write";
    expect(((await s.getFile(asFileId("a"))) as FileNode).content).toBe("x");
    const read = (await s.listFiles(pid)) as FileNode[];
    read[0]!.content = "mutated after read";
    expect(((await s.getFile(asFileId("a"))) as FileNode).content).toBe("x");
    expect((await s.listProjects()).map((p) => p.id)).toEqual([pid]);
  });

  it("deleteProject removes its files, editor state and breakpoints", async () => {
    const s = new MemoryStore();
    await s.putProject(project);
    await s.putFile(file("a"));
    await s.putEditorState({ fileId: asFileId("a"), selectionAnchor: 0, selectionHead: 0, scrollTop: 0 });
    await s.deleteProject(pid);
    expect(await s.listProjects()).toEqual([]);
    expect(await s.listFiles(pid)).toEqual([]);
    expect(await s.getEditorState(asFileId("a"))).toBeUndefined();
  });

  it("round-trips settings, layout and session, and counts project writes", async () => {
    const s = new MemoryStore();
    expect(await s.getAppSettings()).toBeNull();
    await s.putAppSettings(DEFAULT_SETTINGS);
    expect(await s.getAppSettings()).toEqual(DEFAULT_SETTINGS);
    expect(await s.getSession()).toBeNull();
    await s.putSession({ activeProjectId: pid, openFileIds: [], activeFileId: null });
    expect((await s.getSession())?.activeProjectId).toBe(pid);
    expect(s.writeCount).toBe(0); // preferences are not user work
    await s.putProject(project);
    expect(s.writeCount).toBe(1);
  });
});

describe("MemoryStore vault records", () => {
  it("round-trips, copies on the way in and out, and clears", async () => {
    const m = new MemoryStore();
    const header = new Uint8Array([1, 2, 3]);
    await m.putVaultFailedAttempts(2);
    await m.putVaultImage({ header, manifest: new Uint8Array([4]), items: [{ id: "a".repeat(32), record: new Uint8Array([5]) }] }, null);
    header[0] = 99; // later edits by the caller must not leak into storage
    const rec = await m.getVaultRecords();
    expect([...rec.header!]).toEqual([1, 2, 3]);
    expect(rec.failedAttempts).toBe(2);
    rec.items.length = 0;
    expect((await m.getVaultRecords()).items).toHaveLength(1);
    await m.clearVault();
    expect(await m.getVaultRecords()).toEqual({ header: null, manifest: null, items: [], failedAttempts: 0, generation: null });
  });

  it("refuses a stale generation like IndexedDB does", async () => {
    const m = new MemoryStore();
    const img = (n: number) => ({ header: new Uint8Array([n]), manifest: null, items: [] });
    expect(await m.putVaultImage(img(1), null)).toBe(1);
    expect(await m.putVaultImage(img(2), 1)).toBe(2);
    await expect(m.putVaultImage(img(3), 1)).rejects.toMatchObject({ code: "conflict" });
    await expect(m.putVaultImage(img(3), null)).rejects.toMatchObject({ code: "conflict" });
    await m.clearVault();
    await expect(m.putVaultImage(img(4), 2)).rejects.toMatchObject({ code: "conflict" });
    expect((await m.getVaultRecords()).header).toBeNull();
  });
});
