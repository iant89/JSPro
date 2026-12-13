import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "../../src/app/appStore";
import { AnalysisSession } from "../../src/services/diagnostics/analyze";
import { transpileProject } from "../../src/services/diagnostics/transpile";
import { TEST_SUITE_ENTRY, TEST_SUITE_PATHS, loadTestSuiteTemplate } from "../../src/services/templates/testSuite";
import { createServices } from "./testUtils";

const SCRIPT_TIMEOUT_MS = 20_000;

async function suiteFiles() {
  const template = await loadTestSuiteTemplate();
  return template.files().map((f, i) => ({ fileId: String(i + 1), path: f.path, content: f.content }));
}

/** Runs one file's transpiled code the way the Execution worker does (as an ES module) and returns its console output. */
async function runFile(path: string): Promise<{ lines: string[]; error: unknown }> {
  const files = await suiteFiles();
  const { modules, diagnostics } = transpileProject(files, path);
  expect(diagnostics).toEqual([]);
  const lines: string[] = [];
  const show = (a: unknown): string => {
    if (typeof a === "string") return a;
    try {
      return JSON.stringify(a) ?? String(a);
    } catch {
      return String(a); // BigInt, circular structures
    }
  };
  const capture = (...args: unknown[]) => lines.push(args.map(show).join(" "));
  for (const name of ["log", "info", "warn", "error", "debug", "table", "trace", "group", "groupEnd", "groupCollapsed", "dir", "count", "countReset", "time", "timeLog", "timeEnd", "assert"] as const) {
    vi.spyOn(console, name).mockImplementation(capture);
  }
  const code = (modules.find((m) => m.path === path) as { code: string }).code;
  let error: unknown;
  try {
    await import(/* @vite-ignore */ "data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  } catch (e) {
    error = e;
  }
  return { lines, error };
}

afterEach(() => vi.restoreAllMocks());

describe("built-in test suite assets", () => {
  it("creates every file, the entry first, with LF-only text", async () => {
    const template = await loadTestSuiteTemplate();
    const files = template.files();
    expect(files.map((f) => f.path)).toEqual([...TEST_SUITE_PATHS]);
    expect(template.entryPath).toBe(TEST_SUITE_ENTRY);
    for (const f of files) {
      expect(f.content, f.path).not.toContain("\r");
      expect(f.content.endsWith("\n"), f.path).toBe(true);
    }
    // A fresh copy each call, so a caller cannot change the catalog.
    expect(template.files()[0]).not.toBe(files[0]);
  });

  it("the JavaScript suite passes every assertion and ends with the verdict line", async () => {
    const { lines, error } = await runFile("jspro-test-suite.js");
    const failures = lines.filter((l) => l.includes("[JSPro FAIL]"));
    expect(failures).toEqual([]);
    expect(error).toBeUndefined();
    const verdict = lines.filter((l) => l.includes("RESULT:"));
    expect(verdict).toHaveLength(1);
    expect(verdict[0]).toMatch(/RESULT: ALL \d+ TESTS PASSED/);
    expect(lines.filter((l) => l.includes("PASS 0")).length).toBeGreaterThan(0);
  }, SCRIPT_TIMEOUT_MS);

  it("the TypeScript suite passes every assertion and ends with the verdict line", async () => {
    const { lines, error } = await runFile("jspro-test-suite.ts");
    expect(error).toBeUndefined();
    expect(lines.filter((l) => l.includes("[JSPro FAIL]"))).toEqual([]);
    expect(lines.filter((l) => l.includes("RESULT:"))).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/RESULT: ALL \d+ TESTS PASSED/);
  }, SCRIPT_TIMEOUT_MS);

  it("trace-demo runs to completion", async () => {
    const { lines, error } = await runFile("trace-demo.js");
    expect(error).toBeUndefined();
    expect(lines).toContain("factorial(5) = 120");
    expect(lines.at(-1)).toBe("trace demo finished");
  });

  it("runtime-errors transpiles cleanly (its run is covered end to end, where the worker reports each error)", async () => {
    const files = await suiteFiles();
    expect(transpileProject(files, "runtime-errors.js").diagnostics).toEqual([]);
  });

  it("problems-demo runs cleanly", async () => {
    const { error } = await runFile("problems-demo.js");
    expect(error).toBeUndefined();
  });
});

describe("built-in test suite diagnostics", () => {
  async function analyze(path: string) {
    const files = await suiteFiles();
    const session = new AnalysisSession();
    session.setFiles(files);
    const file = files.find((f) => f.path === path)!;
    const { diagnostics } = await session.analyze([file.fileId]);
    return diagnostics;
  }

  it("the TypeScript suite has no errors", async () => {
    const problems = (await analyze("jspro-test-suite.ts")).filter((d) => d.category === "error");
    expect(problems.map((d) => `${d.code}: ${d.message}`)).toEqual([]);
  }, SCRIPT_TIMEOUT_MS);

  it("the JavaScript suite has no errors", async () => {
    const problems = (await analyze("jspro-test-suite.js")).filter((d) => d.category === "error");
    expect(problems.map((d) => `${d.code}: ${d.message}`)).toEqual([]);
  }, SCRIPT_TIMEOUT_MS);

  it("problems-demo reports an error and several warnings", async () => {
    const diagnostics = await analyze("problems-demo.js");
    expect(diagnostics.some((d) => d.category === "error")).toBe(true);
    expect(diagnostics.filter((d) => d.category === "warning").length).toBeGreaterThanOrEqual(3);
  }, SCRIPT_TIMEOUT_MS);
});

describe("help.loadTestSuite command", () => {
  it("is a visible Help command", () => {
    const { commands } = createServices(createInitialState());
    const c = commands.get("help.loadTestSuite");
    expect(c?.category).toBe("Help");
    expect(c?.hidden).not.toBe(true);
  });

  it("creates a project with every file, opens the entry, and makes a new copy each time", async () => {
    const { commands, workspace, store } = createServices();
    await workspace.projects.init();
    await commands.execute("help.loadTestSuite");
    const first = workspace.projects.list().find((p) => p.name === "JSPro Test Suite");
    expect(first).toBeDefined();
    expect(workspace.projects.activeProjectId).toBe(first!.id);
    const paths = workspace.files.list().map((f) => f.name).sort();
    expect(paths).toEqual([...TEST_SUITE_PATHS].sort());
    const entry = workspace.files.get(workspace.projects.get(first!.id)!.entryFileId!);
    expect(entry?.name).toBe(TEST_SUITE_ENTRY);
    expect(store.getState().notifications.items.at(-1)?.message).toContain("test suite");

    await commands.execute("help.loadTestSuite");
    expect(workspace.projects.list().map((p) => p.name)).toContain("JSPro Test Suite (2)");
  });
});
