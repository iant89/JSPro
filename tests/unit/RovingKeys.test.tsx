import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { uiActions } from "../../src/app/appStore";
import { EditorWorkspace } from "../../src/components/Editor/EditorWorkspace";
import { SettingsDialog } from "../../src/components/Settings/SettingsDialog";
import { renderWithServices } from "./testUtils";

describe("radio groups and tab lists take arrow keys", () => {
  it("Settings ChoiceGroup: one tab stop, arrows select and move focus, wrap, Home and End", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.setSettingsOpen(store, true));
    await user.click(screen.getByRole("tab", { name: /^Editor/ }));
    const group = screen.getByRole("radiogroup", { name: "Quick-Symbol Toolbar" });
    const radios = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));
    expect(radios.length).toBeGreaterThanOrEqual(2);
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    expect(radios[0]!.tabIndex).toBe(0);

    radios[0]!.focus();
    await user.keyboard("{ArrowRight}");
    expect(radios[1]).toHaveFocus();
    expect(radios[1]).toHaveAttribute("aria-checked", "true");
    await user.keyboard("{ArrowRight}");
    expect(radios[2 % radios.length]).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    await user.keyboard("{Home}");
    expect(radios[0]).toHaveFocus();
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    await user.keyboard("{ArrowUp}");
    expect(radios[radios.length - 1]).toHaveFocus();
    await user.keyboard("{End}");
    expect(radios[radios.length - 1]).toHaveFocus();
  });

  it("editor tabs: arrows activate and focus the neighbouring tab", async () => {
    const user = userEvent.setup();
    const { store, workspace, commands } = renderWithServices(<EditorWorkspace />);
    await act(() => workspace.start());
    const files = workspace.files.list().filter((f) => f.kind === "file").slice(0, 2);
    for (const f of files) await act(async () => void (await commands.execute("editor.openFile", { fileId: f.id })));
    await screen.findByTestId("code-editor");
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    expect(tabs.filter((t) => t.tabIndex === 0)).toHaveLength(1);
    tabs[1]!.focus();
    await user.keyboard("{ArrowLeft}");
    expect(tabs[0]).toHaveFocus();
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(store.getState().workspace.activeFileId).toBe(files[0]!.id);
    await user.keyboard("{ArrowLeft}");
    expect(tabs[1]).toHaveFocus();
  });
});
