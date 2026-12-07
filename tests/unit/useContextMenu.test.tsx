import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONG_PRESS_MS, useContextMenu } from "../../src/components/ContextMenu/useContextMenu";

function Harness() {
  const menu = useContextMenu();
  return (
    <div data-testid="editor" {...menu.triggerProps}>
      <div className="cm-gutters">
        <div data-testid="gutter-line" />
      </div>
      <div data-testid="content" />
      <output data-testid="state">{menu.position ? "open" : "closed"}</output>
    </div>
  );
}

function touch(type: string, target: Element): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerType: "touch", isPrimary: true, pointerId: 1, clientX: 5, clientY: 5 });
  act(() => {
    target.dispatchEvent(event);
  });
}

describe("useContextMenu long-press", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens after a held touch", () => {
    render(<Harness />);
    touch("pointerdown", screen.getByTestId("content"));
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS + 10));
    expect(screen.getByTestId("state").textContent).toBe("open");
  });

  it("does not arm a long-press from a gutter tap", () => {
    render(<Harness />);
    touch("pointerdown", screen.getByTestId("gutter-line"));
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS + 10));
    expect(screen.getByTestId("state").textContent).toBe("closed");
  });

  it("is disarmed by a release whose target was detached (re-rendered gutter)", () => {
    render(<Harness />);
    const content = screen.getByTestId("content");
    touch("pointerdown", content);
    // The release never bubbles to the trigger element, as when the touched node was replaced mid-tap.
    const orphan = document.createElement("div");
    document.body.appendChild(orphan);
    touch("pointerup", orphan);
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS + 10));
    expect(screen.getByTestId("state").textContent).toBe("closed");
  });
});
