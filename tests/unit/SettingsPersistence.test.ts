import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore, settingsActions } from "../../src/app/appStore";
import {
  SETTINGS_SAVE_DEBOUNCE_MS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  sanitizeSettings,
  saveSettings,
  startSettingsPersistence,
} from "../../src/services/settings/SettingsPersistence";
import { DEFAULT_SETTINGS } from "../../src/types/settings";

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

const throwingStorage = (): Storage =>
  ({
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("full");
    },
  }) as unknown as Storage;

describe("settings validation", () => {
  it("returns defaults for non-objects", () => {
    for (const bad of [null, 5, "x", [], undefined]) expect(sanitizeSettings(bad)).toEqual(DEFAULT_SETTINGS);
  });

  it("falls back per field and clamps ranges", () => {
    const result = sanitizeSettings({
      blockPinchZoom: "yes",
      editorFontSize: 999,
      tabSize: "4",
      quickSymbolToolbar: "sometimes",
      theme: "neon",
      editorFontFamily: "   ",
      autosaveEnabled: false,
      diagnosticsDebounceMs: 1,
      debuggerStepLimit: Number.NaN,
    });
    expect(result.blockPinchZoom).toBe(true);
    expect(result.editorFontSize).toBe(32);
    expect(result.tabSize).toBe(DEFAULT_SETTINGS.tabSize);
    expect(result.quickSymbolToolbar).toBe("auto");
    expect(result.theme).toBe("dark-graphite");
    expect(result.editorFontFamily).toBe(DEFAULT_SETTINGS.editorFontFamily);
    expect(result.autosaveEnabled).toBe(false);
    expect(result.diagnosticsDebounceMs).toBe(100);
    expect(result.debuggerStepLimit).toBe(DEFAULT_SETTINGS.debuggerStepLimit);
  });
});

describe("load/save", () => {
  it("round-trips", () => {
    const storage = memoryStorage();
    const settings = { ...DEFAULT_SETTINGS, blockPinchZoom: false, editorFontSize: 20 };
    expect(saveSettings(settings, storage)).toBe(true);
    expect(loadSettings(storage)).toEqual(settings);
  });

  it("returns defaults for corrupt JSON, missing key or null storage", () => {
    expect(loadSettings(memoryStorage({ [SETTINGS_STORAGE_KEY]: "{oops" }))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memoryStorage())).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(DEFAULT_SETTINGS, null)).toBe(false);
  });

  it("never throws when storage throws", () => {
    expect(loadSettings(throwingStorage())).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(DEFAULT_SETTINGS, throwingStorage())).toBe(false);
  });
});

describe("startSettingsPersistence", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("debounces saves and flushes on pagehide and dispose", () => {
    const storage = memoryStorage();
    const store = createAppStore();
    const handle = startSettingsPersistence(
      { getSettings: () => store.getState().settings, subscribe: store.subscribe },
      storage,
    );
    settingsActions.patch(store, { blockPinchZoom: false });
    expect(storage.getItem(SETTINGS_STORAGE_KEY)).toBeNull();
    vi.advanceTimersByTime(SETTINGS_SAVE_DEBOUNCE_MS + 1);
    expect(loadSettings(storage).blockPinchZoom).toBe(false);

    settingsActions.patch(store, { editorFontSize: 22 });
    window.dispatchEvent(new Event("pagehide"));
    expect(loadSettings(storage).editorFontSize).toBe(22);

    settingsActions.patch(store, { editorFontSize: 24 });
    handle.dispose();
    expect(loadSettings(storage).editorFontSize).toBe(24);
    settingsActions.patch(store, { editorFontSize: 12 });
    vi.advanceTimersByTime(1000);
    expect(loadSettings(storage).editorFontSize).toBe(24);
  });

  it("does not throw when the storage rejects writes", () => {
    const store = createAppStore();
    const handle = startSettingsPersistence(
      { getSettings: () => store.getState().settings, subscribe: store.subscribe },
      throwingStorage(),
    );
    settingsActions.patch(store, { tabSize: 4 });
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
    handle.dispose();
  });
});
