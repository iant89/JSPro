import { startCompletion, currentCompletions, completionStatus } from "@codemirror/autocomplete";
import { describe, expect, it, vi } from "vitest";
import { AnalysisSession } from "../../src/services/diagnostics/analyze";
import { completionBoost, completionType } from "../../src/components/Editor/autocomplete";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorSession } from "../../src/components/Editor/EditorSession";
import { asFileId } from "../../src/types/ids";
import type { CompletionBackend } from "../../src/components/Editor/autocomplete";
import type { VirtualFile } from "../../src/types/protocol";

const A = asFileId("a");
const options = { tabSize: 2, lineWrapping: false, fontFamily: "monospace" };
const flush = () => new Promise((r) => setTimeout(r, 30));
const MINI_LIB = "interface Array<T> { length: number; push(...items: T[]): number }\n";

function backendOver(session: AnalysisSession): CompletionBackend {
  return {
    async completions(file, position, trigger) {
      return { type: "completionsResult", id: "x" as never, ...(await session.completions(file, position, trigger)) };
    },
    async completionDetails(file, position, name, source) {
      return { type: "completionDetailsResult", id: "x" as never, ...(await session.completionDetails(file, position, name, source)) };
    },
  };
}

describe("completion mapping", () => {
  it("maps TypeScript kinds to CodeMirror types", () => {
    expect(completionType("method")).toBe("method");
    expect(completionType("const")).toBe("constant");
    expect(completionType("local var")).toBe("variable");
    expect(completionType("whatever")).toBe("text");
  });
  it("ranks locals above globals above plain JS identifiers", () => {
    expect(completionBoost("10")).toBeGreaterThan(completionBoost("15"));
    expect(completionBoost("15")).toBeGreaterThan(completionBoost("18"));
    expect(completionBoost("")).toBe(0);
  });
});

describe("worker completions", () => {
  it("offers members of a typed value and their details", async () => {
    const s = new AnalysisSession(async () => MINI_LIB);
    const file: VirtualFile = { fileId: "a", path: "a.ts", content: "const xs: number[] = [];\nxs." };
    const r = await s.completions(file, file.content.length, ".");
    expect(r.isMemberCompletion).toBe(true);
    expect(r.items.map((i) => i.name)).toEqual(expect.arrayContaining(["push", "length"]));
    const d = await s.completionDetails(file, file.content.length, "push");
    expect(d.display).toContain("push");
  });
  it("completes in plain JavaScript files and ignores non-script files", async () => {
    const s = new AnalysisSession(async () => "");
    const js: VirtualFile = { fileId: "a", path: "a.js", content: "const alpha = 1;\nal" };
    expect((await s.completions(js, js.content.length)).items.map((i) => i.name)).toContain("alpha");
    const css: VirtualFile = { fileId: "b", path: "b.css", content: "a" };
    expect((await s.completions(css, 1)).items).toEqual([]);
  });
  it("sees other project files through relative imports", async () => {
    const s = new AnalysisSession(async () => "");
    s.setFiles([{ fileId: "u", path: "util.ts", content: "export function helperFn() {}\n" }]);
    const file: VirtualFile = { fileId: "m", path: "main.ts", content: 'import { hel } from "./util";\n' };
    const r = await s.completions(file, "import { hel".length);
    expect(r.items.map((i) => i.name)).toContain("helperFn");
  });
});

describe("editor integration", () => {
  function setup(name: string, content: string, backend: CompletionBackend | null) {
    const host = document.body.appendChild(document.createElement("div"));
    const documents = createInMemoryDocuments([{ id: A, name, content }]);
    const session = new EditorSession(host, documents, options, { get: () => undefined, record: () => {} }, undefined, () => backend);
    session.activate(A);
    session.view.dispatch({ selection: { anchor: content.length } });
    return session;
  }
  async function labelsAfterOpening(session: EditorSession): Promise<string[]> {
    startCompletion(session.view);
    for (let i = 0; i < 50 && completionStatus(session.view.state) !== "active"; i++) await flush();
    return currentCompletions(session.view.state).map((c) => c.label);
  }

  it("shows completions from the compiler worker", async () => {
    const session = setup("a.ts", "const counter = 1;\ncou", backendOver(new AnalysisSession(async () => MINI_LIB)));
    expect(await labelsAfterOpening(session)).toContain("counter");
    session.destroy();
  });

  it("falls back to keywords and snippets when there is no compiler", async () => {
    const session = setup("a.js", "ret", null);
    expect(await labelsAfterOpening(session)).toContain("return");
    session.destroy();
  });

  it("survives a backend that fails", async () => {
    const failing: CompletionBackend = {
      completions: vi.fn().mockRejectedValue(new Error("boom")),
      completionDetails: vi.fn().mockRejectedValue(new Error("boom")),
    };
    const session = setup("a.js", "ret", failing);
    expect(await labelsAfterOpening(session)).toContain("return");
    session.destroy();
  });

  it("does not ask the compiler for JSON files", async () => {
    const backend: CompletionBackend = { completions: vi.fn(), completionDetails: vi.fn() };
    const session = setup("a.json", "{}", backend);
    startCompletion(session.view);
    await flush();
    expect(backend.completions).not.toHaveBeenCalled();
    session.destroy();
  });
});
