import { describe, expect, it } from "vitest";
import { asRequestId } from "../../src/types/ids";
import type { CompilerRequest, VirtualFile } from "../../src/types/protocol";
import { CompilerClient, CompilerError, type WorkerLike } from "../../src/services/diagnostics/CompilerClient";
import { handleRequest } from "../../src/services/diagnostics/compiler.worker";
import { buildModuleGraph, rewriteSpecifiers } from "../../src/services/execution/moduleResolver";
import { findRelativeImports, resolveRelative, transpileProject } from "../../src/services/diagnostics/transpile";

const f = (path: string, content: string): VirtualFile => ({ fileId: path, path, content });

describe("transpileProject", () => {
  it("strips types, targets ES2022 and returns a source map", () => {
    const { modules, diagnostics } = transpileProject(
      [f("main.ts", "const x: number = 1;\nclass A { #p = 1 }\nexport { x };\n")],
      "main.ts",
    );
    expect(diagnostics).toEqual([]);
    expect(modules[0]?.code).not.toContain(": number");
    expect(modules[0]?.code).toContain("#p");
    expect(modules[0]?.code).not.toContain("sourceMappingURL");
    expect(JSON.parse(modules[0]?.sourceMap ?? "{}").version).toBe(3);
  });

  it("follows relative imports across folders and ignores bare/unreachable files", () => {
    const files = [
      f("main.ts", `import { a } from "./lib/a";\nimport x from "https://cdn/x.js";\nconsole.log(a);`),
      f("lib/a.ts", `export { b as a } from "../b.js";\nconst m = import("./c");`),
      f("b.js", "export const b = 1;"),
      f("lib/c.mjs", "export default 1"),
      f("unused.ts", "export const u = 1"),
      f("notes.json", "{}"),
    ];
    const { modules } = transpileProject(files, "main.ts");
    expect(modules.map((m) => m.path).sort()).toEqual(["b.js", "lib/a.ts", "lib/c.mjs", "main.ts"]);
    expect(modules.find((m) => m.path === "main.ts")?.relativeImports).toEqual(["./lib/a"]);
    expect(modules.find((m) => m.path === "lib/a.ts")?.relativeImports).toEqual(["../b.js", "./c"]);
  });

  it("handles cycles without looping", () => {
    const files = [f("a.js", `import "./b.js"`), f("b.js", `import "./a.js"`)];
    expect(transpileProject(files, "a.js").modules).toHaveLength(2);
  });

  it("transpiles tsx and jsx with the classic JSX transform", () => {
    const { modules } = transpileProject(
      [f("a.tsx", `import "./b.jsx";\nconst e = <div id="x">hi</div>;`), f("b.jsx", "export const y = <p/>;")],
      "a.tsx",
    );
    expect(modules[0]?.code).toContain('React.createElement("div"');
    expect(modules[1]?.code).toContain("React.createElement");
  });

  it("reports syntax errors as diagnostics", () => {
    const { diagnostics } = transpileProject([f("a.ts", "const = ;")], "a.ts");
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0]).toMatchObject({ category: "error", source: "parser", fileId: "a.ts" });
    expect(diagnostics[0]?.startOffset).toBeTypeOf("number");
  });

  it("rejects missing or non-runnable entries", () => {
    expect(() => transpileProject([f("a.ts", "")], "nope.ts")).toThrow(/not found/);
    expect(() => transpileProject([f("a.css", "")], "a.css")).toThrow(/not runnable/);
  });

  it("resolves extensions, index files and rejects escapes", () => {
    const known = new Set(["a/b.ts", "a/c/index.js", "x.js"]);
    expect(resolveRelative("a/main.ts", "./b", known)).toBe("a/b.ts");
    expect(resolveRelative("a/main.ts", "./c", known)).toBe("a/c/index.js");
    expect(resolveRelative("a/main.ts", "../x.js", known)).toBe("x.js");
    expect(resolveRelative("a/main.ts", "../../x.js", known)).toBeNull();
    expect(findRelativeImports(`import "react"; import "./r";`)).toEqual(["./r"]);
  });
});

describe("worker handler", () => {
  it("returns typed errors", () => {
    const base = { id: asRequestId("1") };
    const bad = handleRequest({ ...base, type: "transpile", files: [], entryPath: "x.ts", instrument: false });
    expect(bad).toMatchObject({ type: "compilerError", id: "1" });
    // Instrumentation is available since P5-01; the full behavior is covered in instrument.test.ts.
    const inst = handleRequest({ ...base, type: "transpile", files: [f("x.ts", "let a = 1;")], entryPath: "x.ts", instrument: true });
    expect(inst.type).toBe("transpileResult");
    expect(handleRequest({ ...base, type: "format" } as CompilerRequest).type).toBe("compilerError");
  });
});

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike["onmessage"] = null;
  onerror: WorkerLike["onerror"] = null;
  terminated = false;
  sent: CompilerRequest[] = [];
  postMessage(m: unknown) {
    const req = m as CompilerRequest;
    this.sent.push(req);
    if (this.auto) queueMicrotask(() => this.onmessage?.({ data: handleRequest(req) } as MessageEvent));
  }
  terminate() {
    this.terminated = true;
  }
  constructor(private auto = true) {}
}

describe("CompilerClient", () => {
  it("starts the worker lazily and round-trips transpile", async () => {
    let created = 0;
    const w = new FakeWorker();
    const client = new CompilerClient(() => (created++, w));
    expect(created).toBe(0);
    const res = await client.transpile([f("m.ts", "export const a: 1 = 1")], "m.ts");
    expect(res.modules[0]?.path).toBe("m.ts");
    await client.transpile([f("m.ts", "1")], "m.ts");
    expect(created).toBe(1);
    expect(new Set(w.sent.map((r) => r.id)).size).toBe(2);
  });

  it("rejects on error responses", async () => {
    const client = new CompilerClient(() => new FakeWorker());
    await expect(client.transpile([], "x.ts")).rejects.toBeInstanceOf(CompilerError);
  });

  it("dispose terminates, rejects in-flight and blocks further use", async () => {
    const w = new FakeWorker(false);
    const client = new CompilerClient(() => w);
    const p = client.transpile([f("m.ts", "1")], "m.ts");
    client.dispose();
    await expect(p).rejects.toThrow(/disposed/);
    expect(w.terminated).toBe(true);
    await expect(client.transpile([], "m.ts")).rejects.toThrow(/disposed/);
  });

  it("recovers from a crashed worker with a fresh one", async () => {
    const dead = new FakeWorker(false);
    const live = new FakeWorker();
    const workers = [dead, live];
    const client = new CompilerClient(() => workers.shift() as FakeWorker);
    const p = client.transpile([f("m.ts", "1")], "m.ts");
    dead.onerror?.({ message: "boom" } as ErrorEvent);
    await expect(p).rejects.toThrow(/crashed/);
    expect(dead.terminated).toBe(true);
    await expect(client.transpile([f("m.ts", "1")], "m.ts")).resolves.toBeTruthy();
  });
});

describe("transpileProject: CommonJS (.cjs)", () => {
  const files = [
    f("main.cjs", `const { add } = require("./lib/math");\nconst cfg = require("./lib/cfg.cjs");\nmodule.exports = { sum: add(1, 2), cfg, file: __filename, dir: __dirname };`),
    f("lib/math.cjs", `exports.add = (a, b) => a + b;`),
    f("lib/cfg.cjs", `module.exports = "cfg";`),
    f("esm.js", `export const x = 1;`),
  ];

  it("treats .cjs as a runnable entry and follows require() as a relative import", () => {
    const { modules } = transpileProject(files, "main.cjs");
    expect(modules.map((m) => m.path).sort()).toEqual(["lib/cfg.cjs", "lib/math.cjs", "main.cjs"]);
    expect(resolveRelative("main.cjs", "./lib/math", new Set(["lib/math.cjs"]))).toBe("lib/math.cjs");
  });

  it("rewrites only the hoisted imports, leaving require() literals as written", () => {
    const main = transpileProject(files, "main.cjs").modules.find((m) => m.path === "main.cjs");
    expect(main?.importRanges.map((r) => r.specifier)).toEqual(["./lib/math", "./lib/cfg.cjs"]);
    expect(main?.code).toContain('require("./lib/math")');
  });

  it("runs end to end with module.exports, exports, __filename and ES default import", async () => {
    const { modules } = transpileProject([...files, f("entry.mjs", `import m from "./main.cjs"; globalThis.__out = m;`)], "entry.mjs");
    const graph = buildModuleGraph(modules, "entry.mjs");
    const urls = new Map<string, string>();
    for (const node of graph.order) {
      const code = rewriteSpecifiers(node, (t) => urls.get(t) as string);
      urls.set(node.module.path, `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
    }
    await import(/* @vite-ignore */ urls.get("entry.mjs") as string);
    expect((globalThis as { __out?: unknown }).__out).toEqual({ sum: 3, cfg: "cfg", file: "/main.cjs", dir: "/" });
  });

  it("reports unsupported require() clearly", async () => {
    const { modules } = transpileProject(
      [f("a.cjs", `let m = ""; for (const s of ["fs", "./esm.js"]) { try { require(s); } catch (e) { m += e.message + "|"; } }\nglobalThis.__err = m;`), f("esm.js", "export const x = 1;")],
      "a.cjs",
    );
    const code = modules[0]!.code;
    await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
    expect((globalThis as { __err?: string }).__err).toContain("Cannot find module 'fs'");
  });
});
