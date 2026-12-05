import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore } from "../../src/app/appStore";
import { bootstrapPreferences } from "../../src/app/bootstrapPreferences";
import { SETTINGS_STORAGE_KEY } from "../../src/services/settings/SettingsPersistence";
import { DEFAULT_LAYOUT, DEFAULT_SETTINGS } from "../../src/types/settings";

function legacyStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

const never = () => new Promise<never>(() => undefined);

describe("bootstrapPreferences", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("still renders when the layout never loads, using legacy values", async () => {
    const store = createAppStore();
    const db = {
      getAppSettings: async () => null,
      putAppSettings: async () => undefined,
      getAppLayout: never,
      putAppLayout: async () => undefined,
    };
    const legacy = legacyStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ tabSize: 7 }) });
    const done = bootstrapPreferences(store, db, { timeoutMs: 1000, legacy });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await done).toBe(true);

    render(<p>app rendered with tab size {store.getState().settings.tabSize}</p>);
    expect(screen.getByText(/app rendered with tab size 7/)).toBeInTheDocument();
    expect(store.getState().layout).toEqual(DEFAULT_LAYOUT);
  });

  it("applies stored values that arrive late, unless the user already changed them", async () => {
    const store = createAppStore();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const db = {
      getAppSettings: async () => {
        await gate;
        return { ...DEFAULT_SETTINGS, tabSize: 5 };
      },
      putAppSettings: async () => undefined,
      getAppLayout: async () => null,
      putAppLayout: async () => undefined,
    };
    const done = bootstrapPreferences(store, db, { timeoutMs: 50, legacy: legacyStorage() });
    await vi.advanceTimersByTimeAsync(50);
    expect(await done).toBe(true);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().settings.tabSize).toBe(5);
  });

  it("does not overwrite a setting changed while the load was pending", async () => {
    const store = createAppStore();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const db = {
      getAppSettings: async () => {
        await gate;
        return { ...DEFAULT_SETTINGS, tabSize: 5 };
      },
      putAppSettings: async () => undefined,
      getAppLayout: async () => null,
      putAppLayout: async () => undefined,
    };
    const done = bootstrapPreferences(store, db, { timeoutMs: 50, legacy: legacyStorage() });
    await vi.advanceTimersByTimeAsync(50);
    await done;
    store.setState((s) => ({ ...s, settings: { ...s.settings, tabSize: 3 } }));
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().settings.tabSize).toBe(3);
  });

  it("applies the loaded values at once when storage answers in time", async () => {
    const store = createAppStore();
    const db = {
      getAppSettings: async () => ({ ...DEFAULT_SETTINGS, tabSize: 4 }),
      putAppSettings: async () => undefined,
      getAppLayout: async () => ({ ...DEFAULT_LAYOUT, dockHeight: 300 }),
      putAppLayout: async () => undefined,
    };
    const done = bootstrapPreferences(store, db, { legacy: legacyStorage() });
    await vi.advanceTimersByTimeAsync(0);
    expect(await done).toBe(false);
    expect(store.getState().settings.tabSize).toBe(4);
    expect(store.getState().layout.dockHeight).toBe(300);
  });
});

describe("bootstrapPreferences adjustLayout", () => {
  it("applies the adjustment to loaded and late layouts", async () => {
    vi.useFakeTimers();
    const store = createAppStore();
    const db = {
      getAppSettings: async () => null,
      putAppSettings: async () => undefined,
      getAppLayout: async () => ({ ...DEFAULT_LAYOUT, explorerOpen: true }),
      putAppLayout: async () => undefined,
    };
    const done = bootstrapPreferences(store, db, {
      legacy: legacyStorage(),
      adjustLayout: (l) => ({ ...l, explorerOpen: false }),
    });
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(store.getState().layout.explorerOpen).toBe(false);
    vi.useRealTimers();
  });
});
