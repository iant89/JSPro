import { DEFAULT_SETTINGS, type AppSettings, type QuickSymbolVisibility, type ThemeId } from "../../types/settings";

export const SETTINGS_STORAGE_KEY = "jspro.settings.v1";
export const SETTINGS_SAVE_DEBOUNCE_MS = 300;

/** Numeric ranges shared by the UI and validation. */
export const SETTINGS_LIMITS = {
  editorFontSize: { min: 10, max: 32 },
  tabSize: { min: 1, max: 8 },
  autosaveDebounceMs: { min: 100, max: 10_000 },
  diagnosticsDebounceMs: { min: 100, max: 5_000 },
  debuggerStepLimit: { min: 100, max: 1_000_000 },
} as const;

const THEMES: readonly ThemeId[] = ["dark-graphite"];
const QUICK_SYMBOLS: readonly QuickSymbolVisibility[] = ["auto", "always", "never"];
const MAX_FONT_FAMILY_LENGTH = 300;

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function pickFontFamily(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.length > MAX_FONT_FAMILY_LENGTH ? fallback : trimmed;
}

/** Validates untrusted data; every invalid field falls back to its default. */
export function sanitizeSettings(raw: unknown): AppSettings {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ...DEFAULT_SETTINGS };
  const r = raw as Record<string, unknown>;
  const D = DEFAULT_SETTINGS;
  const L = SETTINGS_LIMITS;
  return {
    theme: pickEnum(r.theme, THEMES, D.theme),
    editorFontSize: pickInt(r.editorFontSize, D.editorFontSize, L.editorFontSize.min, L.editorFontSize.max),
    editorFontFamily: pickFontFamily(r.editorFontFamily, D.editorFontFamily),
    tabSize: pickInt(r.tabSize, D.tabSize, L.tabSize.min, L.tabSize.max),
    lineWrapping: pickBool(r.lineWrapping, D.lineWrapping),
    quickSymbolToolbar: pickEnum(r.quickSymbolToolbar, QUICK_SYMBOLS, D.quickSymbolToolbar),
    blockPinchZoom: pickBool(r.blockPinchZoom, D.blockPinchZoom),
    autosaveEnabled: pickBool(r.autosaveEnabled, D.autosaveEnabled),
    autosaveDebounceMs: pickInt(r.autosaveDebounceMs, D.autosaveDebounceMs, L.autosaveDebounceMs.min, L.autosaveDebounceMs.max),
    diagnosticsDebounceMs: pickInt(
      r.diagnosticsDebounceMs,
      D.diagnosticsDebounceMs,
      L.diagnosticsDebounceMs.min,
      L.diagnosticsDebounceMs.max,
    ),
    timelineAutoRecord: pickBool(r.timelineAutoRecord, D.timelineAutoRecord),
    previewAutoRefresh: pickBool(r.previewAutoRefresh, D.previewAutoRefresh),
    preserveConsoleBetweenRuns: pickBool(r.preserveConsoleBetweenRuns, D.preserveConsoleBetweenRuns),
    debuggerStepLimit: pickInt(r.debuggerStepLimit, D.debuggerStepLimit, L.debuggerStepLimit.min, L.debuggerStepLimit.max),
  };
}

function getStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Loads persisted settings. Never throws: unavailable storage or bad data yields defaults. */
export function loadSettings(storage: Storage | null = getStorage()): AppSettings {
  if (storage === null) return { ...DEFAULT_SETTINGS };
  try {
    const text = storage.getItem(SETTINGS_STORAGE_KEY);
    if (text === null) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(text));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Saves settings. Returns false (never throws) if storage is unavailable or full. */
export function saveSettings(settings: AppSettings, storage: Storage | null = getStorage()): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export interface SettingsPersistenceHandle {
  /** Writes any pending change immediately and stops listening. */
  dispose(): void;
}

/** Subscribes to settings changes and saves them debounced; flushes on pagehide. Pure service: no React. */
export function startSettingsPersistence(
  source: { getSettings: () => AppSettings; subscribe: (listener: () => void) => () => void },
  storage: Storage | null = getStorage(),
  debounceMs: number = SETTINGS_SAVE_DEBOUNCE_MS,
): SettingsPersistenceHandle {
  let last = source.getSettings();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;

  const flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    dirty = false;
    saveSettings(source.getSettings(), storage);
  };

  const unsubscribe = source.subscribe(() => {
    const next = source.getSettings();
    if (next === last) return;
    last = next;
    dirty = true;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  });

  const onHide = () => flush();
  globalThis.addEventListener?.("pagehide", onHide);

  return {
    dispose() {
      unsubscribe();
      globalThis.removeEventListener?.("pagehide", onHide);
      flush();
    },
  };
}
