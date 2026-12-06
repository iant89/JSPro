import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { layoutActions } from "../../src/app/appStore";
import { useCollapseDockOnKeyboard } from "../../src/hooks/useCollapseDockOnKeyboard";
import { createServices } from "./testUtils";

function setup(mobile: boolean) {
  const { store } = createServices();
  const hook = renderHook(({ inset }) => useCollapseDockOnKeyboard(store, mobile, inset), {
    initialProps: { inset: 0 },
  });
  return { store, ...hook };
}

describe("useCollapseDockOnKeyboard", () => {
  it("collapses the dock when the keyboard opens on mobile and leaves it closed afterwards", () => {
    const { store, rerender } = setup(true);
    expect(store.getState().layout.dockOpen).toBe(true);
    rerender({ inset: 300 });
    expect(store.getState().layout.dockOpen).toBe(false);
    rerender({ inset: 0 });
    expect(store.getState().layout.dockOpen).toBe(false);
  });

  it("lets the user reopen the dock while the keyboard stays open", () => {
    const { store, rerender } = setup(true);
    rerender({ inset: 300 });
    act(() => layoutActions.toggleDock(store));
    expect(store.getState().layout.dockOpen).toBe(true);
    rerender({ inset: 310 });
    expect(store.getState().layout.dockOpen).toBe(true);
  });

  it("ignores small insets (browser chrome) and the desktop layout", () => {
    const small = setup(true);
    small.rerender({ inset: 80 });
    expect(small.store.getState().layout.dockOpen).toBe(true);
    const desktop = setup(false);
    desktop.rerender({ inset: 300 });
    expect(desktop.store.getState().layout.dockOpen).toBe(true);
  });
});
