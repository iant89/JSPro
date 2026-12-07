import { describe, expect, it } from "vitest";
import { AnalysisSession } from "../../src/services/diagnostics/analyze";
import { resolveEntry } from "../../src/services/execution/entryFile";
import { transpileProject } from "../../src/services/diagnostics/transpile";
import { checkName } from "../../src/services/files/names";
import { DEFAULT_STARTER_FILES } from "../../src/services/files/ProjectService";
import { parseUserscript } from "../../src/services/export/userscriptMetadata";
import { FILE_TEMPLATES, PROJECT_TEMPLATES, STARTER_TEMPLATE, fileTemplatesFor, toPascalCase } from "../../src/services/templates";

const SCRIPT = /\.(ts|tsx|js|jsx|mjs)$/;

describe("file templates", () => {
  it("have unique ids, LF-only text and a name-valid default file", () => {
    expect(new Set(FILE_TEMPLATES.map((t) => t.id)).size).toBe(FILE_TEMPLATES.length);
    for (const t of FILE_TEMPLATES) {
      expect(t.content("sample")).not.toContain("\r");
      if (t.extension !== "") expect(checkName(`sample${t.extension}`, "file"), t.id).toBeNull();
    }
  });

  it("every script template transpiles with no syntax errors", () => {
    for (const t of FILE_TEMPLATES) {
      const name = `sample${t.extension}`;
      if (!SCRIPT.test(name)) continue;
      const { diagnostics } = transpileProject([{ fileId: "1", path: name, content: t.content("sample") }], name);
      expect(diagnostics, t.id).toEqual([]);
    }
  });

  it("no script template starts with an error or warning in Problems", async () => {
    // URL imports (React from esm.sh) are reported as information by design; anything stronger is a template bug.
    const session = new AnalysisSession();
    for (const t of FILE_TEMPLATES) {
      const path = `sample${t.extension}`;
      if (!SCRIPT.test(path)) continue;
      session.setFiles([{ fileId: "1", path, content: t.content("sample") }]);
      const { diagnostics } = await session.analyze(["1"]);
      expect(diagnostics.filter((d) => d.category !== "information").map((d) => d.message), t.id).toEqual([]);
    }
    for (const t of PROJECT_TEMPLATES) {
      const files = t.files().map((f, i) => ({ fileId: String(i), path: f.path, content: f.content }));
      session.setFiles(files);
      const { diagnostics } = await session.analyze(files.map((f) => f.fileId));
      expect(diagnostics.filter((d) => d.category !== "information").map((d) => d.message), t.id).toEqual([]);
    }
  }, 60_000);

  it("userscript templates carry a metadata block that parses", () => {
    for (const id of ["userscript-js", "userscript-ts"]) {
      const text = FILE_TEMPLATES.find((t) => t.id === id)!.content("tool");
      expect(parseUserscript(text)?.directives.some((d) => d.key === "name" && d.value === "tool")).toBe(true);
    }
  });

  it("names exports after the base name, safely", () => {
    expect(toPascalCase("my-widget")).toBe("MyWidget");
    expect(toPascalCase("1st")).toBe("_1st");
    expect(toPascalCase("---")).toBe("Component");
    expect(FILE_TEMPLATES.find((t) => t.id === "ts-class")!.content("my-widget")).toContain("class MyWidget");
  });

  it("filters by extension, always keeping Blank", () => {
    expect(fileTemplatesFor().length).toBe(FILE_TEMPLATES.length);
    expect(fileTemplatesFor(".").length).toBe(FILE_TEMPLATES.length);
    const ts = fileTemplatesFor("ts").map((t) => t.id);
    expect(ts).toContain("blank");
    expect(ts).toContain("ts-class");
    expect(ts).not.toContain("css");
    expect(fileTemplatesFor(".user.js").map((t) => t.id)).toEqual(["blank", "userscript-js"]);
    expect(fileTemplatesFor(".json").map((t) => t.id)).toEqual(["blank", "json"]);
  });
});

describe("project templates", () => {
  it("the starter keeps the exact bytes first-run projects have always had", () => {
    expect(DEFAULT_STARTER_FILES).toEqual(STARTER_TEMPLATE.files());
    expect(STARTER_TEMPLATE.files()).toEqual([
      { path: "main.ts", content: `// Welcome to JSPro\nconst greeting: string = "Hello, JSPro!";\nconsole.log(greeting);\n` },
      {
        path: "index.html",
        content: `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="styles.css" />\n  </head>\n  <body>\n    <h1>Hello</h1>\n  </body>\n</html>\n`,
      },
      { path: "styles.css", content: `body {\n  margin: 0;\n  font-family: system-ui, sans-serif;\n}\n` },
    ]);
  });

  it("returns fresh entries each call", () => {
    const a = STARTER_TEMPLATE.files();
    a[0]!.content = "changed";
    expect(STARTER_TEMPLATE.files()[0]!.content).not.toBe("changed");
  });

  for (const t of PROJECT_TEMPLATES) {
    it(`${t.id}: valid names, existing entry, scripts transpile`, () => {
      const files = t.files();
      const paths = files.map((f) => f.path);
      expect(new Set(paths.map((p) => p.toLowerCase())).size).toBe(paths.length);
      for (const p of paths) for (const [i, seg] of p.split("/").entries()) {
        expect(checkName(seg, i === p.split("/").length - 1 ? "file" : "folder"), p).toBeNull();
      }
      if (t.entryPath === null) {
        expect(files).toEqual([]);
        return;
      }
      expect(paths).toContain(t.entryPath);
      const virtual = files.map((f, i) => ({ fileId: String(i), path: f.path, content: f.content }));
      for (const f of virtual) {
        if (!SCRIPT.test(f.path)) continue;
        expect(transpileProject(virtual, f.path).diagnostics, f.path).toEqual([]);
      }
      if (SCRIPT.test(t.entryPath)) {
        // The path Run takes: resolved entry, then the module graph reached through relative imports.
        expect(resolveEntry(paths, t.entryPath, null)).toEqual({ ok: true, path: t.entryPath });
        const { modules } = transpileProject(virtual, t.entryPath);
        for (const m of modules) for (const spec of m.relativeImports) expect(spec).toMatch(/^\.\.?\//);
        expect(modules.length).toBeGreaterThan(0);
      }
    });
  }
});
