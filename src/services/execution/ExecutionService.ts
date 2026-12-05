import { executionActions, notificationActions, type AppStore } from "../../app/appStore";
import { asRequestId, asRunId, type RunId } from "../../types/ids";
import type { RuntimeError } from "../../types/execution";
import type { ExecutionEvent, TranspileResult, VirtualFile } from "../../types/protocol";
import { startExecutionWorker, type ExecutionRunHandle, type ExecutionWorkerLike } from "./ExecutionWorkerClient";
import { resolveEntry, type EntryResolution } from "./entryFile";

/** The part of CompilerClient the service needs. */
export interface TranspileSource {
  transpile(files: VirtualFile[], entryPath: string): Promise<TranspileResult>;
}

export interface ExecutionServiceOptions {
  store: AppStore;
  compiler: TranspileSource;
  /** Current project files with their live (possibly unsaved) content. */
  getFiles: () => VirtualFile[];
  /** Path of the active editor tab, if any. */
  getActivePath: () => string | null;
  now?: () => number;
  /** Test seam; defaults to the real Execution worker. */
  workerFactory?: () => ExecutionWorkerLike;
}

export type ExecutionListener = (event: ExecutionEvent, runId: RunId) => void;

/**
 * Owns the run lifecycle: Idle → Starting → Running → Completed | Failed, and Stopping on Stop.
 *
 * Worker lifetime: one disposable Execution worker per run. It is NOT terminated when the entry
 * module finishes, because user timers and promises may still be pending. It is terminated by
 * Stop, by the next Run (which starts clean in a new worker), by a crash, or by dispose().
 * Terminating drops the worker's Blob URLs with it. The worker is not a security sandbox, and
 * an infinite loop can only be ended by Stop.
 */
export class ExecutionService {
  private readonly store: AppStore;
  private readonly now: () => number;
  private handle: ExecutionRunHandle | null = null;
  private currentRun: RunId | null = null;
  private startedAt = 0;
  private runCounter = 0;
  private readonly listeners = new Set<ExecutionListener>();

  constructor(private readonly options: ExecutionServiceOptions) {
    this.store = options.store;
    this.now = options.now ?? (() => Date.now());
  }

  /** Receives every Execution worker event of the current run (the console bridge, P4-05, attaches here). */
  subscribe(listener: ExecutionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The entry Run would use right now, or why there is none. */
  resolveEntry(): EntryResolution {
    const paths = this.options.getFiles().map((f) => f.path);
    return resolveEntry(paths, this.store.getState().settings.entryFile, this.options.getActivePath());
  }

  canRun(): boolean {
    const { status } = this.store.getState().execution;
    return status !== "Starting" && status !== "Running" && status !== "Stopping";
  }

  canStop(): boolean {
    const { status, workerActive } = this.store.getState().execution;
    return status === "Starting" || status === "Running" || workerActive;
  }

  async run(): Promise<void> {
    if (!this.canRun()) return;
    const resolved = this.resolveEntry();
    if (!resolved.ok) {
      // Never silent: e.g. the saved entry file belongs to another project.
      const error: RuntimeError = { kind: "exception", name: "EntryFileError", message: resolved.reason };
      this.terminateWorker();
      executionActions.begin(this.store, "");
      executionActions.setError(this.store, error);
      this.emitError(asRunId(`run${++this.runCounter}`), error);
      executionActions.finish(this.store, { status: "Failed", durationMs: 0, stopped: false });
      notificationActions.push(this.store, "error", resolved.reason);
      return;
    }
    const entryPath = resolved.path;
    const files = this.options.getFiles();

    // Clean re-run: the previous worker (possibly idle with pending timers) goes first.
    this.terminateWorker();
    const runId = asRunId(`run${++this.runCounter}`);
    this.currentRun = runId;
    this.startedAt = this.now();
    executionActions.begin(this.store, entryPath);

    let transpiled: TranspileResult;
    try {
      transpiled = await this.options.compiler.transpile(files, entryPath);
    } catch (err) {
      if (this.currentRun !== runId) return; // stopped meanwhile
      this.fail(runId, {
        kind: "transpile",
        name: "CompilerError",
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    if (this.currentRun !== runId) return; // Stop pressed while compiling

    const firstError = transpiled.diagnostics.find((d) => d.category === "error");
    if (firstError) {
      const count = transpiled.diagnostics.filter((d) => d.category === "error").length;
      this.fail(runId, {
        kind: "transpile",
        name: "SyntaxError",
        message: count > 1 ? `${firstError.message} (+${count - 1} more errors)` : firstError.message,
      });
      return;
    }

    try {
      this.handle = startExecutionWorker(
        { type: "run", id: asRequestId(`run-${runId}`), runId, modules: transpiled.modules, entryPath },
        (event) => this.onEvent(event, runId),
        (message) => this.onCrash(message, runId),
        this.options.workerFactory,
      );
    } catch (err) {
      this.fail(runId, { kind: "exception", name: "Error", message: err instanceof Error ? err.message : String(err) });
      return;
    }
    executionActions.setWorkerActive(this.store, true);
  }

  /** Ends the current run: terminates the worker immediately (the only way to end an infinite loop). */
  stop(): void {
    if (!this.canStop()) return;
    const { status } = this.store.getState().execution;
    const running = status === "Starting" || status === "Running";
    if (running) executionActions.setStatus(this.store, "Stopping");
    this.terminateWorker();
    if (running) {
      this.currentRun = null;
      executionActions.finish(this.store, {
        status: "Completed",
        durationMs: this.now() - this.startedAt,
        stopped: true,
      });
    }
  }

  dispose(): void {
    this.terminateWorker();
    this.currentRun = null;
    this.listeners.clear();
  }

  private terminateWorker(): void {
    this.handle?.terminate();
    this.handle = null;
    if (this.store.getState().execution.workerActive) executionActions.setWorkerActive(this.store, false);
  }

  private fail(runId: RunId, error: RuntimeError): void {
    if (this.currentRun !== runId) return;
    this.terminateWorker();
    executionActions.setError(this.store, error);
    this.emitError(runId, error);
    executionActions.finish(this.store, {
      status: "Failed",
      durationMs: this.now() - this.startedAt,
      stopped: false,
    });
  }

  /** Failures that never reach the worker (transpile, entry, crash) still reach listeners, as a runtimeError. */
  private emitError(runId: RunId, error: RuntimeError): void {
    const event: ExecutionEvent = { type: "runtimeError", id: asRequestId(`err-${runId}`), runId, error };
    for (const l of this.listeners) l(event, runId);
  }

  private onEvent(event: ExecutionEvent, runId: RunId): void {
    if (this.currentRun !== runId) return; // a stopped or replaced run
    for (const l of this.listeners) l(event, runId);
    switch (event.type) {
      case "ready":
        if (this.store.getState().execution.status === "Starting") executionActions.setStatus(this.store, "Running");
        break;
      case "runtimeError":
        executionActions.setError(this.store, event.error);
        break;
      case "runFinished": {
        const { result } = event;
        if (result.error) executionActions.setError(this.store, result.error);
        // The worker stays alive (timers may be pending); Stop or the next Run ends it.
        executionActions.finish(this.store, {
          status: result.status,
          durationMs: result.durationMs,
          stopped: false,
        });
        if (result.status === "Failed") this.terminateWorker();
        break;
      }
      default:
        break;
    }
  }

  private onCrash(message: string, runId: RunId): void {
    this.handle = null; // the client already terminated it
    executionActions.setWorkerActive(this.store, false);
    if (this.currentRun !== runId) return;
    const { status } = this.store.getState().execution;
    if (status === "Starting" || status === "Running") {
      this.fail(runId, { kind: "exception", name: "WorkerError", message });
    } else {
      const error: RuntimeError = { kind: "exception", name: "WorkerError", message };
      executionActions.setError(this.store, error);
      this.emitError(runId, error);
    }
  }
}
