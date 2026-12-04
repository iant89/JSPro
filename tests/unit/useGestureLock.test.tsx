import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useGestureLock } from "../../src/hooks/useGestureLock";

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
