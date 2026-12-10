import { describe, expect, it } from "vitest";
import { createAppStore, layoutActions, settingsActions, uiActions } from "../../src/app/appStore";
import { DEFAULT_LAYOUT, DEFAULT_SETTINGS } from "../../src/types/settings";

describe("appStore", () => {
  it("starts from defaults with pinch-zoom lock ON", () => {
    const store = createAppStore();
    expect(store.getState().layout).toEqual(DEFAULT_LAYOUT);
    expect(store.getState().settings).toEqual(DEFAULT_SETTINGS);
    expect(store.getState().settings.blockPinchZoom).toBe(true);
    expect(store.getState().execution.status).toBe("Idle");
  });

  it("toggles layout panels independently", () => {
    const store = createAppStore();
    layoutActions.toggleExplorer(store);
    expect(store.getState().layout.explorerOpen).toBe(!DEFAULT_LAYOUT.explorerOpen);
    expect(store.getState().layout.previewOpen).toBe(DEFAULT_LAYOUT.previewOpen);
    layoutActions.togglePreview(store);
    expect(store.getState().layout.previewOpen).toBe(!DEFAULT_LAYOUT.previewOpen);
  });

  it("showDockTab opens the dock on the requested tab", () => {
    const store = createAppStore();
    layoutActions.patch(store, { dockOpen: false });
    layoutActions.showDockTab(store, "problems");
    expect(store.getState().layout).toMatchObject({ dockOpen: true, dockTab: "problems" });
  });

  it("patches settings without touching other slices", () => {
    const store = createAppStore();
    const layoutBefore = store.getState().layout;
    settingsActions.patch(store, { blockPinchZoom: false });
    expect(store.getState().settings.blockPinchZoom).toBe(false);
    expect(store.getState().layout).toBe(layoutBefore);
  });

  it("uiActions are no-ops when the value is unchanged", () => {
    const store = createAppStore();
    const before = store.getState();
    uiActions.setSettingsOpen(store, false);
    expect(store.getState()).toBe(before);
  });
});

describe("mobile slide-over exclusion", () => {
  function mobileStore() {
    const store = createAppStore();
    uiActions.setMobileLayout(store, true);
    return store;
  }

  it("opening one slide-over closes the others on mobile", () => {
    const store = mobileStore();
    layoutActions.toggleExplorer(store);
    expect(store.getState().layout.explorerOpen).toBe(true);
    layoutActions.togglePreview(store);
    expect(store.getState().layout).toMatchObject({ explorerOpen: false, previewOpen: true });
    uiActions.setMobileMenuOpen(store, true);
    expect(store.getState().layout).toMatchObject({ explorerOpen: false, previewOpen: false });
    expect(store.getState().ui.mobileMenuOpen).toBe(true);
    layoutActions.toggleExplorer(store);
    expect(store.getState().ui.mobileMenuOpen).toBe(false);
    expect(store.getState().layout.explorerOpen).toBe(true);
  });

  it("closing does not open anything else", () => {
    const store = mobileStore();
    layoutActions.toggleExplorer(store);
    layoutActions.toggleExplorer(store);
    expect(store.getState().layout).toMatchObject({ explorerOpen: false, previewOpen: false });
  });

  it("panels are independent on the desktop layout", () => {
    const store = createAppStore();
    layoutActions.toggleExplorer(store);
    layoutActions.togglePreview(store);
    expect(store.getState().layout).toMatchObject({ explorerOpen: true, previewOpen: true });
  });

  it("entering mobile closes drawers; leaving it closes the menu", () => {
    const store = createAppStore();
    layoutActions.patch(store, { explorerOpen: true, previewOpen: true });
    uiActions.setMobileLayout(store, true);
    expect(store.getState().layout).toMatchObject({ explorerOpen: false, previewOpen: false });
    uiActions.setMobileMenuOpen(store, true);
    uiActions.setMobileLayout(store, false);
    expect(store.getState().ui.mobileMenuOpen).toBe(false);
  });

  it("about dialog state toggles", () => {
    const store = createAppStore();
    uiActions.setAboutOpen(store, true);
    expect(store.getState().ui.aboutOpen).toBe(true);
  });
});

describe("settings slide-over exclusivity (mobile)", () => {
  it("opening settings closes the explorer, preview and menu; opening them closes settings", () => {
    const store = createAppStore();
    uiActions.setMobileLayout(store, true);
    uiActions.setMobileMenuOpen(store, true);
    layoutActions.setExplorerOpen(store, true);
    expect(store.getState().ui.mobileMenuOpen).toBe(false);
    uiActions.setSettingsOpen(store, true);
    expect(store.getState().ui.settingsOpen).toBe(true);
    expect(store.getState().layout.explorerOpen).toBe(false);
    layoutActions.setPreviewOpen(store, true);
    expect(store.getState().ui.settingsOpen).toBe(false);
    uiActions.setSettingsOpen(store, true);
    uiActions.setMobileMenuOpen(store, true);
    expect(store.getState().ui.settingsOpen).toBe(false);
    expect(store.getState().layout.previewOpen).toBe(false);
  });

  it("openSettings opens at a section, is exclusive on mobile, and closing clears the section", () => {
    const store = createAppStore();
    uiActions.setMobileLayout(store, true);
    layoutActions.setExplorerOpen(store, true);
    uiActions.openSettings(store, "security");
    expect(store.getState().ui).toMatchObject({ settingsOpen: true, settingsSection: "security" });
    expect(store.getState().layout.explorerOpen).toBe(false);
    uiActions.setSettingsSection(store, null);
    expect(store.getState().ui.settingsSection).toBeNull();
    uiActions.openSettings(store, "editor");
    uiActions.setMobileMenuOpen(store, true);
    expect(store.getState().ui).toMatchObject({ settingsOpen: false, settingsSection: null });
    uiActions.openSettings(store);
    uiActions.setSettingsOpen(store, false);
    expect(store.getState().ui.settingsSection).toBeNull();
  });

  it("does not enforce exclusivity on desktop", () => {
    const store = createAppStore();
    layoutActions.setExplorerOpen(store, true);
    uiActions.setSettingsOpen(store, true);
    expect(store.getState().layout.explorerOpen).toBe(true);
    expect(store.getState().ui.settingsOpen).toBe(true);
  });
});
