import type { ConsoleEntry } from "../../types/execution";

/** Console output for the Console tab. Populated by the console bridge (P4-05). */
export interface ConsoleSlice {
  entries: readonly ConsoleEntry[];
}

export function createConsoleSlice(): ConsoleSlice {
  return { entries: [] };
}

/** Slice actions. Empty until P4-05 adds append and clear. */
export const consoleActions = {} as const;
