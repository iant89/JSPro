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
  /** Innermost frame last. */
  callStack: TraceStackFrame[];
  /** Locals captured in scope. Absent key = not captured, not "undefined". */
  locals: Record<string, SerializedValue>;
  /** Names that were in scope but could not be read (e.g. TDZ). */
  unavailableLocals: string[];
  /** Return value, for function-exit frames. */
  returnValue?: SerializedValue;
}

export type TraceEndReason = "completed" | "exception" | "step-limit" | "stopped";

export interface ExecutionTrace {
  runId: RunId;
  frames: TraceFrame[];
  endReason: TraceEndReason;
  stepLimit: number;
  error?: RuntimeError;
}
