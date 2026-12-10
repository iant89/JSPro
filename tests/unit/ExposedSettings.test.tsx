import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { settingsActions, uiActions } from "../../src/app/appStore";
import { SettingsDialog } from "../../src/components/Settings/SettingsDialog";
import { DEFAULT_SETTINGS } from "../../src/types/settings";
import { renderWithServices } from "./testUtils";

afterEach(() => vi.unstubAllGlobals());

function openSection(store: Parameters<typeof uiActions.setSettingsOpen>[0], tab: string) {
  act(() => uiActions.setSettingsOpen(store, true));
  return screen.getByRole("tab", { name: tab });
}

describe("Settings: wired settings exposed in the UI", () => {
  it("font family select changes the editor font and keeps an unknown saved value visible", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    const tab = openSection(store, "Editor");
    await user.click(tab);
    const select = screen.getByLabelText("Font family");
    expect(select).toHaveValue(DEFAULT_SETTINGS.editorFontFamily);
    await user.selectOptions(select, "Courier New");
    expect(store.getState().settings.editorFontFamily).toBe('"Courier New", Courier, monospace');
  });

  it("shows a saved font family that is not in the preset list", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => settingsActions.patch(store, { editorFontFamily: "Fira Code, monospace" }));
    const tab = openSection(store, "Editor");
    await user.click(tab);
    expect(screen.getByLabelText("Font family")).toHaveValue("Fira Code, monospace");
    expect(screen.getByRole("option", { name: "Custom (saved font)" })).toBeInTheDocument();
  });

  it("tab size select commits a number", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    await user.click(openSection(store, "Editor"));
    const select = screen.getByLabelText("Tab size");
    expect(select).toHaveValue("2");
    await user.selectOptions(select, "8");
    expect(store.getState().settings.tabSize).toBe(8);
  });

  it("line wrapping switch updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    await user.click(openSection(store, "Editor"));
    const toggle = screen.getByRole("switch", { name: "Line wrapping" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(store.getState().settings.lineWrapping).toBe(true);
  });

  it("diagnostics delay select commits a number", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    await user.click(openSection(store, "Diagnostics"));
    const select = screen.getByLabelText("Diagnostics delay");
    expect(select).toHaveValue("400");
    await user.selectOptions(select, "1500");
    expect(store.getState().settings.diagnosticsDebounceMs).toBe(1500);
  });

  it("preview auto-refresh switch updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    await user.click(openSection(store, "Run & Debug"));
    const toggle = screen.getByRole("switch", { name: "Preview auto-refresh" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.click(toggle);
    expect(store.getState().settings.previewAutoRefresh).toBe(false);
  });

  it("keep console switch updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    await user.click(openSection(store, "Run & Debug"));
    const toggle = screen.getByRole("switch", { name: "Keep console between runs" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(store.getState().settings.preserveConsoleBetweenRuns).toBe(true);
  });
});
