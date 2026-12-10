import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { statementsActions, workspaceActions } from "../../src/app/appStore";
import { stepTarget } from "../../src/app/slices/statements";
import { StatementsTab } from "../../src/components/BottomDock/tabs/StatementsTab";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorSession } from "../../src/components/Editor/EditorSession";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { AnalysisSession } from "../../src/services/diagnostics/analyze";
import { createHandler } from "../../src/services/diagnostics/compiler.worker";
import { asFileId, asRequestId } from "../../src/types/ids";
import type { StatementInfo } from "../../src/types/diagnostics";
import type { VirtualFile } from "../../src/types/protocol";
import { renderWithServices } from "./testUtils";

const f = (path: string, content: string): VirtualFile => ({ fileId: path, path, content });

async function statementsOf(content: string, path = "a.ts") {
  const session = new AnalysisSession(async () => "");
  session.setFiles([f(path, content)]);
  return session.analyze([path], true);
}

describe("statement analysis (AST, not lines)", () => {
  it("lists nested statements with exact ranges and depth; a statement is not a line", async () => {
    const src = "let a = 1; let b = 2;\nfunction f(x) {\n  if (x) {\n    return a;\n  }\n}\n";
    const { statements } = await statementsOf(src);
    expect(statements.map((s) => [s.kind, s.depth, s.range.startLine, s.range.startColumn, s.range.endLine, s.range.endColumn])).toEqual([
      ["VariableStatement", 0, 1, 1, 1, 11],
      ["VariableStatement", 0, 1, 12, 1, 22],
      ["FunctionDeclaration", 0, 2, 1, 6, 2],
      ["IfStatement", 1, 3, 3, 5, 4],
      ["ReturnStatement", 2, 4, 5, 4, 14],
    ]);
    const fn = statements[2]!;
    expect(src.slice(fn.range.startOffset, fn.range.endOffset).startsWith("function f(x) {")).toBe(true);
    expect(fn.preview).toBe("function f(x) {");
  });

  it("covers statements split over several lines, and skips blocks and empty statements", async () => {
    const { statements } = await statementsOf("export const o = {\n  a: 1,\n  b: 2,\n};\n;\n{\n}\n");
    expect(statements.map((s) => s.kind)).toEqual(["VariableStatement"]);
    expect(statements[0]!.range).toMatchObject({ startLine: 1, endLine: 4 });
  });

  it("gives identical statements distinct, edit-stable ids", async () => {
    const a = (await statementsOf("x();\nx();\n")).statements;
    expect(new Set(a.map((s) => s.id)).size).toBe(2);
    const b = (await statementsOf("// new\nx();\nx();\n")).statements;
    expect(b.map((s) => s.id)).toEqual(a.map((s) => s.id));
  });

  it("classifies: parsed, warning, syntax error, and what follows a syntax error", async () => {
    const ok = await statementsOf("export const a = 1;\nexport {};\n");
    expect(ok.statements.map((s) => s.classification)).toEqual(["Parsed Successfully", "Parsed Successfully"]);

    const warn = await statementsOf("export const a: number = 'x';\nexport const b = 1;\n");
    expect(warn.statements.map((s) => s.classification)).toEqual(["Contains Warning", "Parsed Successfully"]);
    expect(warn.statements[0]!.diagnosticIds.length).toBeGreaterThan(0);
    expect(warn.statements[0]!.diagnosticIds.every((id) => warn.diagnostics.some((d) => d.id === id))).toBe(true);

    const bad = await statementsOf("export const first = 1;\nlet x = ;\nexport const after = 2;\n");
    expect(bad.statements.map((s) => s.classification)).toEqual([
      "Parsed Successfully",
      "Contains Syntax Error",
      "Cannot Confidently Classify",
    ]);
  });

  it("a container contains its children's problems", async () => {
    const { statements } = await statementsOf("export function f() {\n  let x: number = 's';\n}\n");
    expect(statements.map((s) => s.classification)).toEqual(["Contains Warning", "Contains Warning"]);
  });

  it("only analyzes statements when asked, and skips non-script files", async () => {
    const session = new AnalysisSession(async () => "");
    session.setFiles([f("a.ts", "let a = 1;"), f("n.json", "{ bad")]);
    expect((await session.analyze(["a.ts", "n.json"])).statements).toEqual([]);
    expect((await session.analyze(["a.ts", "n.json"], true)).statements).toHaveLength(1);
  });

  it("the worker returns statements for includeStatements", async () => {
    const handle = createHandler(new AnalysisSession(async () => ""));
    await handle({ type: "syncFiles", id: asRequestId("1"), files: [f("a.ts", "let a = 1;")], version: 1 });
    const res = await handle({ type: "analyze", id: asRequestId("2"), version: 1, fileIds: ["a.ts"], includeStatements: true });
    expect(res.type === "analyzeResult" && res.statements).toHaveLength(1);
  });
});

const A = asFileId("a");
const B = asFileId("b");

function st(id: string, fileId: typeof A, line: number, partial: Partial<StatementInfo> = {}): StatementInfo {
  return {
    id,
    fileId,
    kind: "VariableStatement",
    preview: `stmt ${id}`,
    range: { startOffset: 0, endOffset: 1, startLine: line, startColumn: 1, endLine: line, endColumn: 5 },
    depth: 0,
    classification: "Parsed Successfully",
    diagnosticIds: [],
    ...partial,
  };
}

const ITEMS = [st("s1", A, 1), st("s2", A, 2, { depth: 1, classification: "Contains Warning" }), st("s3", A, 3), st("t1", B, 1)];

describe("stepTarget", () => {
  const list = ITEMS.slice(0, 3);
  it("moves first/last and clamps previous/next at the ends", () => {
    expect(stepTarget(list, "s2", "first")?.id).toBe("s1");
    expect(stepTarget(list, "s2", "last")?.id).toBe("s3");
    expect(stepTarget(list, "s2", "next")?.id).toBe("s3");
    expect(stepTarget(list, "s3", "next")?.id).toBe("s3");
    expect(stepTarget(list, "s1", "previous")?.id).toBe("s1");
  });
  it("starts at the ends when nothing is active, and is null for an empty list", () => {
    expect(stepTarget(list, null, "next")?.id).toBe("s1");
    expect(stepTarget(list, null, "previous")?.id).toBe("s3");
    expect(stepTarget([], null, "first")).toBeNull();
  });
});

function setup() {
  const utils = renderWithServices(<StatementsTab />);
  vi.spyOn(utils.workspace.files, "get").mockImplementation(((id: string) => ({ id, name: id })) as never);
  vi.spyOn(utils.workspace.files, "pathOf").mockImplementation((id) => id);
  act(() => workspaceActions.openFiles(utils.store, [A, B]));
  act(() => workspaceActions.activate(utils.store, A));
  act(() => statementsActions.setResult(utils.store, { version: 1, statements: ITEMS }));
  return utils;
}

describe("StatementsTab", () => {
  it("lists only the active file's statements with classification text", () => {
    setup();
    expect(screen.getAllByRole("button", { name: /^Variable,/ })).toHaveLength(3);
    expect(screen.getByText("Contains Warning")).toBeInTheDocument();
    expect(screen.getByText(/does not show the code runs correctly/)).toBeInTheDocument();
  });

  it("says so honestly before the first analysis", () => {
    renderWithServices(<StatementsTab />);
    expect(screen.getByText("Open a file to see its statements.")).toBeInTheDocument();
  });

  it("tap selects: marks it active and requests the editor", async () => {
    const user = userEvent.setup();
    const { store } = setup();
    await user.click(screen.getByRole("button", { name: /stmt s2/ }));
    expect(store.getState().statements).toMatchObject({ activeId: "s2", focus: { statementId: "s2", fileId: A, startLine: 2 } });
    expect(screen.getByRole("button", { name: /stmt s2/ })).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  it("First, Previous, Next and Last navigate and disable at nothing to do", async () => {
    const user = userEvent.setup();
    const { store } = setup();
    await user.click(screen.getByRole("button", { name: "Last" }));
    expect(store.getState().statements.activeId).toBe("s3");
    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(store.getState().statements.activeId).toBe("s2");
    await user.click(screen.getByRole("button", { name: "First" }));
    expect(store.getState().statements.activeId).toBe("s1");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(store.getState().statements.activeId).toBe("s2");
  });

  it("keeps the nav pane fixed and scrolls only the active statement into view", async () => {
    const user = userEvent.setup();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    setup();
    const nav = screen.getByRole("group", { name: "Statement navigation" });
    expect(nav.className).toMatch(/statementNav/);
    expect(nav.querySelectorAll("button")).toHaveLength(4);
    expect(screen.getByRole("list", { name: "Statements" }).contains(nav)).toBe(false);
    await user.click(screen.getByRole("button", { name: "Last" }));
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
    expect(scroll.mock.contexts.at(-1)).toBe(screen.getByRole("button", { name: /stmt s3/ }));
    expect(nav.contains(scroll.mock.contexts.at(-1) as Node)).toBe(false);
  });

  it("navigation is disabled when the file has no statements", () => {
    const { store } = setup();
    act(() => workspaceActions.activate(store, B));
    act(() => statementsActions.setResult(store, { version: 2, statements: [] }));
    for (const name of ["First", "Previous", "Next", "Last"]) expect(screen.getByRole("button", { name })).toBeDisabled();
  });

  it("keeps the active statement across re-analysis only if it still exists", () => {
    const { store } = setup();
    act(() => void statementsActions.requestFocus(store, "s2"));
    act(() => statementsActions.setResult(store, { version: 2, statements: ITEMS }));
    expect(store.getState().statements.activeId).toBe("s2");
    act(() => statementsActions.setResult(store, { version: 3, statements: [ITEMS[0]!] }));
    expect(store.getState().statements.activeId).toBeNull();
  });

  it("shows the diagnostics inside the active statement", async () => {
    const user = userEvent.setup();
    const { store } = setup();
    const d = { id: "d1", fileId: A, category: "error" as const, message: "Boom", source: "semantic" as const, fingerprint: "d1", code: "TS1", startLine: 2, startColumn: 3 };
    const withDiag = ITEMS.map((s) => (s.id === "s2" ? { ...s, diagnosticIds: ["d1"] } : s));
    const { diagnosticsActions } = await import("../../src/app/appStore");
    act(() => diagnosticsActions.setResult(store, { version: 1, diagnostics: [d], durationMs: 1 }));
    act(() => statementsActions.setResult(store, { version: 1, statements: withDiag }));
    await user.click(screen.getByRole("button", { name: /stmt s2/ }));
    expect(screen.getByRole("region", { name: "Statement diagnostics" })).toHaveTextContent("TS1: Boom (2:3)");
  });
});

describe("editor statement highlight", () => {
  const options = { tabSize: 2, lineWrapping: false, fontFamily: "monospace" };
  const SOURCE = "let a = 1;\nfunction f() {\n  return a;\n}\n";

  it("selects and highlights the statement; typing clears the highlight", () => {
    const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: SOURCE }]);
    const session = new EditorSession(document.body.appendChild(document.createElement("div")), documents, options);
    session.activate(A);
    session.revealStatement(A, { startLine: 2, startColumn: 1, endLine: 4, endColumn: 2 });
    const sel = session.view.state.selection.main;
    expect(session.view.state.sliceDoc(sel.from, sel.to)).toBe("function f() {\n  return a;\n}");
    expect(session.view.dom.querySelector(".cm-statement-active")).not.toBeNull();
    session.view.dispatch({ changes: { from: 0, insert: "x" } });
    expect(session.view.dom.querySelector(".cm-statement-active")).toBeNull();
    session.destroy();
  });

  it("the workspace reveals a requested statement and consumes the request", async () => {
    const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: SOURCE }]);
    const { store } = renderWithServices(<EditorWorkspace documents={documents} />, {
      projects: { ready: true, list: [], nodes: [], startupError: null },
    });
    act(() => workspaceActions.openFiles(store, [A]));
    const host = await screen.findByTestId("code-editor");
    act(() => statementsActions.setResult(store, { version: 1, statements: [st("s1", A, 2, { range: { startOffset: 11, endOffset: 40, startLine: 2, startColumn: 1, endLine: 4, endColumn: 2 } })] }));
    act(() => void statementsActions.requestFocus(store, "s1"));
    const view = EditorView.findFromDOM(host)!;
    expect(view.state.selection.main.from).toBe(11);
    expect(store.getState().statements.focus).toBeNull();
  });
});
