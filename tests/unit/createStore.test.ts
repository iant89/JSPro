import { describe, expect, it, vi } from "vitest";
import { createStore } from "../../src/app/createStore";

describe("createStore", () => {
  it("notifies subscribers when state changes", () => {
    const store = createStore({ count: 0 });
    const listener = vi.fn();
    store.subscribe(listener);
    store.setState((s) => ({ count: s.count + 1 }));
    expect(store.getState().count).toBe(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("does not notify when the updater returns the same reference", () => {
    const store = createStore({ count: 0 });
    const listener = vi.fn();
    store.subscribe(listener);
    store.setState((s) => s);
    expect(listener).not.toHaveBeenCalled();
  });

  it("stops notifying after unsubscribe", () => {
    const store = createStore({ count: 0 });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    store.setState(() => ({ count: 5 }));
    expect(listener).not.toHaveBeenCalled();
  });
});
