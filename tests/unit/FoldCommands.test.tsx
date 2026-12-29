import { workspaceActions } from "../../src/app/appStore";
import { act, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { foldedRanges } from "@codemirror/language";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { asFileId } from "../../src/types/ids";
import { renderWithServices } from "./testUtils";

const A = asFileId("a");
const SOURCE = "function f() {\n  return 1;\n}\nconst x = 2;\n";

/** Fakes `(pointer: coarse)` so the editor sees a touch device or a mouse. */
function setPointer(coarse: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)" ? coarse : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

async function setup() {
  const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: SOURCE }]);
  const utils = renderWithServices(<EditorWorkspace documents={documents} />, {
    projects: { ready: true, list: [], nodes: [], startupError: null },
  });
  act(() => workspaceActions.openFiles(utils.store, [A]));
  await screen.findByTestId("code-editor");
  const view = () => EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
  const run = (id: string) => act(async () => void (await utils.commands.execute(id)));
  const moveTo = (line: number) => {
    const v = view();
    act(() => v.dispatch({ selection: { anchor: v.state.doc.line(line).from } }));
  };
  const foldCount = () => {
    let n = 0;
    foldedRanges(view().state).between(0, view().state.doc.length, () => {
      n++;
    });
    return n;
  };
  return { view, run, moveTo, foldCount, ...utils };
}

describe("fold at cursor commands", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Fold at Cursor folds the block on the cursor line and Unfold at Cursor reverts it", async () => {
    setPointer(false);
    const { run, moveTo, foldCount, commands } = await setup();
    moveTo(1);
    expect(commands.isEnabled("edit.foldAtCursor")).toBe(true);
    expect(commands.isEnabled("edit.unfoldAtCursor")).toBe(false);

    await run("edit.foldAtCursor");
    expect(foldCount()).toBe(1);
    expect(commands.isEnabled("edit.unfoldAtCursor")).toBe(true);
    expect(commands.isEnabled("edit.foldAtCursor")).toBe(false);

    await run("edit.unfoldAtCursor");
    expect(foldCount()).toBe(0);
    expect(commands.isEnabled("edit.unfoldAtCursor")).toBe(false);
  });

  it("Fold All folds every block and Unfold All reveals them", async () => {
    setPointer(true);
    const { run, foldCount, commands } = await setup();
    expect(commands.isEnabled("edit.foldAll")).toBe(true);
    expect(commands.isEnabled("edit.unfoldAll")).toBe(false);
    await run("edit.foldAll");
    expect(foldCount()).toBe(1);
    expect(commands.isEnabled("edit.foldAll")).toBe(false);
    await run("edit.unfoldAll");
    expect(foldCount()).toBe(0);
  });

  it("Fold at Cursor is disabled on a line with nothing to fold", async () => {
    setPointer(false);
    const { moveTo, commands } = await setup();
    moveTo(4);
    expect(commands.isEnabled("edit.foldAtCursor")).toBe(false);
  });

  it("both commands appear in the Edit category", async () => {
    setPointer(false);
    const { commands } = await setup();
    const ids = commands.list().filter((c) => c.category === "Edit").map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["edit.foldAtCursor", "edit.unfoldAtCursor"]));
  });
});

describe("fold gutter by pointer type", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps the compact fold gutter on a fine (mouse) pointer", async () => {
    setPointer(false);
    await setup();
    expect(document.querySelector(".cm-foldGutter")).not.toBeNull();
  });

  it("hides the fold gutter on a coarse (touch) pointer", async () => {
    setPointer(true);
    await setup();
    expect(document.querySelector(".cm-foldGutter")).toBeNull();
  });
});
