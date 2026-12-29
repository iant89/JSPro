import { startDebouncedSync, type DebouncedSyncHandle } from "../persistence/debouncedSync";
import type { PersistenceStore } from "../files/PersistenceStore";
import { DEFAULT_SETTINGS, type AppSettings, type QuickSymbolVisibility, type QuickToolbarMode, type ThemePreference } from "../../types/settings";
import {
  VAULT_ATTEMPT_LIMIT_RANGE,
  VAULT_AUTO_LOCK_MINUTES_OPTIONS,
  type VaultAutoLockMinutes,
} from "../../types/vault";

/** Legacy localStorage key. Settings now live in IndexedDB; this is only read once to migrate. */
export const SETTINGS_STORAGE_KEY = "jspro.settings.v1";
export const SETTINGS_SAVE_DEBOUNCE_MS = 300;

/** Numeric ranges shared by the UI and validation. */
export const SETTINGS_LIMITS = {
  editorFontSize: { min: 10, max: 32 },
  tabSize: { min: 1, max: 8 },
  autosaveDebounceMs: { min: 100, max: 10_000 },
  diagnosticsDebounceMs: { min: 100, max: 5_000 },
  debuggerStepLimit: { min: 100, max: 1_000_000 },
  vaultAttemptLimit: VAULT_ATTEMPT_LIMIT_RANGE,
} as const;

const THEMES: readonly ThemePreference[] = ["dark-graphite", "light", "high-contrast", "system"];
const QUICK_SYMBOLS: readonly QuickSymbolVisibility[] = ["auto", "always", "never"];
const QUICK_MODES: readonly QuickToolbarMode[] = ["symbols", "navigation"];
const MAX_FONT_FAMILY_LENGTH = 300;
const MAX_ENTRY_FILE_LENGTH = 500;

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function pickAutoLock(value: unknown, fallback: VaultAutoLockMinutes): VaultAutoLockMinutes {
  return VAULT_AUTO_LOCK_MINUTES_OPTIONS.find((m) => m === value) ?? fallback;
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function pickFontFamily(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.length > MAX_FONT_FAMILY_LENGTH ? fallback : trimmed;
}

function pickEntryFile(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length > MAX_ENTRY_FILE_LENGTH ? fallback : trimmed;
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
    quickToolbarMode: pickEnum(r.quickToolbarMode, QUICK_MODES, D.quickToolbarMode),
    blockPinchZoom: pickBool(r.blockPinchZoom, D.blockPinchZoom),
    fullWidthLandscape: pickBool(r.fullWidthLandscape, D.fullWidthLandscape),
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
    entryFile: pickEntryFile(r.entryFile, D.entryFile),
    notifyOnUpdate: pickBool(r.notifyOnUpdate, D.notifyOnUpdate),
    vaultAttemptLimit: pickInt(r.vaultAttemptLimit, D.vaultAttemptLimit, L.vaultAttemptLimit.min, L.vaultAttemptLimit.max),
    vaultAutoLockMinutes: pickAutoLock(r.vaultAutoLockMinutes, D.vaultAutoLockMinutes),
  };
}

function getStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Reads the legacy localStorage settings (migration source). Never throws: unavailable storage or bad data yields defaults. */
export function loadLegacySettings(storage: Storage | null = getStorage()): AppSettings {
  if (storage === null) return { ...DEFAULT_SETTINGS };
  try {
    const text = storage.getItem(SETTINGS_STORAGE_KEY);
    if (text === null) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(text));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Writes the legacy localStorage settings. Kept for tests of the migration. */
export function saveLegacySettings(settings: AppSettings, storage: Storage | null = getStorage()): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export type SettingsPersistenceHandle = DebouncedSyncHandle;

/**
 * Loads settings from the store. A first run after the IndexedDB move migrates the old
 * localStorage value: it is copied into the store, and removed only once that write succeeded.
 * Never throws: failures yield the legacy value or defaults.
 */
export async function loadSettings(
  db: Pick<PersistenceStore, "getAppSettings" | "putAppSettings">,
  legacy: Storage | null = getStorage(),
): Promise<AppSettings> {
  let stored: AppSettings | null = null;
  try {
    stored = await db.getAppSettings();
  } catch {
    return loadLegacySettings(legacy);
  }
  if (stored !== null) return stored;
  if (legacy === null || legacyText(legacy) === null) return { ...DEFAULT_SETTINGS };
  const migrated = loadLegacySettings(legacy);
  try {
    await db.putAppSettings(migrated);
    legacy.removeItem(SETTINGS_STORAGE_KEY);
  } catch {
    /* keep the legacy copy; the next start tries again */
  }
  return migrated;
}

function legacyText(storage: Storage): string | null {
  try {
    return storage.getItem(SETTINGS_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Subscribes to settings changes and saves them to the store, debounced; flushes when the page is hidden. */
export function startSettingsPersistence(
  source: { getSettings: () => AppSettings; subscribe: (listener: () => void) => () => void },
  db: Pick<PersistenceStore, "putAppSettings">,
  debounceMs: number = SETTINGS_SAVE_DEBOUNCE_MS,
): SettingsPersistenceHandle {
  return startDebouncedSync({
    get: source.getSettings,
    subscribe: source.subscribe,
    write: (settings) => db.putAppSettings(settings),
    debounceMs,
  });
}
