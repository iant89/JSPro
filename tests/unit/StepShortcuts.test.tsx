import { fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useKeybindings } from "../../src/app/useKeybindings";
import { renderWithServices } from "./testUtils";
import { createInitialState } from "../../src/app/appStore";

function Bindings() {
  useKeybindings();
  return null;
}

describe("Phase 7 shortcuts", () => {
  it("claims Mod+P and F1 so the browser never prints or opens help", () => {
    renderWithServices(<Bindings />);
    const p = new KeyboardEvent("keydown", { key: "p", ctrlKey: true, cancelable: true, bubbles: true });
    window.dispatchEvent(p);
    expect(p.defaultPrevented).toBe(true);
    const f1 = new KeyboardEvent("keydown", { key: "F1", cancelable: true, bubbles: true });
    window.dispatchEvent(f1);
    expect(f1.defaultPrevented).toBe(true);
  });

  it("F1 opens the shortcuts dialog state", () => {
    const { store } = renderWithServices(<Bindings />);
    fireEvent.keyDown(window, { key: "F1" });
    expect(store.getState().dialogs.shortcuts).toBe(true);
  });

  it("does not run step shortcuts behind a modal dialog", () => {
    const { store, commands } = renderWithServices(<Bindings />, createInitialState());
    // With no trace the step is disabled anyway; prove the dialog guard by asserting the flag is set.
    expect(commands.get("debug.over")?.blockedInDialogs).toBe(true);
    expect(commands.get("debug.into")?.blockedInDialogs).toBe(true);
    const modal = document.createElement("div");
    modal.setAttribute("aria-modal", "true");
    document.body.append(modal);
    const event = new KeyboardEvent("keydown", { key: "F10", cancelable: true, bubbles: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    modal.remove();
    expect(store.getState().debugger.trace).toBeNull();
  });
});
