import type { FileId, RunId } from "./ids";

export type ExecutionStatus = "Idle" | "Starting" | "Running" | "Stopping" | "Completed" | "Failed";

export type ConsoleLevel =
  | "log"
  | "info"
  | "warn"
  | "error"
  | "debug"
  | "table"
  | "group"
  | "groupEnd"
  | "time"
  | "timeEnd"
  /** console.clear(): the bridge empties the Console; the entry itself is not kept or shown. */
  | "clear";

/**
 * Structured, serializable representation of a runtime value for the Console
 * and debugger. Bounded in depth and size by the serializer; `truncated` marks
 * where data was cut, so the UI never implies it has the whole value.
 */
export type SerializedValue =
  | { type: "undefined" }
  | { type: "null" }
  | { type: "boolean"; value: boolean }
  | { type: "number"; value: number | "NaN" | "Infinity" | "-Infinity" | "-0" }
  | { type: "bigint"; value: string }
  | { type: "string"; value: string; truncated?: boolean }
  | { type: "symbol"; description: string }
  | { type: "function"; name: string }
  | { type: "array"; length: number; items: SerializedValue[]; truncated?: boolean }
  | { type: "object"; className: string; entries: SerializedEntry[]; truncated?: boolean }
  | { type: "map"; size: number; entries: [SerializedValue, SerializedValue][]; truncated?: boolean }
  | { type: "set"; size: number; values: SerializedValue[]; truncated?: boolean }
  | { type: "date"; iso: string }
  | { type: "regexp"; source: string; flags: string }
  | { type: "error"; name: string; message: string; stack?: string }
  | { type: "circular"; refId: number }
  | { type: "unserializable"; summary: string };

export interface SerializedEntry {
  key: string;
  value: SerializedValue;
}

export interface SourceLocation {
  fileId: FileId | null;
  /** Virtual project path, e.g. "src/utils.ts". */
  path: string;
  line: number;
  column: number;
}

export interface ConsoleEntry {
  id: string;
  runId: RunId;
  origin: "execution" | "preview";
  level: ConsoleLevel;
  args: SerializedValue[];
  /** Label for group/time entries. */
  label?: string;
  /** Group nesting depth at the time of the call. */
  depth: number;
  timestamp: number;
  location?: SourceLocation;
}

export interface RuntimeError {
  kind: "exception" | "unhandled-rejection" | "module-resolution" | "transpile";
  name: string;
  message: string;
  stack?: string;
  location?: SourceLocation;
}

export interface RunResult {
  runId: RunId;
  status: Extract<ExecutionStatus, "Completed" | "Failed">;
  startedAt: number;
  durationMs: number;
  error?: RuntimeError;
  /** True when the user pressed Stop. */
  stopped: boolean;
}
