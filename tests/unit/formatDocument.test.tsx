import { act, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { workspaceActions } from "../../src/app/appStore";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { CompilerClient, type WorkerLike } from "../../src/services/diagnostics/CompilerClient";
import { setCompilerClient } from "../../src/services/diagnostics/compilerRegistry";
import { handleRequest } from "../../src/services/diagnostics/compiler.worker";
import { formatSource } from "../../src/services/diagnostics/format";
import { asFileId, asRequestId } from "../../src/types/ids";
import type { CompilerRequest } from "../../src/types/protocol";
import { renderWithServices } from "./testUtils";

const f = (path: string, content: string) => ({ fileId: path, path, content });

describe("formatSource", () => {
  it("re-indents and normalizes spacing without touching semicolons or code", () => {
    const out = formatSource(f("a.ts", "function f( a:number ){\nreturn   a+1\n}\n"), 2);
    expect(out).toBe("function f(a: number) {\n  return a + 1\n}\n");
  });

  it("honors the tab size and keeps CRLF line endings", () => {
    const out = formatSource(f("a.js", "if (x) {\r\nfoo();\r\n}\r\n"), 4);
    expect(out).toBe("if (x) {\r\n    foo();\r\n}\r\n");
  });

  it("inserts the file's own line break in CR-only files", () => {
    expect(formatSource(f("a.ts", "function f(){\rreturn   1}\r"), 2)).toBe("function f() {\r  return 1\r}\r");
  });

  it("is idempotent and leaves string and template contents alone", () => {
    const src = "const s = `a\n   b`;\nconst t = '  x  ';\n";
    expect(formatSource(f("a.js", src), 2)).toBe(src);
  });

  it("refuses files with syntax errors and non-script files", () => {
    expect(() => formatSource(f("a.js", "function ("), 2)).toThrow(/syntax error on line 1/);
    expect(() => formatSource(f("a.css", "a{}"), 2)).toThrow(/JavaScript and TypeScript/);
  });

  it("formats JSX and TSX", () => {
    expect(formatSource(f("a.tsx", "const a = <div>\n<b/></div>;\n"), 2)).toContain("<b />");
  });
});

describe("compiler worker format request", () => {
  it("answers formatResult, and compilerError for a syntax error", () => {
    const ok = handleRequest({ type: "format", id: asRequestId("1"), file: f("a.js", "let  x=1"), tabSize: 2 });
    expect(ok).toMatchObject({ type: "formatResult", content: "let x = 1" });
    const bad = handleRequest({ type: "format", id: asRequestId("2"), file: f("a.js", "let ="), tabSize: 2 });
    expect(bad.type).toBe("compilerError");
  });
});

/** A client whose worker is the real handler, run inline. */
function inlineClient(): CompilerClient {
  return new CompilerClient(() => {
    const w: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate() {},
      postMessage(m) {
        const res = handleRequest(m as CompilerRequest);
        queueMicrotask(() => w.onmessage?.({ data: res } as MessageEvent));
      },
    };
    return w;
  });
}

const A = asFileId("a");

async function setup(name: string, content: string) {
  const documents = createInMemoryDocuments([{ id: A, name, content }]);
  const utils = renderWithServices(<EditorWorkspace documents={documents} />, {
    projects: { ready: true, list: [], nodes: [], startupError: null },
  });
  act(() => workspaceActions.openFiles(utils.store, [A]));
  await screen.findByTestId("code-editor");
  const view = () => EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
  return { view, documents, ...utils };
}

describe("edit.formatDocument command", () => {
  afterEach(() => setCompilerClient(null));

  it("is registered in the Edit category and disabled without a compiler or a script file", async () => {
    const { commands } = await setup("a.json", "{}");
    expect(commands.list("Edit").map((c) => c.id)).toContain("edit.formatDocument");
    setCompilerClient(inlineClient());
    expect(commands.isEnabled("edit.formatDocument")).toBe(false); // json
  });

  it("formats the editor text as one undoable change and syncs the document", async () => {
    const { commands, view, documents } = await setup("a.ts", "const  a=1;\nfunction f(){\nreturn a\n}\n");
    expect(commands.isEnabled("edit.formatDocument")).toBe(false); // no compiler yet
    setCompilerClient(inlineClient());
    await act(async () => void (await commands.execute("edit.formatDocument")));
    const expected = "const a = 1;\nfunction f() {\n  return a\n}\n";
    expect(view().state.doc.toString()).toBe(expected);
    expect(documents.get(A)?.content).toBe(expected);
    // Single history entry: one undo restores the original.
    const { undo } = await import("@codemirror/commands");
    act(() => void undo(view()));
    expect(view().state.doc.toString()).toBe("const  a=1;\nfunction f(){\nreturn a\n}\n");
  });

  it("reports a syntax error and leaves the text alone", async () => {
    const { commands, view, store } = await setup("a.js", "let = ;");
    setCompilerClient(inlineClient());
    await act(async () => void (await commands.execute("edit.formatDocument")));
    expect(view().state.doc.toString()).toBe("let = ;");
    expect(store.getState().notifications.items.at(-1)?.message).toMatch(/syntax error/);
  });
});
