import { useSyncExternalStore } from "react";
import type { AppState } from "../app/appStore";
import { useAppServices } from "../app/StoreContext";

/** Subscribe to a slice of app state. Selectors must return stable references for unchanged data. */
export function useStoreSelector<T>(selector: (state: AppState) => T): T {
  const { store } = useAppServices();
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}
