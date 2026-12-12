import type { FileId } from "../../types/ids";
import { hiddenKeyOf, type Diagnostic, type DiagnosticCategory, type HiddenWarnings } from "../../types/diagnostics";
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
  /** Visible diagnostics of the last completed analysis, sorted by file then position. Hidden warnings are not in here. */
  items: Diagnostic[];
  /** Warnings the user hid (project rules applied to the last analysis). Never counted, never marked in the editor. */
  hiddenItems: Diagnostic[];
  /** Every diagnostic of the last analysis, so changing the hide rules needs no re-analysis. */
  all: Diagnostic[];
  /** The active project's hide rules. */
  hiddenRules: HiddenWarnings;
  /** Problems tab: list the hidden warnings too (dimmed, with a way to unhide). */
  showHidden: boolean;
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
    hiddenItems: [],
    all: [],
    hiddenRules: { codes: [], fingerprints: [] },
    showHidden: false,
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

/** Splits diagnostics by the hide rules. Only warnings can be hidden. */
export function partitionHidden(
  all: readonly Diagnostic[],
  rules: HiddenWarnings,
): { items: Diagnostic[]; hiddenItems: Diagnostic[] } {
  if (rules.codes.length === 0 && rules.fingerprints.length === 0) return { items: [...all], hiddenItems: [] };
  const codes = new Set(rules.codes);
  const keys = new Set(rules.fingerprints);
  const items: Diagnostic[] = [];
  const hiddenItems: Diagnostic[] = [];
  for (const d of all) {
    const hide = d.category === "warning" && ((d.code !== undefined && codes.has(d.code)) || keys.has(hiddenKeyOf(d)));
    (hide ? hiddenItems : items).push(d);
  }
  return { items, hiddenItems };
}

function withRules(d: DiagnosticsSlice, all: Diagnostic[], rules: HiddenWarnings): DiagnosticsSlice {
  const { items, hiddenItems } = partitionHidden(all, rules);
  return { ...d, all, hiddenRules: rules, items, hiddenItems, counts: countDiagnostics(items) };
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
        ...withRules(s.diagnostics, result.diagnostics, s.diagnostics.hiddenRules),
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
        hiddenRules: s.diagnostics.hiddenRules,
        showHidden: s.diagnostics.showHidden,
      },
    })),
  /** Applies a project's hide rules to the last analysis. A no-op when the rules are unchanged. */
  setHiddenRules: <S extends HasDiagnostics>(store: Store<S>, rules: HiddenWarnings) =>
    store.setState((s) => {
      const prev = s.diagnostics.hiddenRules;
      if (
        prev.codes.length === rules.codes.length &&
        prev.fingerprints.length === rules.fingerprints.length &&
        prev.codes.every((c, i) => c === rules.codes[i]) &&
        prev.fingerprints.every((f, i) => f === rules.fingerprints[i])
      ) {
        return s;
      }
      return { ...s, diagnostics: withRules(s.diagnostics, s.diagnostics.all, rules) };
    }),
  toggleShowHidden: <S extends HasDiagnostics>(store: Store<S>) =>
    store.setState((s) => ({ ...s, diagnostics: { ...s.diagnostics, showHidden: !s.diagnostics.showHidden } })),
  toggleSeverity: <S extends HasDiagnostics>(store: Store<S>, category: DiagnosticCategory) =>
    store.setState((s) => ({
      ...s,
      diagnostics: { ...s.diagnostics, filter: { ...s.diagnostics.filter, [category]: !s.diagnostics.filter[category] } },
    })),
  /** Asks the editor to reveal a problem. Returns false for an unknown id. */
  requestFocus: <S extends HasDiagnostics>(store: Store<S>, diagnosticId: string): ProblemFocus | null => {
    const { items, hiddenItems } = store.getState().diagnostics;
    const d = items.find((item) => item.id === diagnosticId) ?? hiddenItems.find((item) => item.id === diagnosticId);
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
