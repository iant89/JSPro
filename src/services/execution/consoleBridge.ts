import { consoleActions, type AppStore } from "../../app/appStore";
import type { ConsoleEntry, RuntimeError } from "../../types/execution";
import type { ExecutionEvent } from "../../types/protocol";
import type { RunId } from "../../types/ids";
import type { ExecutionService } from "./ExecutionService";

/** How long appends are coalesced, so a chatty loop re-renders the Console a few dozen times a second at most. */
export const FLUSH_MS = 50;

export interface ConsoleBridge {
  /** Appends anything buffered now. */
  flush(): void;
  dispose(): void;
}

function errorEntry(runId: RunId, error: RuntimeError, seq: number, now: number): ConsoleEntry {
  const label = error.kind === "unhandled-rejection" ? "Uncaught (in promise)" : undefined;
  return {
    id: `${runId}:err${seq}`,
    runId,
    origin: "execution",
    level: "error",
    args: [
      {
        type: "error",
        name: error.name,
        message: error.message,
        ...(error.stack !== undefined ? { stack: error.stack } : {}),
      },
    ],
    ...(label !== undefined ? { label } : {}),
    depth: 0,
    timestamp: now,
    ...(error.location !== undefined ? { location: error.location } : {}),
  };
}

/**
 * Connects a run's events to the Console slice: console calls, runtime errors (thrown, rejected,
 * unresolved import, transpile) and Clear from user code. With "preserve between runs" off the
 * Console is emptied when a new run starts. Appends are coalesced by FLUSH_MS.
 */
export function startConsoleBridge(store: AppStore, execution: Pick<ExecutionService, "subscribe">): ConsoleBridge {
  let buffer: ConsoleEntry[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let errorSeq = 0;
  let lastError: { runId: RunId; key: string } | null = null;

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    consoleActions.append(store, batch);
  };
  const push = (entry: ConsoleEntry) => {
    buffer.push(entry);
    timer ??= setTimeout(flush, FLUSH_MS);
  };

  const onEvent = (event: ExecutionEvent, runId: RunId) => {
    if (event.type === "console") {
      if (event.entry.level === "clear") {
        buffer = [];
        consoleActions.clear(store);
        return;
      }
      push(event.entry);
    } else if (event.type === "runtimeError") {
      // Every runtime error is shown, including repeats (e.g. a setInterval that throws each tick).
      const e = event.error;
      lastError = { runId, key: `${e.kind}|${e.name}|${e.message}|${e.stack ?? ""}` };
      push(errorEntry(runId, e, errorSeq++, Date.now()));
    } else if (event.type === "runFinished" && event.result.error) {
      // The run result repeats the error that was just reported as a runtimeError: show it once.
      const e = event.result.error;
      const key = `${e.kind}|${e.name}|${e.message}|${e.stack ?? ""}`;
      if (lastError?.runId === runId && lastError.key === key) return;
      lastError = { runId, key };
      push(errorEntry(runId, e, errorSeq++, Date.now()));
    }
  };

  const unsubscribe = execution.subscribe(onEvent);
  let previous = store.getState().execution.status;
  const unwatch = store.subscribe(() => {
    const { status } = store.getState().execution;
    if (status === previous) return;
    previous = status;
    if (status === "Starting" && !store.getState().settings.preserveConsoleBetweenRuns) {
      buffer = [];
      consoleActions.clear(store);
    }
  });

  return {
    flush,
    dispose() {
      unsubscribe();
      unwatch();
      if (timer !== null) clearTimeout(timer);
      timer = null;
      buffer = [];
    },
  };
}
