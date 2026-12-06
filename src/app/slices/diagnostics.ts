import type { FileId } from "../../types/ids";
import type { Diagnostic, DiagnosticCategory } from "../../types/diagnostics";
import type { Store } from "../createStore";

export type DiagnosticsStatus = "idle" | "analyzing" | "ready" | "error";

/** Which severities the Problems tab lists. All on by default. */
export type SeverityFilter = Record<DiagnosticCategory, boolean>;

/** A request to show one problem in the editor. `nonce` makes repeated taps on the same problem distinct. */
export interface ProblemFocus {
  diagnosticId: string;
  fileId: FileId;
  startOffset: number | null;
  endOffset: number | null;
  /** 1-based line/column range; the editor prefers these (offsets count CRLF as two characters). */
  startLine: number | null;
  startColumn: number | null;
  endLine: number | null;
  endColumn: number | null;
  nonce: number;
}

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
  /** Problems tab severity filter. The editor markers always show every severity. */
  filter: SeverityFilter;
  /** Pending "show this problem in the editor" request, consumed by the editor. */
  focus: ProblemFocus | null;
}

export function createDiagnosticsSlice(): DiagnosticsSlice {
  return {
    counts: { error: 0, warning: 0, info: 0 },
    items: [],
    status: "idle",
    version: 0,
    durationMs: null,
    error: null,
    filter: { error: true, warning: true, information: true },
    focus: null,
  };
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

let focusNonce = 0;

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
        ...s.diagnostics,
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
    store.setState((s) => ({
      ...s,
      diagnostics: {
        ...createDiagnosticsSlice(),
        version: s.diagnostics.version,
        filter: s.diagnostics.filter,
      },
    })),
  toggleSeverity: <S extends HasDiagnostics>(store: Store<S>, category: DiagnosticCategory) =>
    store.setState((s) => ({
      ...s,
      diagnostics: { ...s.diagnostics, filter: { ...s.diagnostics.filter, [category]: !s.diagnostics.filter[category] } },
    })),
  /** Asks the editor to reveal a problem. Returns false for an unknown id. */
  requestFocus: <S extends HasDiagnostics>(store: Store<S>, diagnosticId: string): ProblemFocus | null => {
    const d = store.getState().diagnostics.items.find((item) => item.id === diagnosticId);
    if (d === undefined) return null;
    const focus: ProblemFocus = {
      diagnosticId,
      fileId: d.fileId,
      startOffset: d.startOffset ?? null,
      endOffset: d.endOffset ?? null,
      startLine: d.startLine ?? null,
      startColumn: d.startColumn ?? null,
      endLine: d.endLine ?? null,
      endColumn: d.endColumn ?? null,
      nonce: ++focusNonce,
    };
    store.setState((s) => ({ ...s, diagnostics: { ...s.diagnostics, focus } }));
    return focus;
  },
  /**
   * Asks the editor to reveal a recorded location that no live diagnostic matches (Timeline tab).
   * The editor treats it like a problem focus; `diagnosticId` is empty.
   */
  requestFocusAt: <S extends HasDiagnostics>(
    store: Store<S>,
    at: { fileId: FileId; startLine: number; startColumn: number | null; endLine: number | null; endColumn: number | null },
  ): ProblemFocus => {
    const focus: ProblemFocus = {
      diagnosticId: "",
      fileId: at.fileId,
      startOffset: null,
      endOffset: null,
      startLine: at.startLine,
      startColumn: at.startColumn,
      endLine: at.endLine,
      endColumn: at.endColumn,
      nonce: ++focusNonce,
    };
    store.setState((s) => ({ ...s, diagnostics: { ...s.diagnostics, focus } }));
    return focus;
  },
  /** Called by the editor once it has shown the request. */
  consumeFocus: <S extends HasDiagnostics>(store: Store<S>, nonce: number) =>
    store.setState((s) =>
      s.diagnostics.focus?.nonce === nonce ? { ...s, diagnostics: { ...s.diagnostics, focus: null } } : s,
    ),
} as const;
