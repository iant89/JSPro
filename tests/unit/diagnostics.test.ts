import { beforeAll, describe, expect, it, vi } from "vitest";
import { AnalysisSession } from "../../src/services/diagnostics/analyze";
import { createHandler } from "../../src/services/diagnostics/compiler.worker";
import { diagnosticFingerprint } from "../../src/services/diagnostics/DiagnosticFingerprint";
import { DiagnosticService, type DiagnosticsCompiler } from "../../src/services/diagnostics/DiagnosticService";
import { LibCache, libReferences } from "../../src/services/diagnostics/libs";
import { createAppStore, diagnosticsActions } from "../../src/app/appStore";
import { asRequestId } from "../../src/types/ids";
import type { Diagnostic } from "../../src/types/diagnostics";
import type { VirtualFile } from "../../src/types/protocol";

const f = (path: string, content: string): VirtualFile => ({ fileId: path, path, content });

describe("diagnosticFingerprint", () => {
  const base = { category: "error", code: "TS2304", fileId: "f1", message: "Cannot find name 'x'.", enclosingText: "const y = x + 1;", startLine: 5 } as const;

  it("is stable for the same input and ignores whitespace differences", () => {
    expect(diagnosticFingerprint(base)).toBe(diagnosticFingerprint({ ...base }));
    expect(diagnosticFingerprint({ ...base, enclosingText: "const  y =\n x + 1;" })).toBe(diagnosticFingerprint(base));
  });

  it("survives line shifts within a bucket but changes across buckets and for other identities", () => {
    expect(diagnosticFingerprint({ ...base, startLine: 8 })).toBe(diagnosticFingerprint(base));
    expect(diagnosticFingerprint({ ...base, startLine: 45 })).not.toBe(diagnosticFingerprint(base));
    expect(diagnosticFingerprint({ ...base, fileId: "f2" })).not.toBe(diagnosticFingerprint(base));
    expect(diagnosticFingerprint({ ...base, code: "TS2305" })).not.toBe(diagnosticFingerprint(base));
    expect(diagnosticFingerprint({ ...base, enclosingText: "const z = x;" })).not.toBe(diagnosticFingerprint(base));
  });

  it("takes no start offset", () => {
    expect(Object.keys(base)).not.toContain("startOffset");
  });
});

describe("libs", () => {
  it("finds lib references and loads them transitively once", async () => {
    expect(libReferences('/// <reference lib="es2015" />\n/// <reference lib="DOM.Iterable" />')).toEqual([
      "lib.es2015.d.ts",
      "lib.dom.iterable.d.ts",
    ]);
    const texts: Record<string, string> = { "lib.a.d.ts": '/// <reference lib="b" />', "lib.b.d.ts": "declare const b: 1;" };
    const loader = vi.fn(async (n: string) => texts[n]);
    const cache = new LibCache(loader, ["lib.a.d.ts", "lib.gone.d.ts"]);
    await Promise.all([cache.load(), cache.load()]);
    expect(cache.get("lib.b.d.ts")).toContain("const b");
    expect(cache.missingLibs).toEqual(["lib.gone.d.ts"]);
    expect(loader).toHaveBeenCalledTimes(3);
  });
});

describe("AnalysisSession (real ES2022 + DOM libs)", () => {
  let session: AnalysisSession;
  beforeAll(() => {
    session = new AnalysisSession();
  });
  const run = async (files: VirtualFile[]) => {
    session.setFiles(files);
    return (await session.analyze(files.map((x) => x.fileId))).diagnostics;
  };

  it("reports parser errors with exact ranges", async () => {
    const d = await run([f("a.ts", "const x = ;\n")]);
    const parser = d.filter((x) => x.source === "parser");
    expect(parser).toHaveLength(1);
    expect(parser[0]).toMatchObject({ category: "error", startLine: 1, startColumn: 11, endLine: 1, endColumn: 12 });
  }, 60_000);

  it("keeps strict implicit-any errors for TypeScript but not for JavaScript; JSX tags stay quiet", async () => {
    const d = await run([
      f("s.ts", "export function add(a, b) { return a + b; }\n"),
      f("s.js", "export function add(a, b) { return a + b; }\ntry { add(1, 2); } catch (e) { console.log(e.message); }\n"),
      f("v.tsx", "export const el = <div>hi</div>;\n"),
    ]);
    expect(d.filter((x) => x.fileId === "s.ts" && x.code === "TS7006")).toHaveLength(2);
    expect(d.filter((x) => x.fileId === "s.js" && x.category === "error")).toEqual([]);
    expect(d.filter((x) => x.fileId === "v.tsx" && x.code === "TS7026")).toEqual([]);
  }, 60_000);

  it("reports semantic errors in TS and, via checkJs, in JS; knows ES2022 and DOM globals", async () => {
    const d = await run([
      f("a.ts", 'const n: number = "s";\nconsole.log(document.title, [1].at(-1), new Map());\n'),
      f("b.js", "export const v = missing + 1;\n"),
    ]);
    const a = d.filter((x) => x.fileId === "a.ts");
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ source: "semantic", code: "TS2322", startLine: 1, startColumn: 7, endColumn: 8 });
    const b = d.filter((x) => x.fileId === "b.js");
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ source: "semantic", code: "TS2304", message: "Cannot find name 'missing'.", startColumn: 18 });
  }, 60_000);

  it("resolves relative imports across folders and flags a missing one", async () => {
    const d = await run([
      f("main.ts", 'import { a } from "./lib/a";\nimport { z } from "./nope";\nimport x from "https://cdn.example/x.js";\nconsole.log(a, z, x);\n'),
      f("lib/a.ts", "export const a = 1;\n"),
    ]);
    const msgs = d.map((x) => [x.code, x.category, x.startLine]);
    expect(msgs).toContainEqual(["TS2307", "error", 2]); // ./nope is a mistake
    expect(msgs).toContainEqual(["TS2307", "information", 3]); // URL import cannot be resolved here
    expect(msgs.filter((m) => m[2] === 1)).toEqual([]);
  }, 60_000);

  it("emits heuristic warnings: unused locals, unreachable code, empty blocks", async () => {
    const d = await run([
      f(
        "h.ts",
        [
          "function f() {",
          "  const unused = 1;",
          "  return 1;",
          "  console.log('never');",
          "}",
          "if (f()) {}",
          "try { f(); } catch (e) { /* ignored on purpose */ }",
          "const noop = () => {};",
          "export { noop };",
        ].join("\n"),
      ),
    ]);
    const h = d.filter((x) => x.source === "heuristic");
    expect(h.map((x) => x.startLine).sort()).toEqual([2, 4, 6]);
    expect(h.every((x) => x.category === "warning")).toBe(true);
    expect(h.find((x) => x.startLine === 6)?.message).toBe("Empty block.");
  }, 60_000);

  it("keeps fingerprints stable when code above shifts a problem, and ids unique for repeats", async () => {
    const src = "const a: number = 'x';\nconst b: number = 'x';\n";
    const first = await run([f("s.ts", src)]);
    const shifted = await run([f("s.ts", `// header\n// more\n${src}`)]);
    expect(shifted.map((x) => x.fingerprint)).toEqual(first.map((x) => x.fingerprint));
    expect(shifted.map((x) => x.startLine)).toEqual([3, 4]);
    expect(new Set(first.map((x) => x.id)).size).toBe(first.length);
  }, 60_000);

  it("skips non-script files and files not requested", async () => {
    session.setFiles([f("a.ts", "const x: number = 's';"), f("n.json", "{ bad"), f("b.ts", "const y: number = 's';")]);
    const d = (await session.analyze(["a.ts", "n.json"])).diagnostics;
    expect(new Set(d.map((x) => x.fileId))).toEqual(new Set(["a.ts"]));
  }, 60_000);
});

describe("compiler worker handler", () => {
  it("syncs files then analyzes, echoing versions", async () => {
    const handle = createHandler(new AnalysisSession(async () => ""));
    const files = [f("a.ts", "let x = ;")];
    const sync = await handle({ type: "syncFiles", id: asRequestId("1"), files, version: 7 });
    expect(sync).toMatchObject({ type: "syncFilesResult", version: 7 });
    const res = await handle({ type: "analyze", id: asRequestId("2"), version: 7, fileIds: ["a.ts"], includeStatements: false });
    expect(res.type).toBe("analyzeResult");
    if (res.type === "analyzeResult") {
      expect(res.version).toBe(7);
      expect(res.diagnostics.some((d) => d.source === "parser")).toBe(true);
      expect(res.statements).toEqual([]);
    }
  });

  it("answers failures as compilerError", async () => {
    const handle = createHandler({
      setFiles() {},
      analyze: () => Promise.reject(new Error("boom")),
    } as unknown as AnalysisSession);
    const res = await handle({ type: "analyze", id: asRequestId("3"), version: 1, fileIds: [], includeStatements: false });
    expect(res).toMatchObject({ type: "compilerError", error: { detail: "boom" } });
  });
});

describe("DiagnosticService", () => {
  const diag = (id: string): Diagnostic => ({ id, fileId: "a.ts" as never, category: "error", message: "m", source: "parser", fingerprint: id });

  function setup(compiler: DiagnosticsCompiler, files: VirtualFile[] = [f("a.ts", "x")]) {
    const timers: Array<() => void> = [];
    const results: number[] = [];
    const errors: string[] = [];
    let starts = 0;
    const service = new DiagnosticService({
      compiler,
      getFiles: () => files,
      getDebounceMs: () => 400,
      onStart: () => starts++,
      onResult: (r) => results.push(r.version),
      onError: (m) => errors.push(m),
      setTimer: (fn) => {
        timers.push(fn);
        return fn;
      },
      clearTimer: (h) => {
        const i = timers.indexOf(h as () => void);
        if (i >= 0) timers.splice(i, 1);
      },
    });
    return { service, timers, results, errors, starts: () => starts };
  }

  it("debounces: many schedules produce one run", async () => {
    const analyze = vi.fn(async (version: number) => ({ version, diagnostics: [], durationMs: 1 }));
    const { service, timers, results } = setup({ syncFiles: async () => {}, analyze });
    service.schedule();
    service.schedule();
    service.schedule();
    expect(timers).toHaveLength(1);
    timers[0]?.();
    await vi.waitFor(() => expect(results).toEqual([1]));
    expect(analyze).toHaveBeenCalledTimes(1);
  });

  it("drops a stale response when a newer run was started", async () => {
    const gates: Array<(v: number) => void> = [];
    const compiler: DiagnosticsCompiler = {
      syncFiles: async () => {},
      analyze: (version) => new Promise((res) => gates.push(() => res({ version, diagnostics: [diag(`v${version}`)], durationMs: 1 }))),
    };
    const { service, results } = setup(compiler);
    const first = service.runNow();
    const second = service.runNow();
    await vi.waitFor(() => expect(gates).toHaveLength(2));
    gates[1]?.(2); // newer finishes first
    gates[0]?.(1); // older arrives late
    await Promise.all([first, second]);
    expect(results).toEqual([2]);
  });

  it("reports worker failures once for the current run and skips the worker for projects with no scripts", async () => {
    const failing = setup({ syncFiles: async () => { throw new Error("worker crashed"); }, analyze: vi.fn() });
    await failing.service.runNow();
    expect(failing.errors).toEqual(["worker crashed"]);

    const syncFiles = vi.fn(async () => {});
    const empty = setup({ syncFiles, analyze: vi.fn() }, [f("notes.md", "# hi")]);
    await empty.service.runNow();
    expect(syncFiles).not.toHaveBeenCalled();
    expect(empty.results).toEqual([1]);
    expect(empty.starts()).toBe(0);
  });

  it("holds analysis behind the start gate and runs once when it opens", async () => {
    let open!: () => void;
    const startGate = new Promise<void>((r) => (open = r));
    const analyze = vi.fn(async (version: number) => ({ version, diagnostics: [], durationMs: 1 }));
    const syncFiles = vi.fn(async () => {});
    const results: number[] = [];
    const service = new DiagnosticService({
      compiler: { syncFiles, analyze },
      getFiles: () => [f("a.ts", "x")],
      getDebounceMs: () => 0,
      onStart: () => {},
      onResult: (r) => results.push(r.version),
      onError: () => {},
      startGate,
    });
    const a = service.runNow();
    const b = service.runNow();
    await Promise.resolve();
    expect(syncFiles).not.toHaveBeenCalled();
    open();
    await Promise.all([a, b]);
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(results).toEqual([1]);
    await service.runNow();
    expect(results).toEqual([1, 2]);
  });

  it("does nothing after dispose", async () => {
    const { service, timers } = setup({ syncFiles: async () => {}, analyze: vi.fn() });
    service.schedule();
    service.dispose();
    service.schedule();
    expect(timers).toHaveLength(0);
  });
});

describe("diagnostics slice", () => {
  it("counts by category and keeps the last result on error", () => {
    const store = createAppStore();
    const mk = (category: Diagnostic["category"], id: string): Diagnostic => ({ id, fileId: "a" as never, category, message: "", source: "parser", fingerprint: id });
    diagnosticsActions.setAnalyzing(store);
    expect(store.getState().diagnostics.status).toBe("analyzing");
    diagnosticsActions.setResult(store, { version: 3, diagnostics: [mk("error", "1"), mk("error", "2"), mk("warning", "3"), mk("information", "4")], durationMs: 5 });
    expect(store.getState().diagnostics).toMatchObject({ counts: { error: 2, warning: 1, info: 1 }, status: "ready", version: 3 });
    diagnosticsActions.setError(store, "down");
    expect(store.getState().diagnostics).toMatchObject({ status: "error", error: "down", counts: { error: 2, warning: 1, info: 1 } });
    diagnosticsActions.clear(store);
    expect(store.getState().diagnostics.items).toEqual([]);
  });
});
