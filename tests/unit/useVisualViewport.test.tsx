import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVisualViewport } from "../../src/hooks/useVisualViewport";

class FakeVisualViewport extends EventTarget {
  width = 375;
  height = 667;
  offsetTop = 0;
}

function install(vv: FakeVisualViewport | undefined) {
  Object.defineProperty(window, "visualViewport", { configurable: true, value: vv });
}

afterEach(() => {
  install(undefined);
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
});

describe("useVisualViewport", () => {
  it("writes --app-height and reports keyboard inset from visualViewport", () => {
    const vv = new FakeVisualViewport();
    install(vv);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(667);
    const { result } = renderHook(() => useVisualViewport());
    expect(result.current).toMatchObject({ height: 667, keyboardInset: 0 });
    expect(document.documentElement.style.getPropertyValue("--app-height")).toBe("667px");

    act(() => {
      vv.height = 400;
      vv.dispatchEvent(new Event("resize"));
    });
    expect(result.current.height).toBe(400);
    expect(result.current.keyboardInset).toBe(267);
    expect(document.documentElement.style.getPropertyValue("--app-height")).toBe("400px");
    expect(document.documentElement.style.getPropertyValue("--keyboard-inset")).toBe("267px");

    act(() => {
      vv.offsetTop = 50;
      vv.dispatchEvent(new Event("scroll"));
    });
    expect(result.current.offsetTop).toBe(50);
    expect(document.documentElement.style.getPropertyValue("--app-offset-top")).toBe("50px");
  });

  it("falls back to innerHeight when visualViewport is absent", () => {
    install(undefined);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(500);
    const { result } = renderHook(() => useVisualViewport());
    expect(result.current).toMatchObject({ height: 500, keyboardInset: 0, offsetTop: 0 });
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(420);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(result.current.height).toBe(420);
    expect(document.documentElement.style.getPropertyValue("--app-height")).toBe("420px");
  });

  it("removes its listeners on unmount", () => {
    const vv = new FakeVisualViewport();
    install(vv);
    const remove = vi.spyOn(vv, "removeEventListener");
    const { unmount } = renderHook(() => useVisualViewport());
    unmount();
    expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(remove).toHaveBeenCalledWith("scroll", expect.any(Function));
  });
});
