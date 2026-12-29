import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { layoutActions, settingsActions, uiActions } from "../../src/app/appStore";
import { AppLayout } from "../../src/app/AppLayout";
import { SettingsDialog } from "../../src/components/Settings/SettingsDialog";
import { DEFAULT_LAYOUT, DEFAULT_SETTINGS } from "../../src/types/settings";
import { mockMatchMedia, renderWithServices } from "./testUtils";

afterEach(() => vi.unstubAllGlobals());

const openTab = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole("tab", { name }));

describe("SettingsDialog", () => {
  it("renders nothing while closed", () => {
    renderWithServices(<SettingsDialog />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens from the view.openSettings command, Escape closes and restores focus", async () => {
    const user = userEvent.setup();
    const { store, commands } = renderWithServices(
      <>
        <button type="button">opener</button>
        <SettingsDialog />
      </>,
    );
    const opener = screen.getByRole("button", { name: "opener" });
    opener.focus();
    await act(async () => {
      await commands.execute("view.openSettings");
    });
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Appearance", selected: true })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getState().ui.settingsOpen).toBe(false);
    expect(opener).toHaveFocus();
  });

  it("closes with the close button and the scrim", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.setSettingsOpen(store, true));
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => uiActions.setSettingsOpen(store, true));
    await user.click(screen.getByTestId("settings-scrim"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the pinch-zoom switch updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.setSettingsOpen(store, true));
    const toggle = screen.getByRole("switch", { name: "Block Pinch-to-Zoom" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.click(toggle);
    expect(store.getState().settings.blockPinchZoom).toBe(false);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(store.getState().settings.blockPinchZoom).toBe(true);
  });

  it("the full-width landscape switch is off by default and updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.setSettingsOpen(store, true));
    const toggle = screen.getByRole("switch", { name: "Full-width landscape" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(store.getState().settings.fullWidthLandscape).toBe(true);
  });

  it("the timeline recording switch updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.setSettingsOpen(store, true));
    await openTab(user, "Diagnostics");
    const toggle = screen.getByRole("switch", { name: "Automatic timeline recording" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.click(toggle);
    expect(store.getState().settings.timelineAutoRecord).toBe(false);
  });

  it("commits valid font sizes only and warns about the mobile clamp", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />, {
      ui: { settingsOpen: true, settingsSection: "editor", mobileMenuOpen: false, aboutOpen: false, updateAvailable: null, mobileLayout: true },
    });
    const input = screen.getByLabelText("Editor font size (px)");
    expect(screen.queryByRole("alert")).toBeNull();
    await user.clear(input);
    await user.type(input, "12");
    expect(store.getState().settings.editorFontSize).toBe(12);
    expect(screen.getByRole("alert")).toHaveTextContent("Raised to 16px on mobile");
    await user.clear(input);
    await user.type(input, "99");
    expect(store.getState().settings.editorFontSize).toBe(12);
    await user.tab();
    expect(input).toHaveValue(12);
  });

  it("does not warn about the clamp on desktop", () => {
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => {
      settingsActions.patch(store, { editorFontSize: 12 });
      uiActions.openSettings(store, "editor");
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the autosave switch and delay select take effect immediately", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.openSettings(store, "files"));
    const toggle = screen.getByRole("switch", { name: "Autosave" });
    const select = screen.getByLabelText("Autosave delay");
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(select).toHaveValue(String(DEFAULT_SETTINGS.autosaveDebounceMs));
    await user.selectOptions(select, "2000");
    expect(store.getState().settings.autosaveDebounceMs).toBe(2000);
    await user.click(toggle);
    expect(store.getState().settings.autosaveEnabled).toBe(false);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(select).toBeDisabled();
    await user.click(toggle);
    expect(store.getState().settings.autosaveEnabled).toBe(true);
    expect(select).toBeEnabled();
  });

  it("the Debugger trace step limit select changes the persisted setting and keeps an off-list value", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.openSettings(store, "run"));
    const select = screen.getByLabelText("Debugger trace step limit");
    expect(select).toHaveValue(String(DEFAULT_SETTINGS.debuggerStepLimit));
    await user.selectOptions(select, "100000");
    expect(store.getState().settings.debuggerStepLimit).toBe(100_000);
    act(() => settingsActions.patch(store, { debuggerStepLimit: 2_500 }));
    expect(screen.getByLabelText("Debugger trace step limit")).toHaveValue("2500");
  });

  it("reset layout restores the default layout", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => {
      layoutActions.patch(store, { dockHeight: 500, explorerWidth: 400 });
      uiActions.openSettings(store, "general");
    });
    await user.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(store.getState().layout).toEqual(DEFAULT_LAYOUT);
  });

  it("reset all settings needs confirmation and can be cancelled", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => {
      settingsActions.patch(store, { blockPinchZoom: false, editorFontSize: 20 });
      uiActions.openSettings(store, "general");
    });
    await user.click(screen.getByRole("button", { name: "Reset all settings" }));
    expect(store.getState().settings.editorFontSize).toBe(20);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(store.getState().settings.editorFontSize).toBe(20);
    await user.click(screen.getByRole("button", { name: "Reset all settings" }));
    await user.click(screen.getByRole("button", { name: "Confirm reset" }));
    expect(store.getState().settings).toEqual(DEFAULT_SETTINGS);
    await openTab(user, "Editor");
    expect(screen.getByLabelText("Editor font size (px)")).toHaveValue(DEFAULT_SETTINGS.editorFontSize);
  });

  it("the update-notice switch updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.openSettings(store, "general"));
    const toggle = screen.getByRole("switch", { name: "Notify about new versions" });
    await user.click(toggle);
    expect(store.getState().settings.notifyOnUpdate).toBe(!DEFAULT_SETTINGS.notifyOnUpdate);
  });

  it("the Quick-Symbol Toolbar choice patches its setting", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.openSettings(store, "editor"));
    await user.click(screen.getByRole("radio", { name: "Always Off" }));
    expect(store.getState().settings.quickSymbolToolbar).toBe("never");
  });

  it("the entry file select patches its setting and keeps a missing saved entry visible", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => {
      settingsActions.patch(store, { entryFile: "gone.ts" });
      uiActions.openSettings(store, "run");
    });
    const select = screen.getByLabelText("Entry file");
    expect(select).toHaveValue("gone.ts");
    expect(within(select).getByRole("option", { name: "gone.ts (missing)" })).toBeInTheDocument();
    await user.selectOptions(select, "");
    expect(store.getState().settings.entryFile).toBe("");
  });
});

describe("sections and navigation", () => {
  const names = ["Appearance", "Editor", "Files", "Run & Debug", "Diagnostics", "Security", "General"];

  it("wide: lists the seven sections as a vertical tablist with roving tabindex", () => {
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.setSettingsOpen(store, true));
    expect(screen.getByRole("tablist")).toHaveAttribute("aria-orientation", "vertical");
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(names);
    expect(screen.getAllByRole("tab").filter((t) => t.tabIndex === 0)).toHaveLength(1);
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Appearance");
  });

  it("wide: arrow keys, Home and End move between tabs and select them", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.setSettingsOpen(store, true));
    screen.getByRole("tab", { name: "Appearance" }).focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("tab", { name: "Editor" })).toHaveFocus();
    expect(store.getState().ui.settingsSection).toBe("editor");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName("Editor");
    await user.keyboard("{End}");
    expect(store.getState().ui.settingsSection).toBe("general");
    await user.keyboard("{ArrowDown}");
    expect(store.getState().ui.settingsSection).toBe("appearance");
    await user.keyboard("{ArrowUp}");
    expect(store.getState().ui.settingsSection).toBe("general");
    await user.keyboard("{Home}");
    expect(store.getState().ui.settingsSection).toBe("appearance");
  });

  it("deep links: openSettings(section) and the view.openSettings / vault.manage commands select the section", async () => {
    const { store, commands } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.openSettings(store, "files"));
    expect(screen.getByRole("tab", { name: "Files", selected: true })).toBeInTheDocument();
    await act(async () => {
      await commands.execute("view.openSettings", { section: "diagnostics" });
    });
    expect(screen.getByRole("tab", { name: "Diagnostics", selected: true })).toBeInTheDocument();
    await act(async () => {
      await commands.execute("view.openSettings", { section: "nonsense" });
    });
    expect(screen.getByRole("tab", { name: "Appearance", selected: true })).toBeInTheDocument();
    act(() => uiActions.setSettingsOpen(store, false));
    expect(store.getState().ui.settingsSection).toBeNull();
  });

  it("closing resets the section so the next open starts at the default", () => {
    const { store } = renderWithServices(<SettingsDialog />);
    act(() => uiActions.openSettings(store, "run"));
    act(() => uiActions.setSettingsOpen(store, false));
    act(() => uiActions.setSettingsOpen(store, true));
    expect(screen.getByRole("tab", { name: "Appearance", selected: true })).toBeInTheDocument();
  });

  it("phone: shows the section list, opens a section with Back, and deep links straight to detail", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDialog />, {
      ui: { settingsOpen: true, settingsSection: null, mobileMenuOpen: false, aboutOpen: false, updateAvailable: null, mobileLayout: true },
    });
    expect(screen.queryByRole("tab")).toBeNull();
    const list = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(names);
    await user.click(within(list).getByRole("button", { name: "Files" }));
    expect(store.getState().ui.settingsSection).toBe("files");
    expect(screen.getByRole("switch", { name: "Autosave" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Settings sections" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(store.getState().ui.settingsSection).toBeNull();
    expect(screen.getByRole("navigation", { name: "Settings sections" })).toBeInTheDocument();
    act(() => uiActions.openSettings(store, "security"));
    expect(screen.getByRole("heading", { name: "SECURITY" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("AppLayout integration", () => {
  it("renders the drawer from the layout and publishes --editor-font-size", () => {
    mockMatchMedia(true);
    const { store, container } = renderWithServices(<AppLayout />);
    act(() => settingsActions.patch(store, { editorFontSize: 12 }));
    const shell = container.querySelector<HTMLElement>("[data-layout]");
    expect(shell?.style.getPropertyValue("--editor-font-size")).toBe("16px");
    act(() => settingsActions.patch(store, { editorFontSize: 20 }));
    expect(shell?.style.getPropertyValue("--editor-font-size")).toBe("20px");
    act(() => uiActions.setSettingsOpen(store, true));
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
  });
});
