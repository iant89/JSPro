import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { layoutActions, settingsActions, uiActions } from "../../src/app/appStore";
import { AppLayout } from "../../src/app/AppLayout";
import { SettingsDrawer } from "../../src/components/Settings/SettingsDrawer";
import { DEFAULT_LAYOUT, DEFAULT_SETTINGS } from "../../src/types/settings";
import { mockMatchMedia, renderWithServices } from "./testUtils";

afterEach(() => vi.unstubAllGlobals());

describe("SettingsDrawer", () => {
  it("renders nothing while closed", () => {
    renderWithServices(<SettingsDrawer />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens from the view.openSettings command, Escape closes and restores focus", async () => {
    const user = userEvent.setup();
    const { store, commands } = renderWithServices(
      <>
        <button type="button">opener</button>
        <SettingsDrawer />
      </>,
    );
    const opener = screen.getByRole("button", { name: "opener" });
    opener.focus();
    await act(async () => {
      await commands.execute("view.openSettings");
    });
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveFocus();
    expect(dialog).toHaveTextContent("More settings appear as features land.");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(store.getState().ui.settingsOpen).toBe(false);
    expect(opener).toHaveFocus();
  });

  it("closes with the close button and the scrim", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDrawer />);
    act(() => uiActions.setSettingsOpen(store, true));
    await user.click(screen.getByRole("button", { name: "Close settings" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => uiActions.setSettingsOpen(store, true));
    await user.click(screen.getByTestId("drawer-scrim"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the pinch-zoom switch updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDrawer />);
    act(() => uiActions.setSettingsOpen(store, true));
    const toggle = screen.getByRole("switch", { name: "Block Pinch-to-Zoom" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.click(toggle);
    expect(store.getState().settings.blockPinchZoom).toBe(false);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(store.getState().settings.blockPinchZoom).toBe(true);
  });

  it("the timeline recording switch updates the store", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDrawer />);
    act(() => uiActions.setSettingsOpen(store, true));
    const toggle = screen.getByRole("switch", { name: "Automatic timeline recording" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.click(toggle);
    expect(store.getState().settings.timelineAutoRecord).toBe(false);
  });

  it("commits valid font sizes only and warns about the mobile clamp", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDrawer />, {
      ui: { settingsOpen: true, mobileMenuOpen: false, aboutOpen: false, updateAvailable: null, mobileLayout: true },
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
    const { store } = renderWithServices(<SettingsDrawer />);
    act(() => {
      settingsActions.patch(store, { editorFontSize: 12 });
      uiActions.setSettingsOpen(store, true);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("the autosave switch and delay select take effect immediately", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDrawer />);
    act(() => uiActions.setSettingsOpen(store, true));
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
    const { store } = renderWithServices(<SettingsDrawer />);
    act(() => uiActions.setSettingsOpen(store, true));
    const select = screen.getByLabelText("Debugger trace step limit");
    expect(select).toHaveValue(String(DEFAULT_SETTINGS.debuggerStepLimit));
    await user.selectOptions(select, "100000");
    expect(store.getState().settings.debuggerStepLimit).toBe(100_000);
    act(() => settingsActions.patch(store, { debuggerStepLimit: 2_500 }));
    expect(screen.getByLabelText("Debugger trace step limit")).toHaveValue("2500");
  });

  it("reset layout restores the default layout", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDrawer />);
    act(() => {
      layoutActions.patch(store, { dockHeight: 500, explorerWidth: 400 });
      uiActions.setSettingsOpen(store, true);
    });
    await user.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(store.getState().layout).toEqual(DEFAULT_LAYOUT);
  });

  it("reset all settings needs confirmation and can be cancelled", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<SettingsDrawer />);
    act(() => {
      settingsActions.patch(store, { blockPinchZoom: false, editorFontSize: 20 });
      uiActions.setSettingsOpen(store, true);
    });
    await user.click(screen.getByRole("button", { name: "Reset all settings" }));
    expect(store.getState().settings.editorFontSize).toBe(20);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(store.getState().settings.editorFontSize).toBe(20);
    await user.click(screen.getByRole("button", { name: "Reset all settings" }));
    await user.click(screen.getByRole("button", { name: "Confirm reset" }));
    expect(store.getState().settings).toEqual(DEFAULT_SETTINGS);
    expect(screen.getByLabelText("Editor font size (px)")).toHaveValue(DEFAULT_SETTINGS.editorFontSize);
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
