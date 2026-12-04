import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Drawer } from "../../src/components/Drawer/Drawer";

function Harness({ moveFocus }: { moveFocus: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      <input aria-label="elsewhere" />
      {open && (
        <Drawer side="right" label="Test" onClose={() => setOpen(false)}>
          <button
            onClick={() => {
              if (moveFocus) screen.getByLabelText("elsewhere").focus();
              setOpen(false);
            }}
          >
            go
          </button>
        </Drawer>
      )}
    </>
  );
}

describe("Drawer focus", () => {
  it("returns focus to the opener on close", async () => {
    const user = userEvent.setup();
    render(<Harness moveFocus={false} />);
    await user.click(screen.getByText("opener"));
    await user.click(screen.getByText("go"));
    expect(screen.getByText("opener")).toHaveFocus();
  });

  it("leaves focus alone when a command moved it elsewhere before closing", async () => {
    const user = userEvent.setup();
    render(<Harness moveFocus />);
    await user.click(screen.getByText("opener"));
    await user.click(screen.getByText("go"));
    expect(screen.getByLabelText("elsewhere")).toHaveFocus();
  });
});
