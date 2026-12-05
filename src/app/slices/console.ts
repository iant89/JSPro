import type { ConsoleEntry } from "../../types/execution";
import type { Store } from "../createStore";

/** Most entries the Console keeps; older ones are dropped and counted. */
export const CONSOLE_MAX_ENTRIES = 1_000;

/** Console output for the Console tab. Filled by the console bridge (services/execution/consoleBridge). */
export interface ConsoleSlice {
  entries: readonly ConsoleEntry[];
  /** Entries dropped from the front because of CONSOLE_MAX_ENTRIES since the last clear. */
  dropped: number;
  /** Entries with level "error" currently kept; drives the Console tab's error badge. */
  errorCount: number;
}

export function createConsoleSlice(): ConsoleSlice {
  return { entries: [], dropped: 0, errorCount: 0 };
}

type HasConsole = { console: ConsoleSlice };

const countErrors = (entries: readonly ConsoleEntry[]) => entries.filter((e) => e.level === "error").length;

export const consoleActions = {
  /** Appends entries in order, dropping the oldest past CONSOLE_MAX_ENTRIES. */
  append: <S extends HasConsole>(store: Store<S>, added: readonly ConsoleEntry[]) => {
    if (added.length === 0) return;
    store.setState((s) => {
      const all = [...s.console.entries, ...added];
      const over = Math.max(0, all.length - CONSOLE_MAX_ENTRIES);
      const entries = over > 0 ? all.slice(over) : all;
      return {
        ...s,
        console: { entries, dropped: s.console.dropped + over, errorCount: countErrors(entries) },
      };
    });
  },
  /** Removes the entries of one origin (a new preview render clears the preview's output but not the run's). */
  clearOrigin: <S extends HasConsole>(store: Store<S>, origin: ConsoleEntry["origin"]) =>
    store.setState((s) => {
      if (!s.console.entries.some((e) => e.origin === origin)) return s;
      const entries = s.console.entries.filter((e) => e.origin !== origin);
      return { ...s, console: { ...s.console, entries, errorCount: countErrors(entries) } };
    }),
  clear: <S extends HasConsole>(store: Store<S>) =>
    store.setState((s) =>
      s.console.entries.length === 0 && s.console.dropped === 0 ? s : { ...s, console: createConsoleSlice() },
    ),
} as const;
