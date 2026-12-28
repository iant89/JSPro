import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmHost } from "../../src/components/Dialogs/ConfirmHost";
import { NewFileDialog } from "../../src/components/Dialogs/NewFileDialog";
import { NamePromptDialog } from "../../src/components/Dialogs/NamePromptDialog";
import { workspaceActions } from "../../src/app/appStore";
import { FileExplorer } from "../../src/components/FileExplorer/FileExplorer";
import { useStoreSelector } from "../../src/hooks/useStoreSelector";
import { renderWithServices } from "./testUtils";

/** Mirrors AppLayout: the chooser renders only while the store says it is open. */
function NewFileMount() {
  const open = useStoreSelector((s) => s.projectDialogs.newFileOpen);
  return open ? <NewFileDialog /> : null;
}

async function setup(withHosts = true) {
  const utils = renderWithServices(
    <>
      <FileExplorer />
      {withHosts && <ConfirmHost />}
      {withHosts && <NamePromptDialog />}
      {withHosts && <NewFileMount />}
    </>,
  );
  await act(async () => {
    await utils.workspace.start();
  });
  return utils;
}

const treeNames = () => screen.queryAllByRole("treeitem").map((e) => e.textContent);

/** Selects a row (the one ⋯ button acts on the selected row) and opens its menu. */
async function openRowMenu(user: ReturnType<typeof userEvent.setup>, name: string): Promise<void> {
  await user.click(screen.getByRole("treeitem", { name }));
  await user.click(screen.getByRole("button", { name: `Actions for ${name}` }));
}

describe("FileExplorer", () => {
  it("lists the starter project's files", async () => {
    await setup();
    expect(treeNames()).toEqual(["index.html", "main.ts", "styles.css"]);
  });

  it("creates a file through the New File button and opens it", async () => {
    const user = userEvent.setup();
    const { store, workspace } = await setup();
    await user.click(screen.getByRole("button", { name: "New File" }));
    await user.type(screen.getByRole("textbox", { name: "File name" }), "util.ts{Enter}");
    await waitFor(() => expect(treeNames()).toContain("util.ts"));
    const created = workspace.files.list().find((f) => f.name === "util.ts")!;
    expect(created.content).toBe("");
    expect(store.getState().workspace.activeFileId).toBe(created.id);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the dialog open and explains a bad or duplicate name", async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(screen.getByRole("button", { name: "New File" }));
    const input = screen.getByRole("textbox", { name: "File name" });
    await user.type(input, "notes.txt{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/must end in/i);
    await user.clear(input);
    await user.type(input, "MAIN.ts{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/already exists/i);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("creates a folder, then a file inside it from the folder's ⋯ menu", async () => {
    const user = userEvent.setup();
    const { workspace } = await setup();
    await user.click(screen.getByRole("button", { name: "New Folder" }));
    await user.type(screen.getByRole("textbox", { name: "Folder name" }), "src{Enter}");
    await waitFor(() => expect(treeNames()).toContain("src"));

    await openRowMenu(user, "src");
    await user.click(screen.getByRole("menuitem", { name: "New File" }));
    await user.type(screen.getByRole("textbox", { name: "File name" }), "a.js{Enter}");
    await waitFor(() => expect(treeNames()).toContain("a.js"));
    expect(workspace.files.pathOf(workspace.files.list().find((f) => f.name === "a.js")!.id)).toBe("src/a.js");
  });

  it("renames a file from its ⋯ menu", async () => {
    const user = userEvent.setup();
    await setup();
    await openRowMenu(user, "styles.css");
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "New name" });
    expect(input).toHaveValue("styles.css");
    await user.clear(input);
    await user.type(input, "theme.css{Enter}");
    await waitFor(() => expect(treeNames()).toContain("theme.css"));
    expect(treeNames()).not.toContain("styles.css");
  });

  it("deletes only after the confirmation dialog is accepted", async () => {
    const user = userEvent.setup();
    const { workspace } = await setup();
    await openRowMenu(user, "styles.css");
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete styles.css?");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(treeNames()).toContain("styles.css");

    await openRowMenu(user, "styles.css");
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(treeNames()).not.toContain("styles.css"));
    expect(workspace.files.list().map((f) => f.name)).not.toContain("styles.css");
  });

  it("declines deletes when no confirmation handler is mounted", async () => {
    const user = userEvent.setup();
    const { workspace } = await setup(false);
    await openRowMenu(user, "styles.css");
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await act(async () => {});
    expect(treeNames()).toContain("styles.css");
    expect(workspace.files.list().map((f) => f.name)).toContain("styles.css");
  });

  it("states how many items a folder delete removes", async () => {
    const user = userEvent.setup();
    const { workspace, store } = await setup();
    const project = store.getState().workspace.activeProjectId!;
    await act(async () => {
      await workspace.files.createFromPaths(project, [
        { path: "lib/a.js", content: "" },
        { path: "lib/b.js", content: "" },
      ]);
    });
    await openRowMenu(user, "lib");
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("2 items");
  });

  it("opens the menu on long press, and the press does not also open the file", async () => {
    const { store } = await setup();
    const row = screen.getByRole("treeitem", { name: "main.ts" });
    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(row, { pointerType: "touch", clientX: 5, clientY: 5, button: 0 });
      act(() => {
        vi.advanceTimersByTime(600);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(screen.getByRole("menu", { name: "Actions for main.ts" })).toBeInTheDocument();
    fireEvent.pointerUp(row, { pointerType: "touch" });
    fireEvent.click(row);
    expect(store.getState().workspace.activeFileId).toBeNull();
  });

  it("cancels a long press when the finger moves", async () => {
    await setup();
    const row = screen.getByRole("treeitem", { name: "main.ts" });
    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(row, { pointerType: "touch", clientX: 5, clientY: 5, button: 0 });
      fireEvent.pointerMove(row, { pointerType: "touch", clientX: 5, clientY: 60 });
      act(() => {
        vi.advanceTimersByTime(700);
      });
    } finally {
      vi.useRealTimers();
    }
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens the menu on right-click", async () => {
    await setup();
    fireEvent.contextMenu(screen.getByRole("treeitem", { name: "main.ts" }));
    expect(screen.getByRole("menu", { name: "Actions for main.ts" })).toBeInTheDocument();
  });

  it("closes the menu on Escape and returns focus to the ⋯ button", async () => {
    const user = userEvent.setup();
    await setup();
    await user.click(screen.getByRole("treeitem", { name: "main.ts" }));
    const more = screen.getByRole("button", { name: "Actions for main.ts" });
    await user.click(more);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(more).toHaveFocus();
  });
});

describe("file commands", () => {
  it("registers New File and New Folder in the File menu, disabled without a project", async () => {
    const { commands, workspace } = renderWithServices(<div />);
    expect(commands.isEnabled("file.newFile")).toBe(false);
    await act(async () => {
      await workspace.start();
    });
    expect(commands.isEnabled("file.newFile")).toBe(true);
    expect(commands.isEnabled("file.newFolder")).toBe(true);
    // Rename and Delete need a selected item.
    expect(commands.isEnabled("file.rename")).toBe(false);
    expect(commands.isEnabled("file.delete")).toBe(false);
  });
});

describe("unsaved marks in the Explorer", () => {
  it("marks an unsaved file with * in its row, the same as its tab, and clears it on save", async () => {
    const { store } = await setup();
    const main = store.getState().projects.nodes.find((n) => n.name === "main.ts");
    expect(main).toBeDefined();
    const row = () => screen.getByRole("treeitem", { name: /main\.ts/ });
    expect(row().querySelector("[data-dirty]")).toBeNull();

    act(() => workspaceActions.setDirty(store, [main!.id]));
    expect(row().querySelector("[data-dirty='true']")).toHaveTextContent("*");
    expect(screen.getByRole("treeitem", { name: "index.html" }).querySelector("[data-dirty]")).toBeNull();

    act(() => workspaceActions.setDirty(store, []));
    expect(row().querySelector("[data-dirty]")).toBeNull();
  });
});
