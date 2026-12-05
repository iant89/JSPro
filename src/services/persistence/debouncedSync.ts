export interface DebouncedSyncOptions<T> {
  get: () => T;
  subscribe: (listener: () => void) => () => void;
  /** Persists the value. Failures are reported by the storage layer, so they are swallowed here. */
  write: (value: T) => Promise<void>;
  debounceMs: number;
  /** True when `next` should be written. Defaults to a reference comparison with the last seen value. */
  changed?: (next: T, last: T) => boolean;
}

export interface DebouncedSyncHandle {
  /** Writes any pending change now. */
  flush(): Promise<void>;
  /** Writes any pending change and stops listening. */
  dispose(): void;
}

/**
 * Writes `get()` to storage some time after it last changed, and immediately when the page is
 * hidden or closing. Used for settings, layout and the open-tabs session. No React.
 */
export function startDebouncedSync<T>(options: DebouncedSyncOptions<T>): DebouncedSyncHandle {
  const { get, write, debounceMs } = options;
  const changed = options.changed ?? ((a: T, b: T) => a !== b);
  let last = get();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;

  const flush = (): Promise<void> => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!dirty) return Promise.resolve();
    dirty = false;
    return write(get()).catch(() => undefined);
  };

  const unsubscribe = options.subscribe(() => {
    const next = get();
    if (!changed(next, last)) return;
    last = next;
    dirty = true;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => void flush(), debounceMs);
  });

  const onHide = () => void flush();
  const onVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") void flush();
  };
  globalThis.addEventListener?.("pagehide", onHide);
  globalThis.document?.addEventListener?.("visibilitychange", onVisibility);

  return {
    flush,
    dispose() {
      unsubscribe();
      globalThis.removeEventListener?.("pagehide", onHide);
      globalThis.document?.removeEventListener?.("visibilitychange", onVisibility);
      void flush();
    },
  };
}
