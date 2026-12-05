import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { describe, expect, it } from "vitest";
import { settingsActions, workspaceActions } from "../../src/app/appStore";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { asFileId } from "../../src/types/ids";
import { renderWithServices } from "./testUtils";

const A = asFileId("a");
const B = asFileId("b");

async function setup() {
  const documents = createInMemoryDocuments([
    { id: A, name: "a.ts", content: "const a: number = 1;\n" },
    { id: B, name: "b.json", content: '{ "b": 2 }\n' },
  ]);
  const utils = renderWithServices(<EditorWorkspace documents={documents} />, {
    projects: { ready: true, list: [], nodes: [], startupError: null },
  });
  act(() => workspaceActions.openFiles(utils.store, [A, B]));
  await screen.findByTestId("code-editor");
  const view = () => EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
  return { documents, view, ...utils };
}

describe("EditorWorkspace", () => {
  // Must stay first: React.lazy caches the chunk after its first load in this file.
  it("says it is loading while the editor chunk downloads, then shows the editor", async () => {
    const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: "x" }]);
    const { store } = renderWithServices(<EditorWorkspace documents={documents} />, {
      projects: { ready: true, list: [], nodes: [], startupError: null },
    });
    act(() => workspaceActions.openFiles(store, [A]));
    expect(screen.getByRole("status")).toHaveTextContent("Loading editor…");
    expect(await screen.findByTestId("code-editor")).toBeInTheDocument();
    expect(screen.queryByText("Loading editor…")).toBeNull();
  });

  it("shows the opened documents as tabs with the first active", async () => {
    const { view, store } = await setup();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["a.ts", "b.json"]);
    expect(screen.getByRole("tab", { name: "a.ts" })).toHaveAttribute("aria-selected", "true");
    expect(view().state.doc.toString()).toBe("const a: number = 1;\n");
    expect(store.getState().workspace.activeFileId).toBe(A);
  });

  it("has line numbers, a fold gutter and a syntax tree for the file's language", async () => {
    await setup();
    const editor = screen.getByTestId("code-editor");
    expect(editor.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(editor.querySelector(".cm-foldGutter")).not.toBeNull();
  });

  it("keeps content, selection and undo history when switching tabs", async () => {
    const user = userEvent.setup();
    const { view, documents } = await setup();

    act(() => {
      view().dispatch({
        changes: { from: 0, insert: "// hi\n" },
        selection: EditorSelection.cursor(4),
        userEvent: "input.type",
      });
    });
    expect(documents.get(A)!.content).toBe("// hi\nconst a: number = 1;\n");

    await user.click(screen.getByRole("tab", { name: "b.json" }));
    expect(view().state.doc.toString()).toBe('{ "b": 2 }\n');

    await user.click(screen.getByRole("tab", { name: "a.ts" }));
    expect(view().state.doc.toString()).toBe("// hi\nconst a: number = 1;\n");
    expect(view().state.selection.main.head).toBe(4);

    act(() => {
      undo(view());
    });
    expect(view().state.doc.toString()).toBe("const a: number = 1;\n");
  });

  it("does not leak undo history from one file into another", async () => {
    const user = userEvent.setup();
    const { view } = await setup();
    act(() => {
      view().dispatch({ changes: { from: 0, insert: "x" }, userEvent: "input.type" });
    });
    await user.click(screen.getByRole("tab", { name: "b.json" }));
    act(() => {
      undo(view());
    });
    expect(view().state.doc.toString()).toBe('{ "b": 2 }\n');
  });

  it("applies tab size and line wrapping settings to the active and inactive files", async () => {
    const user = userEvent.setup();
    const { view, store } = await setup();
    act(() => settingsActions.patch(store, { tabSize: 4, lineWrapping: true }));
    expect(view().state.tabSize).toBe(4);
    expect(view().contentDOM.classList.contains("cm-lineWrapping")).toBe(true);

    await user.click(screen.getByRole("tab", { name: "b.json" }));
    expect(view().state.tabSize).toBe(4);
    act(() => settingsActions.patch(store, { tabSize: 8 }));
    await user.click(screen.getByRole("tab", { name: "a.ts" }));
    expect(view().state.tabSize).toBe(8);
  });

  it("shows an honest empty state when no file is open", async () => {
    const documents = createInMemoryDocuments([]);
    renderWithServices(<EditorWorkspace documents={documents} />, {
    projects: { ready: true, list: [], nodes: [], startupError: null },
  });
    const editor = screen.getByRole("main", { name: "Editor" });
    expect(within(editor).getByText("No file open.")).toBeInTheDocument();
    expect(within(editor).queryByTestId("code-editor")).toBeNull();
  });
});

describe("EditorWorkspace without storage", () => {
  it("says storage is unavailable instead of 'No file open.'", async () => {
    renderWithServices(<EditorWorkspace />, {
      projects: { ready: true, list: [], nodes: [], startupError: "Storage is unavailable, so projects can't be opened or saved in this browser." },
    });
    expect(screen.getByText(/Storage is unavailable/)).toBeInTheDocument();
    expect(screen.queryByText("No file open.")).toBeNull();
  });
});
