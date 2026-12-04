import { describe, expect, it } from "vitest";
import { FileServiceError } from "../../src/services/files/FileService";
import type { FileId, ProjectId } from "../../src/types/ids";
import { makeServices } from "./helpers";

async function withProject(options?: Parameters<typeof makeServices>[0]) {
  const s = makeServices(options);
  const project = await s.projects.create("Demo");
  await s.projects.open(project.id);
  return { ...s, pid: project.id as ProjectId };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof FileServiceError ? e.code : `other:${String(e)}`;
  }
  return "none";
};

describe("FileService create", () => {
  it("creates files and folders and reads them back synchronously and from the database", async () => {
    const { files, db, pid } = await withProject();
    const src = await files.createFolder(pid, null, "src");
    const f = await files.createFile(pid, src.id, "main.ts", "export {};\n");
    expect(files.get(f.id)?.content).toBe("export {};\n");
    expect(files.pathOf(f.id)).toBe("src/main.ts");
    expect(files.findByPath(pid, "SRC/Main.ts")?.id).toBe(f.id);
    expect(await db.listFiles(pid)).toHaveLength(2);
  });

  it("rejects duplicate names among siblings, ignoring case, but allows the same name in another folder", async () => {
    const { files, pid } = await withProject();
    const a = await files.createFolder(pid, null, "a");
    await files.createFile(pid, null, "x.js");
    expect(await code(files.createFile(pid, null, "X.JS"))).toBe("duplicate");
    expect(await code(files.createFolder(pid, null, "x.js"))).toBe("duplicate");
    await expect(files.createFile(pid, a.id, "x.js")).resolves.toMatchObject({ name: "x.js" });
  });

  it("validates names, parents and the project", async () => {
    const { files, pid } = await withProject();
    const f = await files.createFile(pid, null, "x.js");
    expect(await code(files.createFile(pid, null, "bad/name.js"))).toBe("invalid-characters");
    expect(await code(files.createFile(pid, null, "readme.txt"))).toBe("unsupported-extension");
    expect(await code(files.createFile(pid, f.id, "y.js"))).toBe("not-a-folder");
    expect(await code(files.createFile(pid, "nope" as FileId, "y.js"))).toBe("not-found");
    expect(await code(files.createFile("other" as ProjectId, null, "y.js"))).toBe("project-not-loaded");
  });

  it("serializes concurrent creates so only one of two identical names wins", async () => {
    const { files, db, pid } = await withProject();
    const results = await Promise.allSettled([
      files.createFile(pid, null, "same.js"),
      files.createFile(pid, null, "Same.js"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.listFiles(pid)).toHaveLength(1);
  });

  it("createFromPaths makes missing folders atomically and refuses duplicates without writing", async () => {
    const { files, db, pid } = await withProject();
    const created = await files.createFromPaths(pid, [
      { path: "src/util/math.ts", content: "1" },
      { path: "src/index.ts", content: "2" },
    ]);
    expect(created.map((f) => files.pathOf(f.id))).toEqual(["src/util/math.ts", "src/index.ts"]);
    expect(files.nodesOf(pid).filter((n) => n.kind === "folder").map((n) => n.name).sort()).toEqual(["src", "util"]);

    const before = (await db.listFiles(pid)).length;
    expect(
      await code(files.createFromPaths(pid, [{ path: "ok.js", content: "" }, { path: "src/index.ts", content: "" }])),
    ).toBe("duplicate");
    expect(await code(files.createFromPaths(pid, [{ path: "src/index.ts/deeper.js", content: "" }]))).toBe("not-a-folder");
    expect(await code(files.createFromPaths(pid, [{ path: "bad.txt", content: "" }]))).toBe("unsupported-extension");
    expect(await db.listFiles(pid)).toHaveLength(before);
    expect(files.findByPath(pid, "ok.js")).toBeUndefined();
  });
});

describe("FileService rename", () => {
  it("renames, keeps content, and moves paths of children with a renamed folder", async () => {
    const { files, db, pid } = await withProject();
    const dir = await files.createFolder(pid, null, "lib");
    const f = await files.createFile(pid, dir.id, "a.js", "keep");
    await files.rename(dir.id, "vendor");
    expect(files.pathOf(f.id)).toBe("vendor/a.js");
    await files.rename(f.id, "b.js");
    expect(files.get(f.id)?.content).toBe("keep");
    expect((await db.getFile(f.id))?.name).toBe("b.js");
  });

  it("rejects clashes and invalid names but allows changing only the case of its own name", async () => {
    const { files, pid } = await withProject();
    const a = await files.createFile(pid, null, "a.js");
    await files.createFile(pid, null, "b.js");
    expect(await code(files.rename(a.id, "B.js"))).toBe("duplicate");
    expect(await code(files.rename(a.id, "a.txt"))).toBe("unsupported-extension");
    expect(await code(files.rename("missing" as FileId, "z.js"))).toBe("not-found");
    await expect(files.rename(a.id, "A.js")).resolves.toMatchObject({ name: "A.js" });
  });

  it("persists unsaved edits when a dirty file is renamed and leaves it clean", async () => {
    const { files, db, pid } = await withProject();
    const a = await files.createFile(pid, null, "a.js", "old");
    files.update(a.id, "new");
    expect(files.isDirty(a.id)).toBe(true);
    await files.rename(a.id, "c.js");
    expect(files.isDirty(a.id)).toBe(false);
    expect(((await db.getFile(a.id)) as { content: string }).content).toBe("new");
  });
});

describe("FileService delete", () => {
  it("asks first, and a declined confirmation deletes nothing", async () => {
    const { files, db, pid, requests } = await withProject({ answer: false });
    const f = await files.createFile(pid, null, "a.js");
    await expect(files.delete(f.id)).resolves.toBe(false);
    expect(requests).toEqual([{ kind: "delete-file", name: "a.js", path: "a.js" }]);
    expect(files.get(f.id)).toBeDefined();
    expect(await db.getFile(f.id)).toBeDefined();
  });

  it("deletes a folder with everything in it and reports the count to the confirmation", async () => {
    const { files, db, pid, requests } = await withProject();
    const dir = await files.createFolder(pid, null, "src");
    const sub = await files.createFolder(pid, dir.id, "deep");
    const f1 = await files.createFile(pid, dir.id, "a.js");
    const f2 = await files.createFile(pid, sub.id, "b.js");
    const keep = await files.createFile(pid, null, "keep.js");
    const deleted: FileId[] = [];
    files.subscribe((e) => e.type === "deleted" && deleted.push(...e.ids));
    files.update(f2.id, "dirty");

    await expect(files.delete(dir.id)).resolves.toBe(true);
    expect(requests[0]).toEqual({ kind: "delete-folder", name: "src", path: "src", descendantCount: 3 });
    expect(new Set(deleted)).toEqual(new Set([dir.id, sub.id, f1.id, f2.id]));
    expect(files.nodesOf(pid).map((n) => n.id)).toEqual([keep.id]);
    expect((await db.listFiles(pid)).map((n) => n.id)).toEqual([keep.id]);
    expect(files.dirtyIds()).toEqual([]);
  });

  it("declines everything when no confirmation handler is registered", async () => {
    const { files, gate, pid } = await withProject();
    const f = await files.createFile(pid, null, "a.js");
    gate.setHandler(async () => true)(); // register then remove
    await expect(files.delete(f.id)).resolves.toBe(false);
    expect(files.get(f.id)).toBeDefined();
  });

  it("treats a handler that throws as a refusal", async () => {
    const { files, gate, pid } = await withProject();
    const f = await files.createFile(pid, null, "a.js");
    gate.setHandler(async () => {
      throw new Error("dialog crashed");
    });
    await expect(files.delete(f.id)).resolves.toBe(false);
  });
});

describe("FileService dirty tracking and saving", () => {
  it("is a synchronous DocumentSource: update is visible immediately and persists on save", async () => {
    const { files, db, pid } = await withProject();
    const f = await files.createFile(pid, null, "a.js", "one");
    files.update(f.id, "two");
    expect(files.get(f.id)?.content).toBe("two");
    expect(files.list().map((d) => d.id)).toEqual([f.id]);
    expect(((await db.getFile(f.id)) as { content: string }).content).toBe("one");
    await files.save(f.id);
    expect(files.isDirty(f.id)).toBe(false);
    expect(((await db.getFile(f.id)) as { content: string }).content).toBe("two");
  });

  it("keeps the file dirty when saving fails", async () => {
    const { files, db, pid } = await withProject();
    const f = await files.createFile(pid, null, "a.js", "one");
    files.update(f.id, "two");
    const original = db.putFile.bind(db);
    db.putFile = () => Promise.reject(new Error("quota"));
    await expect(files.save(f.id)).rejects.toThrow("quota");
    expect(files.isDirty(f.id)).toBe(true);
    db.putFile = original;
    await files.saveDirty();
    expect(files.isDirty(f.id)).toBe(false);
  });

  it("stays dirty when edited again while the write is in flight", async () => {
    const { files, db, pid } = await withProject();
    const f = await files.createFile(pid, null, "a.js", "one");
    files.update(f.id, "two");
    const original = db.putFile.bind(db);
    db.putFile = async (node) => {
      files.update(f.id, "three");
      await original(node);
    };
    await files.save(f.id);
    expect(files.isDirty(f.id)).toBe(true);
    expect(files.get(f.id)?.content).toBe("three");
  });

  it("ignores no-op updates and unknown files", async () => {
    const { files, pid } = await withProject();
    const f = await files.createFile(pid, null, "a.js", "one");
    files.update(f.id, "one");
    files.update("nope" as FileId, "x");
    expect(files.dirtyIds()).toEqual([]);
  });

  it("restores everything from IndexedDB after a reload", async () => {
    const { files, projects, pid, reopen } = await withProject();
    const dir = await files.createFolder(pid, null, "src");
    const f = await files.createFile(pid, dir.id, "a.js", "saved");
    files.update(f.id, "edited");
    await files.saveDirty();
    const again = reopen();
    const project = await again.projects.init(projects.activeProjectId);
    expect(project.id).toBe(pid);
    expect(again.files.findByPath(pid, "src/a.js")).toMatchObject({ content: "edited" });
  });
});
