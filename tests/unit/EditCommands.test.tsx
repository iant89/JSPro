import { workspaceActions } from "../../src/app/appStore";
import { act, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { searchPanelOpen } from "@codemirror/search";
import { describe, expect, it, vi } from "vitest";
import { buildMenuModel, flattenMenuItems } from "../../src/components/TopBar/menuModel";
import { createInMemoryDocuments } from "../../src/components/Editor/documents";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { asFileId } from "../../src/types/ids";
import { createServices, renderWithServices } from "./testUtils";

const A = asFileId("a");

async function setup() {
  const documents = createInMemoryDocuments([{ id: A, name: "a.ts", content: "one two\nthree\n" }]);
  const utils = renderWithServices(<EditorWorkspace documents={documents} />, { projects: { ready: true, list: [], nodes: [], startupError: null } });
  act(() => workspaceActions.openFiles(utils.store, [A]));
  await screen.findByTestId("code-editor");
  const view = () => EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
  const run = (id: string) => act(async () => void (await utils.commands.execute(id)));
  return { documents, view, run, ...utils };
}

describe("find and replace shortcut", () => {
  const shortcutFor = (platform: string) => {
    vi.stubGlobal("navigator", { ...globalThis.navigator, platform });
    const { commands } = createServices();
    return commands.list().find((c) => c.id === "edit.replace")?.shortcut;
  };

  it("uses Cmd+Option+F on Apple platforms, where Cmd+H is reserved", () => {
    expect(shortcutFor("MacIntel")).toBe("Mod+Alt+F");
    vi.unstubAllGlobals();
  });

  it("keeps Ctrl+H on other platforms", () => {
    expect(shortcutFor("Linux x86_64")).toBe("Mod+H");
    vi.unstubAllGlobals();
  });
});

describe("edit commands", () => {
  it("registers Undo, Redo, Find, Replace and Select All in the Edit menu, with Format Document last", async () => {
    const { commands } = createServices();
    const edit = buildMenuModel(commands).find((m) => m.category === "Edit")!;
    const titles = flattenMenuItems(edit.entries).map((i) => i.title);
    expect(titles).toEqual([
      "Undo",
      "Redo",
      "Find",
      "Find and Replace",
      "Close Find",
      "Select All",
      "Fold at Cursor",
      "Unfold at Cursor",
      "Fold All",
      "Unfold All",
      "Format Document",
    ]);
  });

  it("are disabled while no editor is mounted", async () => {
    const { commands } = createServices();
    for (const id of ["edit.undo", "edit.redo", "edit.find", "edit.replace", "edit.selectAll"]) {
      expect(commands.isEnabled(id)).toBe(false);
    }
  });

  it("undo and redo follow the history and enable only when there is something to do", async () => {
    const { view, run, commands } = await setup();
    expect(commands.isEnabled("edit.undo")).toBe(false);
    act(() => view().dispatch({ changes: { from: 0, insert: "x" }, userEvent: "input.type" }));
    expect(view().state.doc.toString().startsWith("xone")).toBe(true);
    expect(commands.isEnabled("edit.undo")).toBe(true);
    expect(commands.isEnabled("edit.redo")).toBe(false);

    await run("edit.undo");
    expect(view().state.doc.toString().startsWith("one")).toBe(true);
    expect(commands.isEnabled("edit.redo")).toBe(true);

    await run("edit.redo");
    expect(view().state.doc.toString().startsWith("xone")).toBe(true);
  });

  it("select all selects the whole document", async () => {
    const { view, run } = await setup();
    await run("edit.selectAll");
    const sel = view().state.selection.main;
    expect([sel.from, sel.to]).toEqual([0, view().state.doc.length]);
  });

  it("find opens the search panel, and replace focuses the replace field", async () => {
    const { view, run } = await setup();
    await run("edit.find");
    expect(searchPanelOpen(view().state)).toBe(true);
    expect(view().dom.querySelector(".cm-panel.cm-search")).not.toBeNull();

    await run("edit.replace");
    expect(document.activeElement).toBe(view().dom.querySelector("input[name=replace]"));

    await run("edit.closeFind");
    expect(searchPanelOpen(view().state)).toBe(false);
  });

  it("leaves native undo and select-all alone while another text field has focus", async () => {
    const { commands } = await setup();
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    expect(commands.isEnabled("edit.selectAll")).toBe(false);
    input.remove();
  });
});
