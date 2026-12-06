import { uiActions, type AppStore } from "../../app/appStore";
import { VersionCheckService } from "./VersionCheckService";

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
  const service = new VersionCheckService({
    currentVersion,
    url: `${options.baseUrl ?? import.meta.env.BASE_URL}version.json`,
    fetchFn: options.fetchFn,
    onUpdate: (version) => uiActions.setUpdateAvailable(store, version),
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
