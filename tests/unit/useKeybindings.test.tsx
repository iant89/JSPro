import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useKeybindings } from "../../src/app/useKeybindings";
import { AppServicesProvider } from "../../src/app/StoreContext";
import { createServices } from "./testUtils";

function Host() {
  useKeybindings();
  return null;
}

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  window.dispatchEvent(event);
  return event;
}

describe("useKeybindings", () => {
  it("cancels the browser default of a disabled command only when it claims its shortcut", () => {
    const services = createServices();
    const run = vi.fn();
    services.commands.register({ id: "t.claim", title: "Claim", category: "Debug", shortcut: "F7", claimShortcut: true, when: () => false, run });
    services.commands.register({ id: "t.plain", title: "Plain", category: "Debug", shortcut: "F8", when: () => false, run });
    render(
      <AppServicesProvider value={services}>
        <Host />
      </AppServicesProvider>,
    );
    expect(press("F7").defaultPrevented).toBe(true);
    expect(press("F8").defaultPrevented).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("F5 is claimed by the real Run command even when Run cannot act", () => {
    const services = createServices(); // no ExecutionService wired: run.run is disabled
    render(
      <AppServicesProvider value={services}>
        <Host />
      </AppServicesProvider>,
    );
    expect(press("F5").defaultPrevented).toBe(true);
  });
});
