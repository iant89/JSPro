import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStore } from "../../src/app/createStore";
import {
  LAYOUT_STORAGE_KEY,
  loadLayout,
  sanitizeLayout,
  saveLayout,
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
    expect(saveLayout(layout, storage)).toBe(true);
    expect(loadLayout(storage)).toEqual(layout);
  });

  it("returns defaults when nothing is stored", () => {
    expect(loadLayout(memoryStorage())).toEqual(DEFAULT_LAYOUT);
  });

  it("falls back to defaults for corrupt JSON", () => {
    expect(loadLayout(memoryStorage({ [LAYOUT_STORAGE_KEY]: "{not json" }))).toEqual(DEFAULT_LAYOUT);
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
    expect(loadLayout(throwingStorage())).toEqual(DEFAULT_LAYOUT);
    expect(saveLayout(DEFAULT_LAYOUT, throwingStorage())).toBe(false);
    expect(loadLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(saveLayout(DEFAULT_LAYOUT, null)).toBe(false);
  });
});

describe("startLayoutPersistence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces saves and writes the latest layout", () => {
    const storage = memoryStorage();
    const store = createStore<{ layout: LayoutState }>({ layout: DEFAULT_LAYOUT });
    const handle = startLayoutPersistence(
      { getLayout: () => store.getState().layout, subscribe: store.subscribe },
      storage,
      300,
    );
    store.setState((s) => ({ layout: { ...s.layout, dockHeight: 250 } }));
    store.setState((s) => ({ layout: { ...s.layout, dockHeight: 300 } }));
    expect(storage.getItem(LAYOUT_STORAGE_KEY)).toBeNull();
    vi.advanceTimersByTime(299);
    expect(storage.getItem(LAYOUT_STORAGE_KEY)).toBeNull();
    vi.advanceTimersByTime(1);
    expect(loadLayout(storage).dockHeight).toBe(300);
    handle.dispose();
  });

  it("flushes pending changes on dispose and stops listening", () => {
    const storage = memoryStorage();
    const store = createStore<{ layout: LayoutState }>({ layout: DEFAULT_LAYOUT });
    const handle = startLayoutPersistence(
      { getLayout: () => store.getState().layout, subscribe: store.subscribe },
      storage,
    );
    store.setState((s) => ({ layout: { ...s.layout, explorerOpen: true } }));
    handle.dispose();
    expect(loadLayout(storage).explorerOpen).toBe(true);
    store.setState((s) => ({ layout: { ...s.layout, explorerOpen: false } }));
    vi.advanceTimersByTime(1000);
    expect(loadLayout(storage).explorerOpen).toBe(true);
  });

  it("does not save when layout is unchanged", () => {
    const storage = memoryStorage();
    const store = createStore<{ layout: LayoutState; n: number }>({ layout: DEFAULT_LAYOUT, n: 0 });
    startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe }, storage);
    store.setState((s) => ({ ...s, n: 1 }));
    vi.advanceTimersByTime(1000);
    expect(storage.getItem(LAYOUT_STORAGE_KEY)).toBeNull();
  });
});
