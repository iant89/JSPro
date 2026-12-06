import { act, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { workspaceActions } from "../../src/app/appStore";
import { breakpointLines } from "../../src/components/Editor/breakpointGutter";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { buildMenuModel, flattenMenuItems } from "../../src/components/TopBar/menuModel";
import { IndexedDBService } from "../../src/services/files/IndexedDBService";
import { asFileId } from "../../src/types/ids";
import { createServices, renderWithServices } from "./testUtils";

const A = asFileId("a");

describe("Toggle Breakpoint command", () => {
  it("is registered with F9 and listed once in the Run menu", () => {
    const { commands } = createServices();
    expect(commands.get("run.toggleBreakpoint")).toMatchObject({ title: "Toggle Breakpoint", shortcut: "F9", category: "Debug" });
    const run = buildMenuModel(commands).find((m) => m.category === "Debug")!;
    expect(flattenMenuItems(run.entries).filter((i) => i.id === "run.toggleBreakpoint")).toHaveLength(1);
  });

  it("is disabled with no editor, and toggles the cursor line (store and gutter) once one is open", async () => {
    const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: "a\nb\nc\n" }]);
    const { commands, store, workspace } = renderWithServices(<EditorWorkspace documents={documents} />, {
      projects: { ready: true, list: [], nodes: [], startupError: null },
    });
    expect(commands.isEnabled("run.toggleBreakpoint")).toBe(false);
    act(() => workspaceActions.openFiles(store, [A]));
    await screen.findByTestId("code-editor");
    const view = EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
    expect(commands.isEnabled("run.toggleBreakpoint")).toBe(true);

    act(() => view.dispatch({ selection: { anchor: view.state.doc.line(2).from } }));
    await act(async () => void (await commands.execute("run.toggleBreakpoint")));
    expect(breakpointLines(view.state)).toEqual([2]);
    expect(workspace.breakpoints.linesOf(A)).toEqual([2]);
    expect(store.getState().debugger.breakpointsByFile[A]).toEqual([{ fileId: A, line: 2, enabled: true }]);

    await act(async () => void (await commands.execute("run.toggleBreakpoint")));
    expect(breakpointLines(view.state)).toEqual([]);
    expect(store.getState().debugger.breakpointsByFile[A]).toBeUndefined();
  });
});

describe("breakpoint persistence", () => {
  it("saves to IndexedDB and restores through BreakpointManager.load", async () => {
    const name = `jspro-bp-${Math.random()}`;
    const first = createServices();
    const db = new IndexedDBService({ name });
    await db.open();
    const { BreakpointManager } = await import("../../src/services/debugger/BreakpointManager");
    const writer = new BreakpointManager(first.store, db, 10);
    writer.replace(A, [3, 1]);
    await writer.flush();
    expect(await db.getBreakpoints(A)).toEqual([
      { fileId: A, line: 1, enabled: true },
      { fileId: A, line: 3, enabled: true },
    ]);

    const second = createServices();
    const reader = new BreakpointManager(second.store, db, 10);
    await reader.load(() => true);
    expect(reader.linesOf(A)).toEqual([1, 3]);
    db.close();
  });
});
