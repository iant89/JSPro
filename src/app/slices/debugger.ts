import type { Breakpoint, ExecutionTrace } from "../../types/debugger";
import type { FileId } from "../../types/ids";
import type { Store } from "../createStore";

/**
 * Debugger state for the Debugger tab and the editor gutter.
 * Filled by BreakpointManager (P5-03), DebuggerService (P5-02) and TracePlayer (P5-04).
 * Scaffold only (P5-07): no behavior yet.
 */
export interface DebuggerSlice {
  /** Breakpoints per file, by original-source 1-based line. */
  breakpointsByFile: Record<string, readonly Breakpoint[]>;
  /** The last recorded trace, or null. Never fabricated: only what the runtime captured. */
  trace: ExecutionTrace | null;
  /** Index into `trace.frames` of the step being shown, or null when no step is selected. */
  currentStepIndex: number | null;
  /** True while a trace run is recording. */
  recording: boolean;
  /** When `trace` was stored (ms since epoch), for the stale-trace note. Null with no trace. */
  traceRecordedAt: number | null;
}

export function createDebuggerSlice(): DebuggerSlice {
  return { breakpointsByFile: {}, trace: null, currentStepIndex: null, recording: false, traceRecordedAt: null };
}

type HasDebugger = { debugger: DebuggerSlice };

/** Breakpoints of one file, in line order. Empty when none are set. */
export function breakpointsOfFile(slice: DebuggerSlice, fileId: FileId | null): readonly Breakpoint[] {
  return fileId === null ? [] : (slice.breakpointsByFile[fileId] ?? []);
}

export const debuggerActions = {
  /** Replaces the breakpoints of one file. An empty list removes the file's entry. */
  setBreakpoints: <S extends HasDebugger>(store: Store<S>, fileId: FileId, breakpoints: readonly Breakpoint[]) =>
    store.setState((s) => {
      const next = { ...s.debugger.breakpointsByFile };
      if (breakpoints.length === 0) delete next[fileId];
      else next[fileId] = [...breakpoints];
      return { ...s, debugger: { ...s.debugger, breakpointsByFile: next } };
    }),
  /** Stores a finished trace and clears the step selection. */
  setTrace: <S extends HasDebugger>(store: Store<S>, trace: ExecutionTrace | null) =>
    store.setState((s) => ({ ...s, debugger: { ...s.debugger, trace, currentStepIndex: null, traceRecordedAt: trace === null ? null : Date.now() } })),
  /** Selects a step. Out-of-range or null values clear the selection. */
  setStepIndex: <S extends HasDebugger>(store: Store<S>, index: number | null) =>
    store.setState((s) => {
      const max = s.debugger.trace?.frames.length ?? 0;
      const valid = index !== null && Number.isInteger(index) && index >= 0 && index < max;
      return { ...s, debugger: { ...s.debugger, currentStepIndex: valid ? index : null } };
    }),
  setRecording: <S extends HasDebugger>(store: Store<S>, recording: boolean) =>
    store.setState((s) => (s.debugger.recording === recording ? s : { ...s, debugger: { ...s.debugger, recording } })),
} as const;
