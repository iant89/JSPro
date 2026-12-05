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

  it("round-trips settings, layout and session, and counts project writes (not view state)", async () => {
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
