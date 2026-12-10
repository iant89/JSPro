import type { FileId } from "./ids";

export type DiagnosticCategory = "error" | "warning" | "information";
export type DiagnosticSource = "parser" | "compiler" | "semantic" | "heuristic";

/** Shape defined in PROMPT.md section 9.2. */
export interface Diagnostic {
  id: string;
  fileId: FileId;
  code?: string;
  category: DiagnosticCategory;
  message: string;
  source: DiagnosticSource;
  startOffset?: number;
  endOffset?: number;
  startLine?: number;
  startColumn?: number;
  endLine?: number;
  endColumn?: number;
  fingerprint: string;
  /** Fingerprint without the 20-line bucket: equal for the "same" problem that only moved (P5-05). */
  looseFingerprint?: string;
}

export type StatementClassification =
  | "Parsed Successfully"
  | "Contains Syntax Error"
  | "Contains Warning"
  | "Cannot Confidently Classify";

export interface SourceRange {
  startOffset: number;
  endOffset: number;
  /** 1-based line. */
  startLine: number;
  /** 1-based column. */
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface StatementInfo {
  id: string;
  fileId: FileId;
  /** TypeScript SyntaxKind name, e.g. "VariableStatement". */
  kind: string;
  /** First line of the statement's source, whitespace-normalized and shortened, for the list. */
  preview: string;
  range: SourceRange;
  /** Nesting depth in the AST (0 = top level). */
  depth: number;
  classification: StatementClassification;
  diagnosticIds: string[];
}

/** What a project can select as the default analysis mode for its JavaScript files (P6D, D-I). */
export type ProjectAnalysisDefault = "javascript" | "javascript-checked";
