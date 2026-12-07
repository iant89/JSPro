import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore, settingsActions, storageActions, uiActions, workspaceActions } from "../../src/app/appStore";
import { UpdateDialog } from "../../src/components/Dialogs/UpdateDialog";
import { VersionCheckService } from "../../src/services/version/VersionCheckService";
import { startVersionCheck } from "../../src/services/version/startVersionCheck";
import { renderWithServices } from "./testUtils";

const reply = (version: unknown, ok = true) => vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => ({ ok, json: async () => ({ version }) }) as Response);

describe("VersionCheckService", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports a different build once, polling every minute", async () => {
    const fetchFn = reply("b");
    const onUpdate = vi.fn();
    const svc = new VersionCheckService({ currentVersion: "a", url: "/v.json", onUpdate, fetchFn });
    svc.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(onUpdate).toHaveBeenCalledWith("b");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store" });
    svc.stop();
  });

  it("ignores the same build, failures, bad payloads and offline errors", async () => {
    const onUpdate = vi.fn();
    for (const fetchFn of [reply("a"), reply("b", false), reply(42), vi.fn(async (_url: RequestInfo | URL) => Promise.reject(new TypeError("offline")))]) {
      const svc = new VersionCheckService({ currentVersion: "a", url: "/v.json", onUpdate, fetchFn });
      await expect(svc.check()).resolves.toBeNull();
    }
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("does not fetch while the tab is hidden and checks when it becomes visible", async () => {
    const fetchFn = reply("b");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const svc = new VersionCheckService({ currentVersion: "a", url: "/v.json", onUpdate: () => {}, fetchFn });
    svc.start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchFn).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    svc.stop();
  });
});

describe("startVersionCheck", () => {
  it("does nothing for dev builds", () => {
    const fetchFn = reply("b");
    startVersionCheck(createAppStore(), { currentVersion: "dev", fetchFn })();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("sets updateAvailable, and stops when notifications are turned off", async () => {
    const store = createAppStore();
    const fetchFn = reply("b");
    const stop = startVersionCheck(store, { currentVersion: "a", baseUrl: "/JSPro/", fetchFn });
    await vi.waitFor(() => expect(store.getState().ui.updateAvailable).toBe("b"));
    expect(String(fetchFn.mock.calls[0]?.[0])).toMatch(/^\/JSPro\/version\.json\?t=\d+$/);
    settingsActions.patch(store, { notifyOnUpdate: false });
    expect(store.getState().ui.updateAvailable).toBeNull();
    stop();
  });
});

describe("startVersionCheck after a reload", () => {
  it("does not offer a build again that was already offered this session", async () => {
    sessionStorage.clear();
    const first = createAppStore();
    const stop1 = startVersionCheck(first, { currentVersion: "a", fetchFn: reply("b") });
    await vi.waitFor(() => expect(first.getState().ui.updateAvailable).toBe("b"));
    stop1();
    // Reload still serves the old HTML (current build "a"); the same "b" must stay quiet, a newer "c" must not.
    const second = createAppStore();
    const fetchFn = reply("b");
    const stop2 = startVersionCheck(second, { currentVersion: "a", fetchFn });
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalled());
    await Promise.resolve();
    expect(second.getState().ui.updateAvailable).toBeNull();
    stop2();
    const third = createAppStore();
    const stop3 = startVersionCheck(third, { currentVersion: "a", fetchFn: reply("c") });
    await vi.waitFor(() => expect(third.getState().ui.updateAvailable).toBe("c"));
    stop3();
    sessionStorage.clear();
  });
});

describe("UpdateDialog", () => {
  it("renders nothing without an update", () => {
    renderWithServices(<UpdateDialog />);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("says what a refresh keeps: saved files, unsaved changes, or nothing in memory mode", () => {
    const { store } = renderWithServices(<UpdateDialog />);
    act(() => uiActions.setUpdateAvailable(store, "b"));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Your files are saved in this browser.");
    act(() => workspaceActions.setDirty(store, ["f1" as never]));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("You have unsaved changes.");
    expect(screen.getByRole("alertdialog")).not.toHaveTextContent("Your files are saved");
    act(() => storageActions.setMode(store, "memory"));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("refreshing loses your work");
  });

  it("Later dismisses without changing the setting", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<UpdateDialog />);
    act(() => uiActions.setUpdateAvailable(store, "b"));
    expect(screen.getByRole("alertdialog", { name: "New version available" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Later" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(store.getState().settings.notifyOnUpdate).toBe(true);
  });

  it("persists Don't notify me again into settings", async () => {
    const user = userEvent.setup();
    const { store } = renderWithServices(<UpdateDialog />);
    act(() => uiActions.setUpdateAvailable(store, "b"));
    await user.click(screen.getByRole("checkbox", { name: "Don't notify me again" }));
    await user.click(screen.getByRole("button", { name: "Later" }));
    expect(store.getState().settings.notifyOnUpdate).toBe(false);
  });

  it("Refresh reloads the page", async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    const { store } = renderWithServices(<UpdateDialog />);
    act(() => uiActions.setUpdateAvailable(store, "b"));
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
