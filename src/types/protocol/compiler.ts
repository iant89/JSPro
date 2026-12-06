import type { Diagnostic, StatementInfo } from "../diagnostics";
import type { ProtocolError, ProtocolMessage, VirtualFile } from "./common";

/**
 * Main thread <-> Compiler worker. The Compiler worker is long-lived and the
 * only context that loads `typescript`.
 */

export interface SyncFilesRequest extends ProtocolMessage<"syncFiles"> {
  /** Full replacement of the worker's virtual file system for the project. */
  files: VirtualFile[];
  /** Monotonic version; responses for older versions are discarded. */
  version: number;
}

export interface SyncFilesResult extends ProtocolMessage<"syncFilesResult"> {
  version: number;
}

export interface AnalyzeRequest extends ProtocolMessage<"analyze"> {
  version: number;
  fileIds: string[];
  includeStatements: boolean;
}

export interface TranspileRequest extends ProtocolMessage<"transpile"> {
  files: VirtualFile[];
  entryPath: string;
  /** When true, apply debugger instrumentation before emit. */
  instrument: boolean;
}

export interface FormatRequest extends ProtocolMessage<"format"> {
  file: VirtualFile;
  tabSize: number;
}

export type CompilerRequest = SyncFilesRequest | AnalyzeRequest | TranspileRequest | FormatRequest;

export interface AnalyzeResult extends ProtocolMessage<"analyzeResult"> {
  version: number;
  diagnostics: Diagnostic[];
  statements: StatementInfo[];
  durationMs: number;
}

/** A relative specifier literal (quotes included) at [start, end) in a module's emitted `code`. */
export interface ImportRange {
  specifier: string;
  start: number;
  end: number;
}

export interface TranspiledModule {
  path: string;
  code: string;
  /** Relative specifiers exactly as written in the source, e.g. "./utils". */
  relativeImports: string[];
  /** Positions of those specifiers in `code`, for exact rewriting to Blob URLs. */
  importRanges: ImportRange[];
  sourceMap?: string;
}

/**
 * One instrumentation point, referenced by the numeric `id` in emitted `__jspro.step/enter` calls.
 * Locations are 1-based line/column in the original source (CodeMirror conventions, CRLF counts once).
 */
export interface InstrumentSite {
  id: number;
  kind: "statement" | "function";
  path: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  /** Locals the emitted thunk returns, in order: names in scope (statement) or parameters (function). */
  names: string[];
  /** In-scope names left out of `names` because the per-site cap was reached. Absent when none. */
  omittedNames?: number;
  functionName?: string;
}

export interface TranspileResult extends ProtocolMessage<"transpileResult"> {
  modules: TranspiledModule[];
  diagnostics: Diagnostic[];
  /** Present only for instrumented transpiles. */
  sites?: InstrumentSite[];
}

export interface FormatResult extends ProtocolMessage<"formatResult"> {
  content: string;
}

export interface CompilerFailure extends ProtocolMessage<"compilerError"> {
  error: ProtocolError;
}

export type CompilerResponse =
  | SyncFilesResult
  | AnalyzeResult
  | TranspileResult
  | FormatResult
  | CompilerFailure;
