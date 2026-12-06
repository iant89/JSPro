import type { ExecutionTrace, TraceCaptureNotes, TraceEndReason, TraceFrame } from "../debugger";
import type { ConsoleEntry, RunResult, RuntimeError } from "../execution";
import type { RunId } from "../ids";
import type { ProtocolMessage } from "./common";
import type { InstrumentSite, TranspiledModule } from "./compiler";

/**
 * Main thread <-> Execution worker. A fresh worker is created per run and
 * terminated on Stop or completion. It never loads `typescript`.
 */

export interface RunRequest extends ProtocolMessage<"run"> {
  runId: RunId;
  modules: TranspiledModule[];
  entryPath: string;
  /** Present only for record-and-replay runs; the modules must come from an instrumented transpile. */
  trace?: { stepLimit: number; sites: InstrumentSite[] };
}

export type ExecutionRequest = RunRequest;

export interface ReadyEvent extends ProtocolMessage<"ready"> {
  runId: RunId;
}

export interface ConsoleEvent extends ProtocolMessage<"console"> {
  entry: ConsoleEntry;
}

export interface RuntimeErrorEvent extends ProtocolMessage<"runtimeError"> {
  runId: RunId;
  error: RuntimeError;
}

export interface RunFinishedEvent extends ProtocolMessage<"runFinished"> {
  result: RunResult;
  trace?: ExecutionTrace;
}

/** A batch of recorded frames. Frames are never sent one by one. Locations carry `fileId: null`; the main thread resolves paths. */
export interface TraceBatchEvent extends ProtocolMessage<"traceBatch"> {
  runId: RunId;
  frames: TraceFrame[];
}

/** The trace has ended inside the worker (step cap, size budget, or the entry settled and the worker went quiet). */
export interface TraceFinishedEvent extends ProtocolMessage<"traceFinished"> {
  runId: RunId;
  endReason: Extract<TraceEndReason, "completed" | "exception" | "step-limit" | "size-limit" | "idle">;
  stepLimit: number;
  frameCount: number;
  error?: RuntimeError;
  capture: TraceCaptureNotes;
}

export type ExecutionEvent =
  | ReadyEvent
  | ConsoleEvent
  | RuntimeErrorEvent
  | RunFinishedEvent
  | TraceBatchEvent
  | TraceFinishedEvent;
