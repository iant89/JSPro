import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useDialogTabTrap } from "../../src/hooks/trapTabFocus";

function Harness() {
  useDialogTabTrap();
  return (
    <>
      <button>outside</button>
      <div role="dialog" aria-modal="true" aria-label="Demo" tabIndex={-1}>
        <button>first</button>
        <button>last</button>
      </div>
    </>
  );
}

describe("useDialogTabTrap", () => {
  it("wraps Tab and Shift+Tab inside the topmost modal dialog", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    // jsdom has no layout, so every element reports no client rects; fake them so they count as visible.
    for (const el of document.querySelectorAll("button")) el.getClientRects = () => [{}] as unknown as DOMRectList;
    screen.getByRole("button", { name: "last" }).focus();
    await user.tab();
    expect(screen.getByRole("button", { name: "first" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "last" })).toHaveFocus();
  });

  it("pulls focus back in when it sits outside the dialog", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    for (const el of document.querySelectorAll("button")) el.getClientRects = () => [{}] as unknown as DOMRectList;
    screen.getByRole("button", { name: "outside" }).focus();
    await user.tab();
    expect(screen.getByRole("button", { name: "first" })).toHaveFocus();
  });
});
