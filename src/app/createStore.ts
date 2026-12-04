export type Listener = () => void;
export type Updater<T> = (state: T) => T;

export interface Store<T> {
  getState(): T;
  /** Replace state via an updater. Listeners run only if the reference changed. */
  setState(updater: Updater<T>): void;
  subscribe(listener: Listener): () => void;
}

/** Minimal external store for `useSyncExternalStore`. State must be treated as immutable. */
export function createStore<T>(initialState: T): Store<T> {
  let state = initialState;
  const listeners = new Set<Listener>();

  return {
    getState: () => state,
    setState(updater) {
      const next = updater(state);
      if (Object.is(next, state)) return;
      state = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
