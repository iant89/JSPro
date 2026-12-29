import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../../src/app/App";
import { settingsActions } from "../../src/app/appStore";
import { AppServicesProvider } from "../../src/app/StoreContext";
import { createServices } from "./testUtils";

function renderApp() {
  const services = createServices();
  const { store } = services;
  render(
    <AppServicesProvider value={services}>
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

  it("sets data-full-width-landscape from the setting, off by default", () => {
    const { store } = renderApp();
    expect(document.documentElement.dataset.fullWidthLandscape).toBe("false");
    act(() => settingsActions.patch(store, { fullWidthLandscape: true }));
    expect(document.documentElement.dataset.fullWidthLandscape).toBe("true");
  });
});
