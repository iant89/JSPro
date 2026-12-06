import type { RuntimeError, SerializedValue, SourceLocation } from "./execution";
import type { FileId, RunId } from "./ids";

export interface Breakpoint {
  fileId: FileId;
  /** 1-based line. */
  line: number;
  enabled: boolean;
}

export interface TraceStackFrame {
  functionName: string;
  location: SourceLocation;
}

export type TraceFrameKind = "statement" | "function-enter" | "function-exit";

/** One recorded step. Only data captured at runtime; never inferred. */
export interface TraceFrame {
  index: number;
  kind: TraceFrameKind;
  location: SourceLocation;
  endLocation: SourceLocation;
  /** Call depth at this step (0 = module top level). */
  depth: number;
  /** Innermost frame last. Holds at most the innermost 100 calls; `depth` is always the true depth. */
  callStack: TraceStackFrame[];
  /** Locals captured in scope. Absent key = not captured, not "undefined". */
  locals: Record<string, SerializedValue>;
  /** Names that were in scope but could not be read (e.g. TDZ). */
  unavailableLocals: string[];
  /**
   * How many in-scope names were left out of `locals` at this step (not captured, as opposed to
   * `unavailableLocals`): the per-site local cap, the per-step size limit or the trace size budget.
   * Absent when every in-scope name was captured.
   */
  localsOmitted?: number;
  /** Return value, for function-exit frames. */
  returnValue?: SerializedValue;
}

/**
 * Why the trace ended. "completed": the entry settled and nothing ran for the quiet window.
 * "exception": same, but an uncaught error was recorded. "step-limit": the step cap halted the run.
 * "stopped": the user pressed Stop. "time-limit": the wall-clock cap ended it.
 * "size-limit": the total trace size budget ended it.
 * "idle": the entry settled and nothing ran for the quiet window, but a setInterval was still live
 * (it never settles), so the program may not be finished. Word it as "ended after inactivity", not "completed".
 */
export type TraceEndReason = "completed" | "exception" | "step-limit" | "stopped" | "time-limit" | "size-limit" | "idle";

/** What the recorder left out, so the Debugger tab can say so instead of implying a full capture. */
export interface TraceCaptureNotes {
  /** Frames with `localsOmitted > 0`. */
  stepsWithOmittedLocals: number;
  /** Frame index from which locals were no longer captured (size budget), or null if never. */
  localsStoppedAtStep: number | null;
}

export interface ExecutionTrace {
  runId: RunId;
  frames: TraceFrame[];
  endReason: TraceEndReason;
  stepLimit: number;
  error?: RuntimeError;
  capture?: TraceCaptureNotes;
}
