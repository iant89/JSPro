import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../../src/app/App";
import { createAppStore, settingsActions } from "../../src/app/appStore";
import { CommandRegistry } from "../../src/app/commands";
import { AppServicesProvider } from "../../src/app/StoreContext";

function renderApp() {
  const store = createAppStore();
  const commands = new CommandRegistry({ store });
  render(
    <AppServicesProvider value={{ store, commands }}>
      <App />
    </AppServicesProvider>,
  );
  return { store };
}

const gesture = () => {
  const event = new Event("gesturestart", { cancelable: true });
  document.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("App", () => {
  it("renders the shell", () => {
    renderApp();
    expect(screen.getByRole("heading", { name: "JSPro" })).toBeInTheDocument();
  });

  it("follows the blockPinchZoom setting live", () => {
    const { store } = renderApp();
    expect(gesture()).toBe(true);
    act(() => settingsActions.patch(store, { blockPinchZoom: false }));
    expect(gesture()).toBe(false);
  });
});
