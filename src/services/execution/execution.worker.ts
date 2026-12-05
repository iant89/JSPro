import { asRequestId } from "../../types/ids";
import type { ExecutionEvent, ExecutionRequest } from "../../types/protocol";
import type { RuntimeError } from "../../types/execution";
import { installConsole, type ConsoleLike } from "../console/consoleHook";
import { runModules } from "./runModules";

/**
 * Execution worker: disposable, one per run, terminated by the main thread on
 * Stop. It never loads `typescript`; it receives already-transpiled modules.
 * Not a security sandbox: it can use the network and any worker-global API.
 */

interface WorkerScope {
  onmessage: ((e: MessageEvent<ExecutionRequest>) => void) | null;
  postMessage(message: ExecutionEvent): void;
  addEventListener(type: "error", l: (e: ErrorEvent) => void): void;
  addEventListener(type: "unhandledrejection", l: (e: PromiseRejectionEvent) => void): void;
}
const scope = self as unknown as WorkerScope;

let activeRun: ExecutionRequest | null = null;
let seq = 0;
const evId = () => asRequestId(`x${seq++}`);

function postError(runId: ExecutionRequest["runId"], error: RuntimeError): void {
  scope.postMessage({ type: "runtimeError", id: evId(), runId, error });
}

scope.addEventListener("error", (e) => {
  if (!activeRun) return;
  e.preventDefault();
  postError(activeRun.runId, {
    kind: "exception",
    name: e.error instanceof Error ? e.error.name : "Error",
    message: e.message,
    ...(e.error instanceof Error && e.error.stack ? { stack: e.error.stack } : {}),
  });
});

scope.addEventListener("unhandledrejection", (e) => {
  if (!activeRun) return;
  e.preventDefault();
  const reason: unknown = e.reason;
  postError(activeRun.runId, {
    kind: "unhandled-rejection",
    name: reason instanceof Error ? reason.name : "UnhandledRejection",
    message: reason instanceof Error ? reason.message : String(reason),
    ...(reason instanceof Error && reason.stack ? { stack: reason.stack } : {}),
  });
});

scope.onmessage = (e) => {
  const req = e.data;
  if (req.type !== "run" || activeRun) return; // one run per worker
  activeRun = req;
  // Forward console calls (serialized, bounded) to the Console tab. One worker serves one run, so this is never undone.
  installConsole(console as unknown as ConsoleLike, {
    idPrefix: req.runId,
    emit: (entry) =>
      scope.postMessage({ type: "console", id: evId(), entry: { ...entry, runId: req.runId, origin: "execution" } }),
  });
  void runModules(req, {
    createBlobUrl: (code) => URL.createObjectURL(new Blob([code], { type: "text/javascript" })),
    revokeBlobUrl: (url) => URL.revokeObjectURL(url),
    // The specifier is a runtime blob: URL, so the bundler must not try to resolve it.
    importModule: (url) => import(/* @vite-ignore */ url),
    now: () => Date.now(),
    onReady: () => scope.postMessage({ type: "ready", id: req.id, runId: req.runId }),
    onError: (error) => postError(req.runId, error),
  }).then((result) => {
    scope.postMessage({ type: "runFinished", id: req.id, result });
  });
};
