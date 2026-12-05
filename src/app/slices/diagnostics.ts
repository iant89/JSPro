import type { Diagnostic } from "../../types/diagnostics";
import type { Store } from "../createStore";

export type DiagnosticsStatus = "idle" | "analyzing" | "ready" | "error";

/** Diagnostics for the active project. Filled by DiagnosticService (P4-07); the Problems tab reads it (P4-08). */
export interface DiagnosticsSlice {
  counts: { error: number; warning: number; info: number };
  /** All diagnostics of the last completed analysis, sorted by file then position. */
  items: Diagnostic[];
  status: DiagnosticsStatus;
  /** Version of the analysis that produced `items`; 0 before the first one. */
  version: number;
  durationMs: number | null;
  /** Set when the Compiler worker failed; `items` then keep the last good result. */
  error: string | null;
}

export function createDiagnosticsSlice(): DiagnosticsSlice {
  return { counts: { error: 0, warning: 0, info: 0 }, items: [], status: "idle", version: 0, durationMs: null, error: null };
}

export function countDiagnostics(items: readonly Diagnostic[]): DiagnosticsSlice["counts"] {
  const counts = { error: 0, warning: 0, info: 0 };
  for (const d of items) {
    if (d.category === "error") counts.error++;
    else if (d.category === "warning") counts.warning++;
    else counts.info++;
  }
  return counts;
}

type HasDiagnostics = { diagnostics: DiagnosticsSlice };

export const diagnosticsActions = {
  setAnalyzing: <S extends HasDiagnostics>(store: Store<S>) =>
    store.setState((s) =>
      s.diagnostics.status === "analyzing" ? s : { ...s, diagnostics: { ...s.diagnostics, status: "analyzing" } },
    ),
  setResult: <S extends HasDiagnostics>(
    store: Store<S>,
    result: { version: number; diagnostics: Diagnostic[]; durationMs: number },
  ) =>
    store.setState((s) => ({
      ...s,
      diagnostics: {
        counts: countDiagnostics(result.diagnostics),
        items: result.diagnostics,
        status: "ready",
        version: result.version,
        durationMs: result.durationMs,
        error: null,
      },
    })),
  setError: <S extends HasDiagnostics>(store: Store<S>, message: string) =>
    store.setState((s) => ({ ...s, diagnostics: { ...s.diagnostics, status: "error", error: message } })),
  clear: <S extends HasDiagnostics>(store: Store<S>) =>
    store.setState((s) => ({ ...s, diagnostics: { ...createDiagnosticsSlice(), version: s.diagnostics.version } })),
} as const;
