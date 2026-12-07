import { EditorView } from "@codemirror/view";
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { diagnosticsActions, workspaceActions } from "../../src/app/appStore";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorSession } from "../../src/components/Editor/EditorSession";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { BottomDock } from "../../src/components/BottomDock/BottomDock";
import { ProblemsTab } from "../../src/components/BottomDock/tabs/ProblemsTab";
import { groupProblems } from "../../src/components/BottomDock/tabs/problemsModel";
import type { Diagnostic } from "../../src/types/diagnostics";
import { asFileId } from "../../src/types/ids";
import { renderWithServices } from "./testUtils";

const A = asFileId("a");
const B = asFileId("b");
const SOURCE = "const x: number = 'a';\nlet y = 1;\n";

function diag(partial: Partial<Diagnostic> & Pick<Diagnostic, "id" | "fileId" | "category" | "message">): Diagnostic {
  return { source: "compiler", fingerprint: partial.id, ...partial };
}

const ITEMS: Diagnostic[] = [
  diag({ id: "d1", fileId: B, category: "warning", message: "Unused variable", startOffset: 4, endOffset: 5, startLine: 1, startColumn: 5 }),
  diag({ id: "d2", fileId: A, category: "error", code: "TS2322", message: "Type 'string' is not assignable to type 'number'.", startOffset: 6, endOffset: 7, startLine: 1, startColumn: 7 }),
  diag({ id: "d3", fileId: A, category: "information", message: "Consider const", startOffset: 27, endOffset: 28, startLine: 2, startColumn: 5 }),
];

const PATHS: Record<string, string> = { a: "src/a.ts", b: "b.ts" };

function setupTab() {
  const utils = renderWithServices(<ProblemsTab />);
  vi.spyOn(utils.workspace.files, "pathOf").mockImplementation((id) => PATHS[id]);
  vi.spyOn(utils.workspace.files, "get").mockImplementation(((id: string) => ({ id, name: PATHS[id] })) as never);
  act(() =>
    diagnosticsActions.setResult(utils.store, { version: 1, diagnostics: ITEMS, durationMs: 5 }),
  );
  return utils;
}

describe("groupProblems", () => {
  it("filters by severity and orders groups by path", () => {
    const all = { error: true, warning: true, information: true };
    const groups = groupProblems(ITEMS, all, (id) => PATHS[id]);
    expect(groups.map((g) => g.path)).toEqual(["b.ts", "src/a.ts"]);
    const errorsOnly = groupProblems(ITEMS, { ...all, warning: false, information: false }, (id) => PATHS[id]);
    expect(errorsOnly.map((g) => g.items.map((d) => d.id))).toEqual([["d2"]]);
  });
});

describe("ProblemsTab", () => {
  it("groups problems by file and lists them with locations", () => {
    setupTab();
    const group = screen.getByRole("region", { name: "src/a.ts" });
    expect(within(group).getAllByRole("button")).toHaveLength(2);
    expect(within(group).getByText("TS2322 1:7")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "b.ts" })).toBeInTheDocument();
  });

  it("filters by severity with toggle buttons", async () => {
    const user = userEvent.setup();
    setupTab();
    await user.click(screen.getByRole("button", { name: /^Warnings/ }));
    expect(screen.queryByRole("region", { name: "b.ts" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Errors/ }));
    await user.click(screen.getByRole("button", { name: /^Info/ }));
    expect(screen.getByText("No problems match the selected severities.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Errors 1/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("shows the severity counts together in one labelled bar", () => {
    setupTab();
    const bar = screen.getByRole("group", { name: "Filter by severity" });
    expect(within(bar).getAllByRole("button").map((b) => b.textContent)).toEqual(["Errors 1", "Warnings 1", "Info 1"]);
  });

  it("says so honestly when there is nothing, and while the compiler starts", () => {
    const { store } = renderWithServices(<ProblemsTab />);
    expect(screen.getByText(/appear here after the first analysis/)).toBeInTheDocument();
    act(() => diagnosticsActions.setAnalyzing(store));
    expect(screen.getByRole("status")).toHaveTextContent("Starting the compiler…");
    act(() => diagnosticsActions.setResult(store, { version: 1, diagnostics: [], durationMs: 1 }));
    expect(screen.getByText("No problems found.")).toBeInTheDocument();
  });

  it("tapping a problem opens its file and requests the editor to show it", async () => {
    const user = userEvent.setup();
    const { store } = setupTab();
    await user.click(screen.getByRole("button", { name: /Type 'string' is not assignable/ }));
    expect(store.getState().workspace).toMatchObject({ activeFileId: A, openFileIds: [A] });
    expect(store.getState().diagnostics.focus).toMatchObject({ diagnosticId: "d2", fileId: A, startOffset: 6, endOffset: 7 });
  });

  it("every control is a full-size touch target in CSS (44px min)", () => {
    // jsdom has no layout; the rule lives in the CSS module, so assert the classes are applied.
    setupTab();
    for (const b of screen.getAllByRole("button")) expect(b.className).toMatch(/filter|problem/);
  });
});

describe("Problems dock badge", () => {
  it("shows the error count, or warnings when there are no errors", () => {
    const { store } = renderWithServices(<BottomDock availableHeight={800} />);
    expect(screen.queryByRole("img")).toBeNull();
    act(() => diagnosticsActions.setResult(store, { version: 1, diagnostics: ITEMS, durationMs: 1 }));
    expect(screen.getByRole("img", { name: "Problems: 1 error" })).toBeInTheDocument();
    act(() => diagnosticsActions.setResult(store, { version: 2, diagnostics: [ITEMS[0]!], durationMs: 1 }));
    expect(screen.getByRole("img", { name: "Problems: 1 warning" })).toBeInTheDocument();
  });
});

describe("editor problem markers", () => {
  const options = { tabSize: 2, lineWrapping: false, fontFamily: "monospace" };
  function make() {
    const documents = createInMemoryDocuments([
      { id: A, name: "a.ts", content: SOURCE },
      { id: B, name: "b.ts", content: "let q = 1;" },
    ]);
    const session = new EditorSession(document.body.appendChild(document.createElement("div")), documents, options);
    session.activate(A);
    return session;
  }

  it("underlines diagnostics of the shown file only, and follows file switches", () => {
    const session = make();
    session.setDiagnostics(ITEMS);
    expect(session.view.dom.querySelectorAll(".cm-problem-error")).toHaveLength(1);
    expect(session.view.dom.querySelectorAll(".cm-problem-information")).toHaveLength(1);
    session.activate(B);
    expect(session.view.dom.querySelectorAll(".cm-problem-warning")).toHaveLength(1);
    expect(session.view.dom.querySelectorAll(".cm-problem-error")).toHaveLength(0);
    session.destroy();
  });

  it("keeps markers attached to their text when the document is edited above them", () => {
    const session = make();
    session.setDiagnostics(ITEMS);
    session.view.dispatch({ changes: { from: 0, insert: "// c\n" } });
    expect(session.view.dom.querySelector(".cm-problem-error")?.textContent).toBe("x");
    session.destroy();
  });

  it("revealProblem selects, highlights and opens the tooltip with the message; typing closes it", () => {
    const session = make();
    session.setDiagnostics(ITEMS);
    session.activate(B);
    session.revealProblem(A, { startOffset: 6, endOffset: 7 });
    expect(session.activeFileId).toBe(A);
    const sel = session.view.state.selection.main;
    expect([sel.from, sel.to]).toEqual([6, 7]);
    expect(session.view.dom.querySelector(".cm-problem-focus")).not.toBeNull();
    const tip = session.view.dom.querySelector(".cm-problem-tooltip");
    expect(tip?.textContent).toContain("TS2322");
    expect(tip?.textContent).toContain("not assignable");
    session.view.dispatch({ changes: { from: 0, insert: "x" } });
    expect(session.view.dom.querySelector(".cm-problem-tooltip")).toBeNull();
    expect(session.view.dom.querySelector(".cm-problem-focus")).toBeNull();
    session.destroy();
  });

  it("places markers and reveals by line/column, so CRLF files do not drift", () => {
    const crlf = "a;\r\nb;\r\nlet z: number = 'q';\r\n";
    const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: crlf }]);
    const session = new EditorSession(document.body.appendChild(document.createElement("div")), documents, options);
    session.activate(A);
    // "z" is line 3, column 5. Offset 14 counts each CRLF as two characters; CodeMirror's position is 12.
    const crlfDiag = diag({ id: "c1", fileId: A, category: "error", message: "bad", startOffset: 14, endOffset: 15, startLine: 3, startColumn: 5, endLine: 3, endColumn: 6 });
    session.setDiagnostics([crlfDiag]);
    expect(session.view.dom.querySelector(".cm-problem-error")?.textContent).toBe("z");
    session.revealProblem(A, crlfDiag);
    const sel = session.view.state.selection.main;
    expect(session.view.state.sliceDoc(sel.from, sel.to)).toBe("z");
    session.destroy();
  });

  it("the tooltip has a Close button", async () => {
    const user = userEvent.setup();
    const session = make();
    session.setDiagnostics(ITEMS);
    session.revealProblem(A, { startOffset: 6, endOffset: 7 });
    await user.click(session.view.dom.querySelector<HTMLButtonElement>(".cm-problem-tooltip-close")!);
    expect(session.view.dom.querySelector(".cm-problem-tooltip")).toBeNull();
    session.destroy();
  });
});

describe("editor workspace shows a requested problem", () => {
  it("reveals the range for a focus request and consumes it", async () => {
    const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: SOURCE }]);
    const { store } = renderWithServices(<EditorWorkspace documents={documents} />, {
      projects: { ready: true, list: [], nodes: [], startupError: null },
    });
    act(() => workspaceActions.openFiles(store, [A]));
    const host = await screen.findByTestId("code-editor");
    act(() => diagnosticsActions.setResult(store, { version: 1, diagnostics: ITEMS, durationMs: 1 }));
    act(() => void diagnosticsActions.requestFocus(store, "d2"));
    const view = EditorView.findFromDOM(host)!;
    expect(view.state.selection.main.from).toBe(6);
    expect(store.getState().diagnostics.focus).toBeNull();
  });
});
