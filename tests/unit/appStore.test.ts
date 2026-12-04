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
