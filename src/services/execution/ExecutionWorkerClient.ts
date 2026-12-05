import type { ExecutionEvent, RunRequest } from "../../types/protocol";

/** Minimal worker surface so tests can inject a fake. */
export interface ExecutionWorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<ExecutionEvent>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

const defaultFactory = (): ExecutionWorkerLike =>
  new Worker(new URL("./execution.worker.ts", import.meta.url), { type: "module" });

export interface ExecutionRunHandle {
  /** Terminates the worker immediately. Idempotent. The browser drops its Blob URLs with it. */
  terminate(): void;
}

/**
 * Starts one disposable Execution worker for one run. A crash terminates it.
 * `runFinished` does not: user code may still have timers or promises pending,
 * so ExecutionService (P4-04) decides when to terminate and owns lifecycle state.
 */
export function startExecutionWorker(
  request: RunRequest,
  onEvent: (event: ExecutionEvent) => void,
  onCrash: (message: string) => void,
  factory: () => ExecutionWorkerLike = defaultFactory,
): ExecutionRunHandle {
  const worker = factory();
  let terminated = false;
  const terminate = () => {
    if (terminated) return;
    terminated = true;
    worker.terminate();
  };
  worker.onmessage = (e) => {
    if (terminated) return;
    onEvent(e.data);
  };
  worker.onerror = (e) => {
    if (terminated) return;
    terminate();
    onCrash(e.message || "Execution worker crashed");
  };
  worker.postMessage(request);
  return { terminate };
}
