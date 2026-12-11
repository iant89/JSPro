import { act, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";
import { diagnosticsActions, layoutActions, statementsActions, uiActions } from "../../src/app/appStore";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import type { Diagnostic, StatementInfo } from "../../src/types/diagnostics";
import type { FileId } from "../../src/types/ids";
import { renderWithServices } from "./testUtils";

const TEXT = "one\ntwo\nthree\nfour\r\nfive\n";

async function setup() {
  const utils = renderWithServices(<EditorWorkspace />);
  await act(() => utils.workspace.start());
  const file = utils.workspace.files.list().find((f) => f.name === "main.ts")!;
  await act(async () => void (await utils.commands.execute("editor.openFile", { fileId: file.id })));
  await screen.findByTestId("code-editor");
  const view = EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: TEXT } }));
  const line = () => view.state.doc.lineAt(view.state.selection.main.head).number;
  return { ...utils, file, view, line };
}

const range = (line: number) => ({ startOffset: 0, endOffset: 1, startLine: line, startColumn: 1, endLine: line, endColumn: 3 });

function statement(fileId: FileId, id: string, line: number): StatementInfo {
  return { id, fileId, kind: "ExpressionStatement", preview: id, range: range(line), depth: 0, classification: "Parsed Successfully", diagnosticIds: [] };
}

function problem(fileId: FileId, id: string, line: number): Diagnostic {
  const { startLine, startColumn, endLine, endColumn } = range(line);
  return { id, fileId, category: "error", message: "bad", source: "compiler", startLine, startColumn, endLine, endColumn, fingerprint: id };
}

describe("revealing a location from a panel", () => {
  it("statements.goTo moves the cursor, highlights the range and does not focus the editor", async () => {
    const { store, commands, view, line, file } = await setup();
    act(() => statementsActions.setResult(store, { version: 1, statements: [statement(file.id, "s", 4)] }));
    await act(async () => void (await commands.execute("statements.goTo", { statementId: "s" })));
    expect(line()).toBe(4);
    expect(view.dom.querySelector(".cm-statement-active")?.textContent).toBe("fo");
    expect(view.hasFocus).toBe(false);
  });

  it("problems.goTo reveals the range, and moving the cursor elsewhere clears the highlight", async () => {
    const { store, commands, view, line, file } = await setup();
    act(() => diagnosticsActions.setResult(store, { version: 1, durationMs: 1, diagnostics: [problem(file.id, "d", 3)] }));
    await act(async () => void (await commands.execute("problems.goTo", { diagnosticId: "d" })));
    expect(line()).toBe(3);
    expect(view.dom.querySelector(".cm-problem-focus")?.textContent).toBe("th");
    act(() => view.dispatch({ selection: { anchor: 0 } }));
    expect(view.dom.querySelector(".cm-problem-focus")).toBeNull();
  });

  it("an entry whose line is gone shows a toast and does not jump", async () => {
    const { store, commands, line, file } = await setup();
    act(() => statementsActions.setResult(store, { version: 1, statements: [statement(file.id, "late", 99)] }));
    const before = line();
    await act(async () => void (await commands.execute("statements.goTo", { statementId: "late" })));
    expect(line()).toBe(before);
    expect(store.getState().notifications.items.map((n) => n.message).join()).toMatch(/no longer in the file/);
  });

  it("an entry whose file is gone shows a toast", async () => {
    const { store, commands, workspace } = await setup();
    const ghost = "ghost" as FileId;
    act(() => statementsActions.setResult(store, { version: 1, statements: [statement(ghost, "g", 1)] }));
    await act(async () => void (await commands.execute("statements.goTo", { statementId: "g" })));
    expect(workspace.files.pathOf(ghost)).toBeUndefined();
    expect(store.getState().notifications.items.map((n) => n.message).join()).toMatch(/file no longer exists/);
  });

  it("on the phone layout a tall dock drops to half and a full dock closes", async () => {
    vi.stubGlobal("innerHeight", 800);
    const { store, commands, file } = await setup();
    act(() => uiActions.setMobileLayout(store, true));
    act(() => statementsActions.setResult(store, { version: 1, statements: [statement(file.id, "s", 2)] }));

    act(() => layoutActions.patch(store, { dockOpen: true, dockHeight: 500 }));
    await act(async () => void (await commands.execute("statements.goTo", { statementId: "s" })));
    expect(store.getState().layout).toMatchObject({ dockOpen: true, dockHeight: 400 });

    act(() => layoutActions.patch(store, { dockOpen: true, dockHeight: 4000 }));
    await act(async () => void (await commands.execute("statements.goTo", { statementId: "s" })));
    expect(store.getState().layout.dockOpen).toBe(false);
    vi.unstubAllGlobals();
  });

  it("on the desktop layout the dock is left alone", async () => {
    const { store, commands, file } = await setup();
    act(() => statementsActions.setResult(store, { version: 1, statements: [statement(file.id, "s", 2)] }));
    act(() => layoutActions.patch(store, { dockOpen: true, dockHeight: 600 }));
    await act(async () => void (await commands.execute("statements.goTo", { statementId: "s" })));
    expect(store.getState().layout).toMatchObject({ dockOpen: true, dockHeight: 600 });
  });
});
