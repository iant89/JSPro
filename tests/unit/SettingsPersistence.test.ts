import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore, settingsActions } from "../../src/app/appStore";
import {
  SETTINGS_SAVE_DEBOUNCE_MS,
  SETTINGS_STORAGE_KEY,
  loadLegacySettings,
  loadSettings,
  sanitizeSettings,
  saveLegacySettings,
  startSettingsPersistence,
} from "../../src/services/settings/SettingsPersistence";
import { DEFAULT_SETTINGS, type AppSettings } from "../../src/types/settings";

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

  it("keeps every shipped theme preference, including system", () => {
    for (const theme of ["dark-graphite", "light", "high-contrast", "system"]) expect(sanitizeSettings({ theme }).theme).toBe(theme);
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
    expect(sanitizeSettings({ fullWidthLandscape: "yes" }).fullWidthLandscape).toBe(false);
    expect(sanitizeSettings({ fullWidthLandscape: true }).fullWidthLandscape).toBe(true);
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

describe("legacy localStorage read/write", () => {
  it("round-trips", () => {
    const storage = memoryStorage();
    const settings = { ...DEFAULT_SETTINGS, blockPinchZoom: false, editorFontSize: 20 };
    expect(saveLegacySettings(settings, storage)).toBe(true);
    expect(loadLegacySettings(storage)).toEqual(settings);
  });

  it("returns defaults for corrupt JSON, missing key or null storage", () => {
    expect(loadLegacySettings(memoryStorage({ [SETTINGS_STORAGE_KEY]: "{oops" }))).toEqual(DEFAULT_SETTINGS);
    expect(loadLegacySettings(memoryStorage())).toEqual(DEFAULT_SETTINGS);
    expect(loadLegacySettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(saveLegacySettings(DEFAULT_SETTINGS, null)).toBe(false);
  });

  it("never throws when storage throws", () => {
    expect(loadLegacySettings(throwingStorage())).toEqual(DEFAULT_SETTINGS);
    expect(saveLegacySettings(DEFAULT_SETTINGS, throwingStorage())).toBe(false);
  });
});

function fakeDb(initial: AppSettings | null = null, failWrites = false) {
  let value = initial;
  const puts: AppSettings[] = [];
  return {
    puts,
    get value() {
      return value;
    },
    getAppSettings: async () => value,
    putAppSettings: async (v: AppSettings) => {
      if (failWrites) throw new Error("nope");
      puts.push(v);
      value = v;
    },
  };
}

describe("loadSettings (IndexedDB with localStorage migration)", () => {
  it("prefers the stored value and leaves localStorage alone", async () => {
    const db = fakeDb({ ...DEFAULT_SETTINGS, tabSize: 4 });
    const legacy = memoryStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ tabSize: 8 }) });
    expect((await loadSettings(db, legacy)).tabSize).toBe(4);
    expect(legacy.getItem(SETTINGS_STORAGE_KEY)).not.toBeNull();
  });

  it("migrates the legacy value into the store, then removes it", async () => {
    const db = fakeDb();
    const legacy = memoryStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ tabSize: 8, autosaveEnabled: false }) });
    const loaded = await loadSettings(db, legacy);
    expect(loaded.tabSize).toBe(8);
    expect(loaded.autosaveEnabled).toBe(false);
    expect(db.value).toEqual(loaded);
    expect(legacy.getItem(SETTINGS_STORAGE_KEY)).toBeNull();
  });

  it("keeps the legacy value when the store write fails", async () => {
    const db = fakeDb(null, true);
    const legacy = memoryStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ tabSize: 8 }) });
    expect((await loadSettings(db, legacy)).tabSize).toBe(8);
    expect(legacy.getItem(SETTINGS_STORAGE_KEY)).not.toBeNull();
  });

  it("returns defaults with nothing stored anywhere, and falls back to legacy if the store throws", async () => {
    expect(await loadSettings(fakeDb(), memoryStorage())).toEqual(DEFAULT_SETTINGS);
    const broken = {
      getAppSettings: async () => {
        throw new Error("down");
      },
      putAppSettings: async () => undefined,
    };
    const legacy = memoryStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ tabSize: 6 }) });
    expect((await loadSettings(broken, legacy)).tabSize).toBe(6);
  });
});

describe("startSettingsPersistence", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("debounces saves and flushes on pagehide and dispose", async () => {
    const db = fakeDb();
    const store = createAppStore();
    const handle = startSettingsPersistence({ getSettings: () => store.getState().settings, subscribe: store.subscribe }, db);
    settingsActions.patch(store, { blockPinchZoom: false });
    settingsActions.patch(store, { editorFontSize: 21 });
    expect(db.puts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(SETTINGS_SAVE_DEBOUNCE_MS + 1);
    expect(db.puts).toHaveLength(1);
    expect(db.value?.blockPinchZoom).toBe(false);
    expect(db.value?.editorFontSize).toBe(21);

    settingsActions.patch(store, { editorFontSize: 22 });
    window.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(0);
    expect(db.value?.editorFontSize).toBe(22);

    settingsActions.patch(store, { editorFontSize: 24 });
    handle.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(db.value?.editorFontSize).toBe(24);
    settingsActions.patch(store, { editorFontSize: 12 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(db.value?.editorFontSize).toBe(24);
  });

  it("does not throw when the store rejects writes", async () => {
    const store = createAppStore();
    const handle = startSettingsPersistence(
      { getSettings: () => store.getState().settings, subscribe: store.subscribe },
      fakeDb(null, true),
    );
    settingsActions.patch(store, { tabSize: 4 });
    await vi.advanceTimersByTimeAsync(1000);
    handle.dispose();
  });
});

describe("entryFile setting", () => {
  it("defaults to automatic, keeps a trimmed string and rejects other types", async () => {
    const { sanitizeSettings } = await import("../../src/services/settings/SettingsPersistence");
    expect(sanitizeSettings({}).entryFile).toBe("");
    expect(sanitizeSettings({ entryFile: "  src/main.ts " }).entryFile).toBe("src/main.ts");
    expect(sanitizeSettings({ entryFile: 5 }).entryFile).toBe("");
  });
});
