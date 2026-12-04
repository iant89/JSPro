import { DEFAULT_LAYOUT, type BottomDockTab, type LayoutState } from "../../types/settings";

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

/** Loads the persisted layout. Never throws: unavailable storage or bad data yields defaults. */
export function loadLayout(storage: Storage | null = getStorage()): LayoutState {
  if (storage === null) return { ...DEFAULT_LAYOUT };
  try {
    const text = storage.getItem(LAYOUT_STORAGE_KEY);
    if (text === null) return { ...DEFAULT_LAYOUT };
    return sanitizeLayout(JSON.parse(text));
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

/** Saves the layout. Returns false (never throws) if storage is unavailable or full. */
export function saveLayout(layout: LayoutState, storage: Storage | null = getStorage()): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    return true;
  } catch {
    return false;
  }
}

export interface LayoutPersistenceHandle {
  /** Writes any pending change immediately and stops listening. */
  dispose(): void;
}

/**
 * Subscribes to layout changes via `select`/`subscribe` and saves them debounced.
 * Pure service: no React. `subscribe` is the store's subscribe.
 */
export function startLayoutPersistence(
  source: { getLayout: () => LayoutState; subscribe: (listener: () => void) => () => void },
  storage: Storage | null = getStorage(),
  debounceMs: number = SAVE_DEBOUNCE_MS,
): LayoutPersistenceHandle {
  let last = source.getLayout();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;

  const flush = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    dirty = false;
    saveLayout(source.getLayout(), storage);
  };

  const unsubscribe = source.subscribe(() => {
    const next = source.getLayout();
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
