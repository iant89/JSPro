import type { ExecutionStatus, RuntimeError } from "../../types/execution";
import type { Store } from "../createStore";

/** Run lifecycle state. Written only by ExecutionService (P4-04), through the actions below. */
export interface ExecutionSlice {
  status: ExecutionStatus;
  /** Duration of the last finished or stopped run; null before the first one. */
  lastDurationMs: number | null;
  /** Project path of the file the current or last run started from. */
  entryPath: string | null;
  /**
   * True while an Execution worker is alive. It stays alive after the entry module finishes,
   * because user timers and promises may still be pending, until Stop, the next Run or a crash.
   */
  workerActive: boolean;
  /** True when the last run ended because the user pressed Stop. */
  stopped: boolean;
  /** Most recent runtime error (thrown, rejected, unresolved import, transpile). Cleared by the next Run. */
  error: RuntimeError | null;
}

export function createExecutionSlice(): ExecutionSlice {
  return { status: "Idle", lastDurationMs: null, entryPath: null, workerActive: false, stopped: false, error: null };
}

type HasExecution = { execution: ExecutionSlice };

const patch = <S extends HasExecution>(store: Store<S>, change: Partial<ExecutionSlice>) =>
  store.setState((s) => ({ ...s, execution: { ...s.execution, ...change } }));

export const executionActions = {
  /** A new run begins: clears the previous result. */
  begin: <S extends HasExecution>(store: Store<S>, entryPath: string) =>
    patch(store, {
      status: "Starting",
      entryPath,
      lastDurationMs: null,
      workerActive: false,
      stopped: false,
      error: null,
    }),
  setStatus: <S extends HasExecution>(store: Store<S>, status: ExecutionStatus) => patch(store, { status }),
  setWorkerActive: <S extends HasExecution>(store: Store<S>, workerActive: boolean) => patch(store, { workerActive }),
  setError: <S extends HasExecution>(store: Store<S>, error: RuntimeError) => patch(store, { error }),
  finish: <S extends HasExecution>(
    store: Store<S>,
    result: { status: "Completed" | "Failed"; durationMs: number; stopped: boolean },
  ) => patch(store, { status: result.status, lastDurationMs: result.durationMs, stopped: result.stopped }),
} as const;
