import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_NOTIFICATIONS, notificationActions, settingsActions } from "../../src/app/appStore";
import { AUTO_DISMISS_MS, ToastHost } from "../../src/components/Toasts/ToastHost";
import { renderWithServices } from "./testUtils";

afterEach(() => vi.useRealTimers());

describe("notifications", () => {
  it("dedupes identical messages and caps the list", () => {
    const { store } = renderWithServices(<ToastHost />);
    notificationActions.push(store, "error", "same");
    notificationActions.push(store, "error", "same");
    expect(store.getState().notifications.items).toHaveLength(1);
    for (let i = 0; i < 10; i++) notificationActions.push(store, "info", `m${i}`);
    expect(store.getState().notifications.items).toHaveLength(MAX_NOTIFICATIONS);
  });
});

describe("ToastHost", () => {
  it("renders nothing without notifications", () => {
    renderWithServices(<ToastHost />);
    expect(screen.queryByLabelText("Notifications")).toBeNull();
  });

  it("shows errors as alerts that stay until dismissed", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<ToastHost />);
    act(() => notificationActions.push(store, "error", "Browser storage is full."));
    expect(screen.getByRole("alert")).toHaveTextContent("Browser storage is full.");
    await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(store.getState().notifications.items).toEqual([]);
  });

  it("auto-dismisses non-error notices", () => {
    vi.useFakeTimers();
    const { store } = renderWithServices(<ToastHost />);
    act(() => {
      notificationActions.push(store, "info", "Saved");
      notificationActions.push(store, "error", "Failed");
    });
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    act(() => vi.advanceTimersByTime(AUTO_DISMISS_MS + 10));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("lifts above the Quick-Symbol Toolbar only while the toolbar is drawn", () => {
    const { store } = renderWithServices(<ToastHost />);
    act(() => notificationActions.push(store, "error", "Failed"));
    const host = () => screen.getByLabelText("Notifications");
    expect(host().className).not.toMatch(/aboveToolbar/);

    act(() => settingsActions.patch(store, { quickSymbolToolbar: "always" }));
    expect(host().className).toMatch(/aboveToolbar/);

    act(() => settingsActions.patch(store, { quickSymbolToolbar: "never" }));
    expect(host().className).not.toMatch(/aboveToolbar/);
  });
});

describe("notification action", () => {
  it("runs its command and dismisses the toast", async () => {
    const user = userEvent.setup();
    const { store, commands } = renderWithServices(<ToastHost />);
    const run = vi.fn();
    commands.register({ id: "test.fallback", title: "Fallback", category: "File", run });
    act(() => notificationActions.push(store, "warning", "Blocked.", { label: "Download it", commandId: "test.fallback" }));
    await user.click(screen.getByRole("button", { name: "Download it" }));
    expect(run).toHaveBeenCalled();
    expect(store.getState().notifications.items).toEqual([]);
  });
});
