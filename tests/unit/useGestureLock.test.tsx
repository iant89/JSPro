import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useGestureLock, VIEWPORT_BLOCKED, VIEWPORT_PINCH_ALLOWED } from "../../src/hooks/useGestureLock";

function dispatchGesture(): Event {
  const event = new Event("gesturestart", { cancelable: true });
  document.dispatchEvent(event);
  return event;
}

describe("useGestureLock", () => {
  it("cancels gesturestart while enabled", () => {
    renderHook(() => useGestureLock(true));
    expect(dispatchGesture().defaultPrevented).toBe(true);
  });

  it("does nothing while disabled", () => {
    renderHook(() => useGestureLock(false));
    expect(dispatchGesture().defaultPrevented).toBe(false);
  });

  it("removes the listener when toggled off and on unmount", () => {
    const { rerender, unmount } = renderHook(({ on }) => useGestureLock(on), { initialProps: { on: true } });
    rerender({ on: false });
    expect(dispatchGesture().defaultPrevented).toBe(false);
    rerender({ on: true });
    expect(dispatchGesture().defaultPrevented).toBe(true);
    unmount();
    expect(dispatchGesture().defaultPrevented).toBe(false);
  });
});

describe("useGestureLock pinch-allowed state", () => {
  it("relaxes the viewport meta and marks <html> while off, and restores it when on", () => {
    const meta = document.createElement("meta");
    meta.name = "viewport";
    meta.content = VIEWPORT_BLOCKED;
    document.head.appendChild(meta);
    const { rerender, unmount } = renderHook(({ on }) => useGestureLock(on), { initialProps: { on: false } });
    expect(meta.content).toBe(VIEWPORT_PINCH_ALLOWED);
    expect(meta.content).not.toContain("user-scalable=no");
    expect(document.documentElement.getAttribute("data-pinch-zoom")).toBe("allowed");
    rerender({ on: true });
    expect(meta.content).toBe(VIEWPORT_BLOCKED);
    expect(document.documentElement.hasAttribute("data-pinch-zoom")).toBe(false);
    rerender({ on: false });
    unmount();
    expect(meta.content).toBe(VIEWPORT_BLOCKED);
    meta.remove();
  });
});
