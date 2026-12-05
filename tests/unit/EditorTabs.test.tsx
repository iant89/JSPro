import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { ChoiceHost } from "../../src/components/Dialogs/ChoiceHost";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import type { FileNode } from "../../src/types/project";
import { renderWithServices } from "./testUtils";

async function setup() {
  const utils = renderWithServices(
    <>
      <EditorWorkspace />
      <ChoiceHost />
    </>,
  );
  await act(() => utils.workspace.start());
  const files = utils.workspace.files.list();
  const byName = (name: string): FileNode => files.find((f) => f.name === name)!;
  const open = async (name: string) => {
    await act(async () => void (await utils.commands.execute("editor.openFile", { fileId: byName(name).id })));
    await screen.findByTestId("code-editor"); // the editor chunk loads lazily
  };
  const view = () => EditorView.findFromDOM(screen.getByTestId("code-editor"))!;
  const type = (text: string) => act(() => view().dispatch({ changes: { from: 0, insert: text }, userEvent: "input.type" }));
  return { ...utils, byName, open, view, type };
}

const tab = (name: string | RegExp) => screen.getByRole("tab", { name });

describe("editor tabs", () => {
  it("opens no tabs by itself, lists the project files, and opens one on tap via the command registry", async () => {
    const user = userEvent.setup();
    const { store, byName } = await setup();
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(store.getState().workspace.openFileIds).toEqual([]);
    await user.click(screen.getByRole("button", { name: "main.ts" }));
    expect(store.getState().workspace.openFileIds).toEqual([byName("main.ts").id]);
    expect(tab("main.ts")).toHaveAttribute("aria-selected", "true");
  });

  it("shows * on an edited tab and clears it when saved", async () => {
    const { open, type, commands, workspace, byName } = await setup();
    await open("main.ts");
    expect(tab("main.ts")).not.toHaveTextContent("*");
    type("// x\n");
    expect(tab("main.ts (unsaved)")).toHaveTextContent("main.ts*");
    await act(async () => void (await commands.execute("file.save")));
    expect(tab("main.ts")).not.toHaveTextContent("*");
    expect(workspace.files.isDirty(byName("main.ts").id)).toBe(false);
  });

  it("switches tabs through editor.activateTab", async () => {
    const user = userEvent.setup();
    const { open, store, byName } = await setup();
    await open("main.ts");
    await open("styles.css");
    expect(store.getState().workspace.activeFileId).toBe(byName("styles.css").id);
    await user.click(tab("main.ts"));
    expect(store.getState().workspace.activeFileId).toBe(byName("main.ts").id);
  });

  it("closes a clean tab immediately, without a dialog", async () => {
    const user = userEvent.setup();
    const { open, store } = await setup();
    await open("main.ts");
    await user.click(screen.getByRole("button", { name: "Close main.ts" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(store.getState().workspace.openFileIds).toEqual([]);
  });

  it("Cancel keeps a dirty tab open with its edits", async () => {
    const user = userEvent.setup();
    const { open, type, view, store } = await setup();
    await open("main.ts");
    type("// keep\n");
    await user.click(screen.getByRole("button", { name: "Close main.ts" }));
    const dialog = screen.getByRole("alertdialog", { name: "Unsaved changes" });
    expect(dialog).toHaveTextContent("main.ts has changes that are not saved");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(store.getState().workspace.openFileIds).toHaveLength(1);
    expect(view().state.doc.toString()).toContain("// keep");
  });

  it("Save writes the file, then closes the tab", async () => {
    const user = userEvent.setup();
    const { open, type, store, workspace, byName, commands } = await setup();
    const id = byName("main.ts").id;
    await open("main.ts");
    type("// saved\n");
    await user.click(screen.getByRole("button", { name: "Close main.ts" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save" }));
    expect(store.getState().workspace.openFileIds).toEqual([]);
    expect(workspace.files.isDirty(id)).toBe(false);
    expect((await workspace.db.getFile(id)) as FileNode).toMatchObject({ content: expect.stringContaining("// saved") });
    await act(async () => void (await commands.execute("editor.openFile", { fileId: id })));
    expect(tab("main.ts")).toBeInTheDocument();
  });

  it("Don't save closes the tab and really discards the edits", async () => {
    const user = userEvent.setup();
    const { open, type, view, store, workspace, byName, commands } = await setup();
    const id = byName("main.ts").id;
    await open("main.ts");
    const original = view().state.doc.toString();
    type("// gone\n");
    await user.click(screen.getByRole("button", { name: "Close main.ts" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Don't save" }));
    expect(store.getState().workspace.openFileIds).toEqual([]);
    expect(workspace.files.isDirty(id)).toBe(false);
    await act(async () => void (await commands.execute("editor.openFile", { fileId: id })));
    expect(view().state.doc.toString()).toBe(original);
    expect(store.getState().workspace.dirtyFileIds).toEqual([]);
  });

  it("Escape cancels the dialog and keeps the tab", async () => {
    const user = userEvent.setup();
    const { open, type, store } = await setup();
    await open("main.ts");
    type("// x\n");
    await user.click(screen.getByRole("button", { name: "Close main.ts" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(store.getState().workspace.openFileIds).toHaveLength(1);
  });

  it("keeps the tab open and reports when Save fails", async () => {
    const user = userEvent.setup();
    const { open, type, store, workspace } = await setup();
    await open("main.ts");
    type("// x\n");
    workspace.files.save = async () => {
      throw new Error("disk full");
    };
    await user.click(screen.getByRole("button", { name: "Close main.ts" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Save" }));
    expect(store.getState().workspace.openFileIds).toHaveLength(1);
    expect(store.getState().notifications.items.some((n) => n.message.includes("could not be saved"))).toBe(true);
  });

  it("with no dialog registered a dirty tab is never closed", async () => {
    const utils = renderWithServices(<EditorWorkspace />);
    await act(() => utils.workspace.start());
    const file = utils.workspace.files.list()[0]!;
    await act(async () => void (await utils.commands.execute("editor.openFile", { fileId: file.id })));
    act(() => utils.workspace.files.update(file.id, "changed"));
    await act(async () => void (await utils.commands.execute("editor.closeActiveTab")));
    expect(utils.store.getState().workspace.openFileIds).toEqual([file.id]);
    expect(utils.workspace.files.isDirty(file.id)).toBe(true);
  });

  it("the close command with no argument closes the active tab", async () => {
    const { open, commands, store } = await setup();
    await open("main.ts");
    await open("styles.css");
    await act(async () => void (await commands.execute("editor.closeActiveTab")));
    expect(store.getState().workspace.openFileIds).toHaveLength(1);
    expect(tab("main.ts")).toHaveAttribute("aria-selected", "true");
  });
});
