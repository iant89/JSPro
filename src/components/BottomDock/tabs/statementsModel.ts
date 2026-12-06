import type { StatementClassification, StatementInfo } from "../../../types/diagnostics";

/** "VariableStatement" -> "Variable", "FunctionDeclaration" -> "Function". */
export function kindLabel(kind: string): string {
  return kind.replace(/(Statement|Declaration)$/, "") || kind;
}

export function rangeText(s: StatementInfo): string {
  const { startLine, startColumn, endLine, endColumn } = s.range;
  return startLine === endLine && startColumn === endColumn
    ? `${startLine}:${startColumn}`
    : `${startLine}:${startColumn}–${endLine}:${endColumn}`;
}

/** Class suffix per classification. The label is always shown as text too, so colour is never the only signal. */
export const CLASSIFICATION_TONE: Record<StatementClassification, "ok" | "error" | "warning" | "unknown"> = {
  "Parsed Successfully": "ok",
  "Contains Syntax Error": "error",
  "Contains Warning": "warning",
  "Cannot Confidently Classify": "unknown",
};
