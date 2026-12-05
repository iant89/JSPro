import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "../../src/app/createStore";
import {
  LAYOUT_STORAGE_KEY,
  loadLegacyLayout,
  loadLayout,
  sanitizeLayout,
  saveLegacyLayout,
  startLayoutPersistence,
} from "../../src/services/layout/LayoutPersistence";
import { DEFAULT_LAYOUT, type LayoutState } from "../../src/types/settings";

function memoryStorage(initial: Record<string, string> = {}): Storage {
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

function throwingStorage(): Storage {
  const fail = () => {
    throw new Error("storage unavailable");
  };
  return { length: 0, clear: fail, getItem: fail, key: fail, removeItem: fail, setItem: fail };
}

describe("LayoutPersistence", () => {
  it("round-trips a layout", () => {
    const storage = memoryStorage();
    const layout: LayoutState = {
      explorerOpen: true,
      explorerWidth: 300,
      previewOpen: true,
      previewWidth: 500,
      dockOpen: false,
      dockHeight: 260,
      dockTab: "timeline",
    };
    expect(saveLegacyLayout(layout, storage)).toBe(true);
    expect(loadLegacyLayout(storage)).toEqual(layout);
  });

  it("returns defaults when nothing is stored", () => {
    expect(loadLegacyLayout(memoryStorage())).toEqual(DEFAULT_LAYOUT);
  });

  it("falls back to defaults for corrupt JSON", () => {
    expect(loadLegacyLayout(memoryStorage({ [LAYOUT_STORAGE_KEY]: "{not json" }))).toEqual(DEFAULT_LAYOUT);
  });

  it("falls back per field for invalid values and clamps widths", () => {
    const result = sanitizeLayout({
      explorerOpen: "yes",
      explorerWidth: 9999,
      previewOpen: true,
      previewWidth: "wide",
      dockOpen: false,
      dockHeight: NaN,
      dockTab: "nope",
      extra: 1,
    });
    expect(result).toEqual({
      ...DEFAULT_LAYOUT,
      explorerWidth: 480,
      previewOpen: true,
      dockOpen: false,
    });
    expect(sanitizeLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(sanitizeLayout([1, 2])).toEqual(DEFAULT_LAYOUT);
  });

  it("never throws when storage throws or is missing", () => {
    expect(loadLegacyLayout(throwingStorage())).toEqual(DEFAULT_LAYOUT);
    expect(saveLegacyLayout(DEFAULT_LAYOUT, throwingStorage())).toBe(false);
    expect(loadLegacyLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(saveLegacyLayout(DEFAULT_LAYOUT, null)).toBe(false);
  });
});

function fakeDb(initial: LayoutState | null = null) {
  let value = initial;
  return {
    get value() {
      return value;
    },
    getAppLayout: async () => value,
    putAppLayout: async (v: LayoutState) => {
      value = v;
    },
  };
}

describe("loadLayout (IndexedDB with localStorage migration)", () => {
  it("migrates a legacy layout once, then removes it", async () => {
    const db = fakeDb();
    const legacy = memoryStorage({ [LAYOUT_STORAGE_KEY]: JSON.stringify({ dockHeight: 333 }) });
    const loaded = await loadLayout(db, legacy);
    expect(loaded.dockHeight).toBe(333);
    expect(db.value).toEqual(loaded);
    expect(legacy.getItem(LAYOUT_STORAGE_KEY)).toBeNull();
  });

  it("prefers the stored layout and defaults when nothing exists", async () => {
    const stored = { ...DEFAULT_LAYOUT, dockHeight: 250 };
    expect(await loadLayout(fakeDb(stored), memoryStorage({ [LAYOUT_STORAGE_KEY]: '{"dockHeight":333}' }))).toEqual(stored);
    expect(await loadLayout(fakeDb(), memoryStorage())).toEqual(DEFAULT_LAYOUT);
  });
});

describe("startLayoutPersistence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces saves and writes the latest layout", async () => {
    const db = fakeDb();
    const store = createStore<{ layout: LayoutState }>({ layout: DEFAULT_LAYOUT });
    const handle = startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe }, db, 300);
    store.setState((s) => ({ layout: { ...s.layout, dockHeight: 250 } }));
    store.setState((s) => ({ layout: { ...s.layout, dockHeight: 300 } }));
    await vi.advanceTimersByTimeAsync(299);
    expect(db.value).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(db.value?.dockHeight).toBe(300);
    handle.dispose();
  });

  it("flushes pending changes on dispose and stops listening", async () => {
    const db = fakeDb();
    const store = createStore<{ layout: LayoutState }>({ layout: DEFAULT_LAYOUT });
    const handle = startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe }, db);
    store.setState((s) => ({ layout: { ...s.layout, explorerOpen: true } }));
    handle.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(db.value?.explorerOpen).toBe(true);
    store.setState((s) => ({ layout: { ...s.layout, explorerOpen: false } }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(db.value?.explorerOpen).toBe(true);
  });

  it("does not save when layout is unchanged", async () => {
    const db = fakeDb();
    const store = createStore<{ layout: LayoutState; n: number }>({ layout: DEFAULT_LAYOUT, n: 0 });
    startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe }, db);
    store.setState((s) => ({ ...s, n: 1 }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(db.value).toBeNull();
  });
});
