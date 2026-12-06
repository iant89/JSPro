import type { StatementInfo } from "../../types/diagnostics";
import type { FileId } from "../../types/ids";
import type { Store } from "../createStore";

/** A request to show one statement in the editor. `nonce` makes repeated taps on the same statement distinct. */
export interface StatementFocus {
  statementId: string;
  fileId: FileId;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  nonce: number;
}

/** Statement navigation state for the Statements tab. Filled by statement analysis in the Compiler worker. */
export interface StatementsSlice {
  /** Statements of every analyzed file, in file then source order. */
  items: StatementInfo[];
  count: number;
  /** The statement last selected in the Statements tab, or null. */
  activeId: string | null;
  /** Version of the analysis that produced `items`; 0 before the first one. */
  version: number;
  /** Pending "show this statement in the editor" request, consumed by the editor. */
  focus: StatementFocus | null;
}

export function createStatementsSlice(): StatementsSlice {
  return { items: [], count: 0, activeId: null, version: 0, focus: null };
}

type HasStatements = { statements: StatementsSlice };

let focusNonce = 0;

/** Statements of one file, in source order. */
export function statementsOfFile(items: readonly StatementInfo[], fileId: FileId | null): StatementInfo[] {
  return fileId === null ? [] : items.filter((s) => s.fileId === fileId);
}

export type StatementStep = "first" | "previous" | "next" | "last";

/** The statement a navigation step lands on, within `list`. With none active, Next is the first and Previous the last. */
export function stepTarget(list: readonly StatementInfo[], activeId: string | null, step: StatementStep): StatementInfo | null {
  if (list.length === 0) return null;
  const at = activeId === null ? -1 : list.findIndex((s) => s.id === activeId);
  switch (step) {
    case "first":
      return list[0] ?? null;
    case "last":
      return list[list.length - 1] ?? null;
    case "next":
      return list[at < 0 ? 0 : Math.min(list.length - 1, at + 1)] ?? null;
    case "previous":
      return list[at < 0 ? list.length - 1 : Math.max(0, at - 1)] ?? null;
  }
}

export const statementsActions = {
  /** Replaces all statements. The active one is kept only if it still exists. */
  setResult: <S extends HasStatements>(store: Store<S>, result: { version: number; statements: StatementInfo[] }) =>
    store.setState((s) => {
      const stillThere = s.statements.activeId !== null && result.statements.some((x) => x.id === s.statements.activeId);
      return {
        ...s,
        statements: {
          ...s.statements,
          items: result.statements,
          count: result.statements.length,
          version: result.version,
          activeId: stillThere ? s.statements.activeId : null,
        },
      };
    }),
  clear: <S extends HasStatements>(store: Store<S>) =>
    store.setState((s) => ({ ...s, statements: { ...createStatementsSlice(), version: s.statements.version } })),
  /** Marks a statement active and asks the editor to show it. Returns null for an unknown id. */
  requestFocus: <S extends HasStatements>(store: Store<S>, statementId: string): StatementFocus | null => {
    const st = store.getState().statements.items.find((x) => x.id === statementId);
    if (st === undefined) return null;
    const focus: StatementFocus = {
      statementId,
      fileId: st.fileId,
      startLine: st.range.startLine,
      startColumn: st.range.startColumn,
      endLine: st.range.endLine,
      endColumn: st.range.endColumn,
      nonce: ++focusNonce,
    };
    store.setState((s) => ({ ...s, statements: { ...s.statements, activeId: statementId, focus } }));
    return focus;
  },
  /**
   * Asks the editor to show an arbitrary source range (the Debugger's current step). It highlights like a statement
   * but does not change the active statement.
   */
  requestRangeFocus: <S extends HasStatements>(
    store: Store<S>,
    range: Pick<StatementFocus, "fileId" | "startLine" | "startColumn" | "endLine" | "endColumn">,
  ): void =>
    store.setState((s) => ({
      ...s,
      statements: { ...s.statements, focus: { ...range, statementId: "debugger-step", nonce: ++focusNonce } },
    })),
  /** Called by the editor once it has shown the request. */
  consumeFocus: <S extends HasStatements>(store: Store<S>, nonce: number) =>
    store.setState((s) =>
      s.statements.focus?.nonce === nonce ? { ...s, statements: { ...s.statements, focus: null } } : s,
    ),
} as const;
