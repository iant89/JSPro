import { startDebouncedSync, type DebouncedSyncHandle } from "../persistence/debouncedSync";
import type { PersistenceStore } from "../files/PersistenceStore";
import { DEFAULT_LAYOUT, type BottomDockTab, type LayoutState } from "../../types/settings";

/** Legacy localStorage key. Layout now lives in IndexedDB; this is only read once to migrate. */
export const LAYOUT_STORAGE_KEY = "jspro.layout.v1";
export const SAVE_DEBOUNCE_MS = 300;

const DOCK_TABS: readonly BottomDockTab[] = ["console", "problems", "statements", "debugger", "timeline"];

/** Size limits shared by the UI and validation. */
export const LAYOUT_LIMITS = {
  explorerWidth: { min: 180, max: 480 },
  previewWidth: { min: 240, max: 900 },
  dockHeight: { min: 120, max: 4000 },
} as const;

function pickBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Validates untrusted data; every invalid field falls back to its default. */
export function sanitizeLayout(raw: unknown): LayoutState {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ...DEFAULT_LAYOUT };
  const r = raw as Record<string, unknown>;
  const L = LAYOUT_LIMITS;
  return {
    explorerOpen: pickBool(r.explorerOpen, DEFAULT_LAYOUT.explorerOpen),
    explorerWidth: pickNumber(r.explorerWidth, DEFAULT_LAYOUT.explorerWidth, L.explorerWidth.min, L.explorerWidth.max),
    previewOpen: pickBool(r.previewOpen, DEFAULT_LAYOUT.previewOpen),
    previewWidth: pickNumber(r.previewWidth, DEFAULT_LAYOUT.previewWidth, L.previewWidth.min, L.previewWidth.max),
    dockOpen: pickBool(r.dockOpen, DEFAULT_LAYOUT.dockOpen),
    dockHeight: pickNumber(r.dockHeight, DEFAULT_LAYOUT.dockHeight, L.dockHeight.min, L.dockHeight.max),
    dockTab: DOCK_TABS.includes(r.dockTab as BottomDockTab) ? (r.dockTab as BottomDockTab) : DEFAULT_LAYOUT.dockTab,
  };
}

function getStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Reads the legacy localStorage layout (migration source). Never throws: unavailable storage or bad data yields defaults. */
export function loadLegacyLayout(storage: Storage | null = getStorage()): LayoutState {
  if (storage === null) return { ...DEFAULT_LAYOUT };
  try {
    const text = storage.getItem(LAYOUT_STORAGE_KEY);
    if (text === null) return { ...DEFAULT_LAYOUT };
    return sanitizeLayout(JSON.parse(text));
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

/** Writes the legacy localStorage layout. Kept for tests of the migration. */
export function saveLegacyLayout(layout: LayoutState, storage: Storage | null = getStorage()): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    return true;
  } catch {
    return false;
  }
}

export type LayoutPersistenceHandle = DebouncedSyncHandle;

/**
 * Loads the layout from the store. A first run after the IndexedDB move migrates the old
 * localStorage value: it is copied into the store, and removed only once that write succeeded.
 * Never throws: failures yield the legacy value or defaults.
 */
export async function loadLayout(
  db: Pick<PersistenceStore, "getAppLayout" | "putAppLayout">,
  legacy: Storage | null = getStorage(),
): Promise<LayoutState> {
  let stored: LayoutState | null = null;
  try {
    stored = await db.getAppLayout();
  } catch {
    return loadLegacyLayout(legacy);
  }
  if (stored !== null) return stored;
  if (legacy === null || legacyText(legacy) === null) return { ...DEFAULT_LAYOUT };
  const migrated = loadLegacyLayout(legacy);
  try {
    await db.putAppLayout(migrated);
    legacy.removeItem(LAYOUT_STORAGE_KEY);
  } catch {
    /* keep the legacy copy; the next start tries again */
  }
  return migrated;
}

function legacyText(storage: Storage): string | null {
  try {
    return storage.getItem(LAYOUT_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Subscribes to layout changes and saves them to the store, debounced; flushes when the page is hidden. */
export function startLayoutPersistence(
  source: { getLayout: () => LayoutState; subscribe: (listener: () => void) => () => void },
  db: Pick<PersistenceStore, "putAppLayout">,
  debounceMs: number = SAVE_DEBOUNCE_MS,
): LayoutPersistenceHandle {
  return startDebouncedSync({
    get: source.getLayout,
    subscribe: source.subscribe,
    write: (layout) => db.putAppLayout(layout),
    debounceMs,
  });
}
