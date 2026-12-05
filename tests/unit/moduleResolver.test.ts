import { describe, expect, it } from "vitest";
import { asRequestId, asRunId } from "../../src/types/ids";
import type { RunRequest, TranspiledModule } from "../../src/types/protocol";
import { buildModuleGraph, ModuleGraphError, rewriteSpecifiers } from "../../src/services/execution/moduleResolver";
import { runModules, type RunEnvironment } from "../../src/services/execution/runModules";
import { startExecutionWorker, type ExecutionWorkerLike } from "../../src/services/execution/ExecutionWorkerClient";
import { transpileProject } from "../../src/services/diagnostics/transpile";

function mod(path: string, code: string, imports: string[] = []): TranspiledModule {
  const importRanges = imports.map((specifier) => {
    const start = code.indexOf(`"${specifier}"`);
    return { specifier, start, end: start + specifier.length + 2 };
  });
  return { path, code, relativeImports: imports, importRanges };
}

describe("buildModuleGraph", () => {
  it("orders leaves first across folders and resolves ../ and index files", () => {
    const m = [
      mod("main.ts", `import "./lib/a"; import "./util";`, ["./lib/a", "./util"]),
      mod("lib/a.js", `import "../util";`, ["../util"]),
      mod("util/index.js", `export const x = 1;`),
    ];
    const g = buildModuleGraph(m, "main.ts");
    expect(g.order.map((n) => n.module.path)).toEqual(["util/index.js", "lib/a.js", "main.ts"]);
    expect(g.order[2]?.deps.get("./util")).toBe("util/index.js");
  });

  it("visits a shared dependency once", () => {
    const m = [
      mod("m.js", `import "./a.js"; import "./b.js";`, ["./a.js", "./b.js"]),
      mod("a.js", `import "./c.js";`, ["./c.js"]),
      mod("b.js", `import "./c.js";`, ["./c.js"]),
      mod("c.js", ``),
    ];
    const paths = buildModuleGraph(m, "m.js").order.map((n) => n.module.path);
    expect(paths).toEqual(["c.js", "a.js", "b.js", "m.js"]);
  });

  it("reports a cycle with the chain", () => {
    const m = [mod("a.js", `import "./b.js";`, ["./b.js"]), mod("b.js", `import "./a.js";`, ["./a.js"])];
    expect(() => buildModuleGraph(m, "a.js")).toThrowError(/a\.js → b\.js → a\.js/);
    try {
      buildModuleGraph(m, "a.js");
    } catch (e) {
      expect((e as ModuleGraphError).reason).toBe("cycle");
    }
  });

  it("reports a self import as a cycle", () => {
    expect(() => buildModuleGraph([mod("a.js", `import "./a.js";`, ["./a.js"])], "a.js")).toThrowError(/Circular/);
  });

  it("reports unresolved specifiers with the importer", () => {
    const m = [mod("a.js", `import "./nope.js";`, ["./nope.js"])];
    expect(() => buildModuleGraph(m, "a.js")).toThrowError('Cannot find module "./nope.js" imported from a.js');
  });

  it("reports a missing entry", () => {
    expect(() => buildModuleGraph([], "main.ts")).toThrowError(/Entry module not found/);
  });

  it("ignores unreachable modules, even ones that would cycle", () => {
    const m = [mod("main.js", ``), mod("x.js", `import "./y.js";`, ["./y.js"]), mod("y.js", `import "./x.js";`, ["./x.js"])];
    expect(buildModuleGraph(m, "main.js").order).toHaveLength(1);
  });
});

describe("rewriteSpecifiers", () => {
  it("replaces only the recorded ranges, leaving look-alike strings and comments alone", () => {
    const code = `import { a } from "./a";\n// import "./a"\nconst s = 'from "./a"';\nawait import("./a");`;
    const real = transpileProject(
      [
        { fileId: "1", path: "m.js", content: code },
        { fileId: "2", path: "a.js", content: "export const a = 1;" },
      ],
      "m.js",
    ).modules.find((x) => x.path === "m.js") as TranspiledModule;
    const out = rewriteSpecifiers({ module: real, deps: new Map([["./a", "a.js"]]) }, () => "blob:X");
    expect(out).toContain(`from "blob:X"`);
    expect(out).toContain(`import("blob:X")`);
    expect(out).toContain(`// import "./a"`);
    expect(out).toContain(`'from "./a"'`);
  });

  it("rewrites ../ specifiers and keeps non-relative ones", () => {
    const files = [
      { fileId: "1", path: "d/m.ts", content: `import x from "../u";\nimport y from "https://cdn/y.js";\nconsole.log(x, y);` },
      { fileId: "2", path: "u.ts", content: "export default 1;" },
    ];
    const m = transpileProject(files, "d/m.ts").modules.find((x) => x.path === "d/m.ts") as TranspiledModule;
    const out = rewriteSpecifiers({ module: m, deps: new Map([["../u", "u.ts"]]) }, () => "blob:U");
    expect(out).toContain(`"blob:U"`);
    expect(out).toContain(`"https://cdn/y.js"`);
  });

  it("throws when a dependency has no recorded range", () => {
    const m: TranspiledModule = { path: "a.js", code: `import "./b";`, relativeImports: ["./b"], importRanges: [] };
    expect(() => rewriteSpecifiers({ module: m, deps: new Map([["./b", "b.js"]]) }, () => "x")).toThrowError(/escape/);
  });
});

function fakeEnv(opts: { importFails?: Error } = {}) {
  const created: string[] = [];
  const revoked: string[] = [];
  const codes = new Map<string, string>();
  const events: string[] = [];
  const env: RunEnvironment = {
    createBlobUrl: (code) => {
      const url = `blob:${created.length}`;
      created.push(url);
      codes.set(url, code);
      return url;
    },
    revokeBlobUrl: (u) => void revoked.push(u),
    importModule: async (u) => {
      events.push(`import:${u}`);
      if (opts.importFails) throw opts.importFails;
    },
    now: () => 0,
    onReady: () => void events.push("ready"),
    onError: (e) => void events.push(`error:${e.kind}`),
  };
  return { env, created, revoked, codes, events };
}

const req = (modules: TranspiledModule[], entryPath: string): RunRequest => ({
  type: "run",
  id: asRequestId("r1"),
  runId: asRunId("run1"),
  modules,
  entryPath,
});

describe("runModules", () => {
  const files = [
    { fileId: "1", path: "main.ts", content: `import { a } from "./lib/a";\nconsole.log(a);` },
    { fileId: "2", path: "lib/a.ts", content: `import { b } from "../b";\nexport const a: number = b;` },
    { fileId: "3", path: "b.ts", content: `export const b = 1;` },
  ];

  it("creates URLs leaf-first, links them, imports the entry, and keeps them alive for later dynamic imports", async () => {
    const { modules } = transpileProject(files, "main.ts");
    const t = fakeEnv();
    const result = await runModules(req(modules, "main.ts"), t.env);
    expect(result.status).toBe("Completed");
    expect(t.created).toHaveLength(3);
    expect(t.codes.get("blob:1")).toContain(`"blob:0"`); // lib/a imports b
    expect(t.codes.get("blob:2")).toContain(`"blob:1"`); // main imports lib/a
    expect(t.events).toEqual(["ready", "import:blob:2"]);
    expect(t.revoked).toEqual([]);
  });

  it("reports a failed run when the entry throws but keeps URLs alive", async () => {
    const { modules } = transpileProject(files, "main.ts");
    const t = fakeEnv({ importFails: new TypeError("boom") });
    const result = await runModules(req(modules, "main.ts"), t.env);
    expect(result.status).toBe("Failed");
    expect(result.error?.message).toBe("boom");
    expect(t.revoked).toEqual([]);
    expect(t.events).toContain("error:exception");
  });

  it("fails on a cycle before creating or importing anything, as module-resolution", async () => {
    const m = [mod("a.js", `import "./b.js";`, ["./b.js"]), mod("b.js", `import "./a.js";`, ["./a.js"])];
    const t = fakeEnv();
    const result = await runModules(req(m, "a.js"), t.env);
    expect(result.status).toBe("Failed");
    expect(result.error?.kind).toBe("module-resolution");
    expect(t.created).toHaveLength(0);
    expect(t.events).toEqual(["error:module-resolution"]);
  });

  it("revokes URLs created so far if a later module cannot be rewritten", async () => {
    const m = [
      mod("m.js", `import "./a.js";`, ["./a.js"]),
      { path: "a.js", code: `import "./c.js";`, relativeImports: ["./c.js"], importRanges: [] },
      mod("c.js", ``),
    ];
    const t = fakeEnv();
    const result = await runModules(req(m, "m.js"), t.env);
    expect(result.error?.kind).toBe("module-resolution");
    expect(t.revoked).toEqual(t.created);
    expect(t.created).toHaveLength(1);
  });
});

describe("type-only imports", () => {
  it("ignores erased type imports for reachability, ranges and cycles", () => {
    const files = [
      { fileId: "1", path: "a.ts", content: `import type { B } from "./b";\nimport { U } from "./types2";\nexport const a: B | U = 1 as never;\nconsole.log(a);` },
      { fileId: "2", path: "b.ts", content: `import type { a } from "./a";\nexport type B = typeof a;` },
      { fileId: "3", path: "types2.ts", content: `export type U = string;` },
    ];
    const out = transpileProject(files, "a.ts");
    expect(out.modules.map((m) => m.path)).toEqual(["a.ts"]);
    const a = out.modules[0] as TranspiledModule;
    expect(a.relativeImports).toEqual([]);
    expect(a.importRanges).toEqual([]);
    expect(buildModuleGraph(out.modules, "a.ts").order).toHaveLength(1);
  });
});

describe("startExecutionWorker", () => {
  it("forwards events, keeps the worker alive after runFinished, and terminates idempotently", () => {
    let terminated = 0;
    const w: ExecutionWorkerLike = {
      postMessage: () => undefined,
      terminate: () => void terminated++,
      onmessage: null,
      onerror: null,
    };
    const seen: string[] = [];
    const h = startExecutionWorker(req([], "m.js"), (e) => seen.push(e.type), () => seen.push("crash"), () => w);
    w.onmessage?.({ data: { type: "ready", id: asRequestId("1"), runId: asRunId("run1") } } as MessageEvent);
    expect(terminated).toBe(0);
    h.terminate();
    h.terminate();
    w.onmessage?.({ data: { type: "ready", id: asRequestId("2"), runId: asRunId("run1") } } as MessageEvent);
    expect(terminated).toBe(1);
    expect(seen).toEqual(["ready"]);
  });

  it("reports a crash once and terminates", () => {
    let terminated = 0;
    const w: ExecutionWorkerLike = { postMessage: () => undefined, terminate: () => void terminated++, onmessage: null, onerror: null };
    const seen: string[] = [];
    startExecutionWorker(req([], "m.js"), () => undefined, (m) => seen.push(m), () => w);
    w.onerror?.({ message: "bad" } as ErrorEvent);
    w.onerror?.({ message: "again" } as ErrorEvent);
    expect(seen).toEqual(["bad"]);
    expect(terminated).toBe(1);
  });
});
