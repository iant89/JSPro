import { describe, expect, it } from "vitest";
import { ProjectServiceError } from "../../src/services/files/ProjectService";
import { makeServices } from "./helpers";

describe("ProjectService", () => {
  it("creates a starter project on first run, with the entry file set and all files cached", async () => {
    const { projects, files } = makeServices();
    const project = await projects.init();
    expect(project.name).toBe("My First Project");
    expect(projects.activeProjectId).toBe(project.id);
    expect(files.list().map((f) => f.name)).toEqual(["main.ts", "index.html", "styles.css"]);
    expect(projects.get(project.id)?.entryFileId).toBe(files.list()[0]!.id);
  });

  it("reopens the most recently updated project, or the preferred one", async () => {
    const s = makeServices();
    const a = await s.projects.create("A");
    const b = await s.projects.create("B");
    await s.projects.rename(a.id, "A2"); // A is now the newest
    const again = s.reopen();
    expect((await again.projects.init()).id).toBe(a.id);
    const third = s.reopen();
    expect((await third.projects.init(b.id)).id).toBe(b.id);
  });

  it("supports several projects with separate files, and switching keeps unsaved edits", async () => {
    const { projects, files, db } = makeServices();
    const a = await projects.create("A");
    const b = await projects.create("B");
    await projects.open(a.id);
    const fa = await files.createFile(a.id, null, "a.js", "A");
    files.update(fa.id, "A edited");
    await projects.open(b.id);
    expect(files.list()).toEqual([]);
    expect(files.get(fa.id)).toBeUndefined(); // previous project left the cache
    expect(files.dirtyIds()).toEqual([]);
    expect(((await db.getFile(fa.id)) as { content: string }).content).toBe("A edited");
    await files.createFile(b.id, null, "same.js");
    await projects.open(a.id);
    expect(files.list().map((f) => f.name)).toEqual(["a.js"]);
  });

  it("renames and validates project names", async () => {
    const { projects } = makeServices();
    const p = await projects.create("  Spaced  ");
    expect(p.name).toBe("Spaced");
    await expect(projects.rename(p.id, "New")).resolves.toMatchObject({ name: "New" });
    await expect(projects.rename(p.id, "   ")).rejects.toMatchObject({ code: "empty-name" });
    await expect(projects.create("x".repeat(101))).rejects.toBeInstanceOf(ProjectServiceError);
  });

  it("deletes a project and its files only after confirmation", async () => {
    const declined = makeServices({ answer: false });
    const keep = await declined.projects.init();
    await expect(declined.projects.delete(keep.id)).resolves.toBe(false);
    expect(declined.projects.get(keep.id)).toBeDefined();
    expect((await declined.db.listFiles(keep.id)).length).toBe(3);

    const s = makeServices();
    const first = await s.projects.init();
    const second = await s.projects.create("Second");
    await expect(s.projects.delete(first.id)).resolves.toBe(true);
    expect(s.requests).toEqual([{ kind: "delete-project", name: "My First Project", fileCount: 3 }]);
    expect(await s.db.listFiles(first.id)).toEqual([]);
    expect(s.projects.list().map((p) => p.id)).toEqual([second.id]);
    expect(s.projects.activeProjectId).toBe(second.id); // fell back to the remaining project
  });

  it("clears the entry file when that file is deleted", async () => {
    const { projects, files } = makeServices();
    const p = await projects.init();
    const entry = projects.get(p.id)!.entryFileId!;
    await files.delete(entry);
    await new Promise((r) => setTimeout(r, 20));
    expect(projects.get(p.id)?.entryFileId).toBeNull();
  });

  it("reports an unknown project", async () => {
    const { projects } = makeServices();
    await expect(projects.open("nope" as never)).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("project templates", () => {
  it("every template can be created as a project and its entry resolves", async () => {
    const { PROJECT_TEMPLATES } = await import("../../src/services/templates");
    const { resolveEntry } = await import("../../src/services/execution/entryFile");
    const s = makeServices();
    for (const t of PROJECT_TEMPLATES) {
      const project = await s.projects.create(`from ${t.id}`);
      const created = await s.files.createFromPaths(project.id, t.files());
      expect(created.length).toBe(t.files().length);
      if (t.entryPath !== null && /\.(ts|tsx|js|jsx)$/.test(t.entryPath)) {
        expect(resolveEntry(t.files().map((f) => f.path), t.entryPath, null).ok).toBe(true);
      }
    }
  });
});
