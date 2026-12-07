import { uiActions, type AppStore } from "../../app/appStore";
import { VersionCheckService } from "./VersionCheckService";

const OFFERED_KEY = "jspro.update.offered";

function sessionStore(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Runs the update check while "notify on update" is on. Builds without an id ("dev") never check.
 * Returns a stop function.
 */
export function startVersionCheck(
  store: AppStore,
  options: { currentVersion?: string; baseUrl?: string; fetchFn?: typeof fetch } = {},
): () => void {
  const currentVersion = options.currentVersion ?? __BUILD_ID__;
  if (currentVersion === "dev") return () => {};
  // GitHub Pages can serve the old index.html for a few minutes after a deploy. Remember the build
  // already offered in this tab session so a refresh that still lands on it doesn't prompt again.
  const session = sessionStore();
  let alreadyOffered: string | null = null;
  try {
    alreadyOffered = session?.getItem(OFFERED_KEY) ?? null;
  } catch {
    /* storage blocked: fall back to prompting */
  }
  const service = new VersionCheckService({
    currentVersion,
    url: `${options.baseUrl ?? import.meta.env.BASE_URL}version.json`,
    fetchFn: options.fetchFn,
    alreadyOffered,
    onUpdate: (version) => {
      try {
        session?.setItem(OFFERED_KEY, version);
      } catch {
        /* ignore */
      }
      uiActions.setUpdateAvailable(store, version);
    },
  });
  let running = false;
  const sync = () => {
    const wanted = store.getState().settings.notifyOnUpdate;
    if (wanted && !running) service.start();
    if (!wanted && running) {
      service.stop();
      uiActions.setUpdateAvailable(store, null);
    }
    running = wanted;
  };
  sync();
  const unsubscribe = store.subscribe(sync);
  return () => {
    unsubscribe();
    service.stop();
  };
}
