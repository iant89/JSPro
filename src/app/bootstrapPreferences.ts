import type { PersistenceStore } from "../services/files/PersistenceStore";
import { loadLayout, loadLegacyLayout } from "../services/layout/LayoutPersistence";
import { loadLegacySettings, loadSettings } from "../services/settings/SettingsPersistence";
import type { LayoutState } from "../types/settings";
import type { AppStore } from "./appStore";

/** How long startup waits for IndexedDB before showing the app with fallback values. */
export const PREFERENCES_TIMEOUT_MS = 1000;

type PreferenceStore = Pick<PersistenceStore, "getAppSettings" | "putAppSettings" | "getAppLayout" | "putAppLayout">;

/**
 * Puts the saved settings and layout into the store. Waits at most `timeoutMs`: a blocked or
 * stuck IndexedDB open must not leave a blank page. On timeout the app starts with the legacy
 * localStorage values (or defaults); if the stored values arrive later, they replace those
 * unless the user has changed the setting or layout in the meantime.
 * Returns true when it timed out. Never rejects.
 */
export async function bootstrapPreferences(
  store: AppStore,
  db: PreferenceStore,
  options: {
    timeoutMs?: number;
    legacy?: Storage | null;
    /** Adjusts a layout before it is applied (e.g. closing drawers on a phone so they never flash open). */
    adjustLayout?: (layout: LayoutState) => LayoutState;
  } = {},
): Promise<boolean> {
  const adjust = options.adjustLayout ?? ((l: LayoutState) => l);
  const timeoutMs = options.timeoutMs ?? PREFERENCES_TIMEOUT_MS;
  const legacy = options.legacy === undefined ? safeLocalStorage() : options.legacy;
  // Read the fallbacks first: a successful load migrates (and removes) the legacy values.
  const fallbackSettings = loadLegacySettings(legacy);
  const fallbackLayout = adjust(loadLegacyLayout(legacy));
  const loading = Promise.all([loadSettings(db, legacy), loadLayout(db, legacy)]).catch(() => null);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  const result = await Promise.race([loading, timeout]);
  clearTimeout(timer);

  if (result !== "timeout") {
    if (result !== null) store.setState((s) => ({ ...s, settings: result[0], layout: adjust(result[1]) }));
    return false;
  }

  store.setState((s) => ({ ...s, settings: fallbackSettings, layout: fallbackLayout }));
  void loading.then((late) => {
    if (late === null) return;
    store.setState((s) => ({
      ...s,
      settings: s.settings === fallbackSettings ? late[0] : s.settings,
      layout: s.layout === fallbackLayout ? adjust(late[1]) : s.layout,
    }));
  });
  return true;
}

function safeLocalStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
