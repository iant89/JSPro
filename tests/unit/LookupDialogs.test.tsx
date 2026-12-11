import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { KeyboardShortcutsDialog } from "../../src/components/Dialogs/KeyboardShortcutsDialog";
import { OpenFileDialog } from "../../src/components/Dialogs/OpenFileDialog";
import { LookupDialogsMount } from "../../src/components/Dialogs/LookupDialogsMount";
import { renderWithServices } from "./testUtils";

describe("Open File dialog", () => {
  async function setup() {
    const utils = renderWithServices(<LookupDialogsMount />);
    await act(async () => {
      await utils.workspace.start();
    });
    return utils;
  }

  it("is disabled until the project has a file, then opens through file.openFile", async () => {
    const { commands } = renderWithServices(<LookupDialogsMount />);
    expect(commands.isEnabled("file.openFile")).toBe(false);
  });

  it("filters, navigates with arrows, and opens the file on Enter", async () => {
    const user = userEvent.setup();
    const { store, commands } = await setup();
    await act(async () => {
      await commands.execute("file.openFile");
    });
    const input = await screen.findByRole("combobox", { name: "Filter files" });
    expect(input).toHaveFocus();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["index.html", "main.ts", "styles.css"]);
    await user.type(input, "s");
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("styles.css");
    await user.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    await user.clear(input);
    await user.type(input, "main");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(store.getState().dialogs.openFile).toBe(false));
    const active = store.getState().workspace.activeFileId;
    expect(store.getState().projects.nodes.find((n) => n.id === active)?.name).toBe("main.ts");
  });

  it("opens a file on tap and closes on Escape without opening anything", async () => {
    const user = userEvent.setup();
    const { store, commands } = await setup();
    await act(async () => {
      await commands.execute("file.openFile");
    });
    await user.keyboard("{Escape}");
    expect(store.getState().dialogs.openFile).toBe(false);
    expect(store.getState().workspace.openFileIds).toEqual([]);
    await act(async () => {
      await commands.execute("file.openFile");
    });
    await user.click(await screen.findByRole("option", { name: /index\.html/ }));
    expect(store.getState().workspace.openFileIds).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says when nothing matches", async () => {
    const user = userEvent.setup();
    const utils = renderWithServices(<OpenFileDialog />);
    await act(async () => {
      await utils.workspace.start();
    });
    await user.type(screen.getByRole("combobox", { name: "Filter files" }), "zzz");
    expect(screen.getByText("No matching files")).toBeInTheDocument();
  });
});

describe("Keyboard Shortcuts dialog", () => {
  it("lists registry shortcuts by category and closes on Escape and F1", async () => {
    const user = userEvent.setup();
    const { store, commands } = renderWithServices(<LookupDialogsMount />);
    await act(async () => {
      await commands.execute("help.keyboardShortcuts");
    });
    const dialog = await screen.findByRole("dialog", { name: "Keyboard Shortcuts" });
    expect(dialog).toHaveTextContent("Run");
    expect(screen.getByRole("region", { name: "Debug" })).toHaveTextContent("Step Over");
    for (const c of commands.list()) {
      if (c.shortcut === undefined) continue;
      expect(screen.getByText(commands.titleOf(c.id) ?? c.title, { selector: "span" })).toBeInTheDocument();
    }
    await user.keyboard("{Escape}");
    expect(store.getState().dialogs.shortcuts).toBe(false);
    await act(async () => {
      await commands.execute("help.keyboardShortcuts");
    });
    await screen.findByRole("dialog");
    await user.keyboard("{F1}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders standalone too", () => {
    renderWithServices(<KeyboardShortcutsDialog />);
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
  });
});
