import type { ExecutionTrace, TraceEndReason, TraceFrame } from "../../../types/debugger";
import type { FileId } from "../../../types/ids";

/**
 * How the trace ended, in words that claim no more than was observed. "idle" is not "completed": a live
 * setInterval never settles, so the program may not be finished.
 */
export function endReasonText(trace: ExecutionTrace): string {
  switch (trace.endReason) {
    case "completed":
      return "The program finished.";
    case "exception":
      return "The program stopped with an uncaught error.";
    case "step-limit":
      return `Stopped at the step limit (${trace.stepLimit.toLocaleString()} steps). Later steps were not recorded.`;
    case "stopped":
      return "Recording was stopped. Later steps were not recorded.";
    case "time-limit":
      return "Stopped at the time limit. Later steps were not recorded.";
    case "size-limit":
      return "Stopped at the trace size limit. Later steps were not recorded.";
    case "idle":
      return "Recording ended after inactivity. A timer was still running, so the program may not be finished.";
  }
}

/** Reasons after which the trace is known to be missing steps. */
export function isTruncated(reason: TraceEndReason): boolean {
  return reason === "step-limit" || reason === "stopped" || reason === "time-limit" || reason === "size-limit";
}

/** Note on locals the recorder left out at this step, or null when it captured everything in scope. */
export function omittedLocalsNote(frame: TraceFrame, trace: ExecutionTrace): string | null {
  const stoppedAt = trace.capture?.localsStoppedAtStep ?? null;
  if (stoppedAt !== null && frame.index >= stoppedAt) {
    return `Locals were not captured from step ${stoppedAt + 1} on (trace size limit).`;
  }
  const n = frame.localsOmitted ?? 0;
  if (n > 0) return `${n} more ${n === 1 ? "local" : "locals"} not captured at this step.`;
  return null;
}

/** Files named by the trace that were saved after it was recorded, so its line numbers may be off. */
export function staleFileIds(
  trace: ExecutionTrace,
  recordedAt: number | null,
  updatedAt: (id: FileId) => number | undefined,
): FileId[] {
  if (recordedAt === null) return [];
  const ids = new Set<FileId>();
  for (const f of trace.frames) if (f.location.fileId !== null) ids.add(f.location.fileId);
  return [...ids].filter((id) => (updatedAt(id) ?? 0) > recordedAt);
}

/** "src/a.ts:12:3". */
export function locationText(path: string, line: number, column: number): string {
  return `${path}:${line}:${column}`;
}

const KIND_LABEL = { statement: "Statement", "function-enter": "Function entered", "function-exit": "Function returned" } as const;
export function kindLabel(kind: TraceFrame["kind"]): string {
  return KIND_LABEL[kind];
}
