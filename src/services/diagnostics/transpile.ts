import ts from "typescript";
import type { Diagnostic } from "../../types/diagnostics";
import type { FileId } from "../../types/ids";
import type { ImportRange, InstrumentSite, TranspiledModule, VirtualFile } from "../../types/protocol";
import { createInstrumentContext, instrumentTransformer } from "./instrument";
import { isRelativeSpecifier, isRunnable, resolveRelative } from "../../utils/virtualPath";

// Kept for existing importers; the helpers live in a typescript-free module.
export { isRunnable, resolveRelative };

/**
 * Pure transpile logic for the Compiler worker. This is the only module (with
 * compiler.worker.ts) that imports `typescript`; never import it on the main thread.
 */

export class TranspileError extends Error {}

/** Relative specifiers exactly as written (static, re-export and string-literal dynamic imports). */
export function findRelativeImports(content: string): string[] {
  const info = ts.preProcessFile(content, true, true);
  const seen = new Set<string>();
  for (const ref of info.importedFiles) {
    if (isRelativeSpecifier(ref.fileName)) seen.add(ref.fileName);
  }
  return [...seen];
}

/**
 * Locations of relative specifier string literals (quotes included) in the
 * emitted code, so the Execution worker can rewrite them to Blob URLs exactly.
 * Specifiers containing escapes are omitted; the Execution worker reports them.
 */
export function findImportRanges(emitted: string): ImportRange[] {
  const info = ts.preProcessFile(emitted, true, true);
  const ranges: ImportRange[] = [];
  for (const ref of info.importedFiles) {
    if (!isRelativeSpecifier(ref.fileName)) continue;
    const start = ref.pos;
    const end = ref.pos + ref.fileName.length + 2;
    const q = emitted[start];
    if ((q === '"' || q === "'") && emitted[end - 1] === q && emitted.slice(start + 1, end - 1) === ref.fileName) {
      ranges.push({ specifier: ref.fileName, start, end });
    }
  }
  return ranges;
}

const COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  jsx: ts.JsxEmit.React, // classic transform; users can override with a /** @jsx h */ pragma
  sourceMap: true,
  allowJs: true,
  isolatedModules: true,
};

function toDiagnostic(file: VirtualFile, d: ts.Diagnostic): Diagnostic {
  const start = d.start ?? 0;
  const end = start + (d.length ?? 0);
  const message = ts.flattenDiagnosticMessageText(d.messageText, "\n");
  return {
    id: `${file.fileId}:${d.code}:${start}`,
    fileId: file.fileId as FileId,
    code: `TS${d.code}`,
    category: d.category === ts.DiagnosticCategory.Error ? "error" : "warning",
    message,
    source: "parser",
    startOffset: start,
    endOffset: end,
    fingerprint: `${file.path}|TS${d.code}|${message}|${start}`,
  };
}

export interface TranspileOutput {
  modules: TranspiledModule[];
  diagnostics: Diagnostic[];
  /** Only when `options.instrument` is set. */
  sites?: InstrumentSite[];
}

export interface TranspileOptions {
  /** Insert debugger step/enter/exit hooks (see instrument.ts). Off: output is unchanged. */
  instrument?: boolean;
  maxLocals?: number;
}

/**
 * Transpiles every module reachable from `entryPath` through relative imports.
 * Unresolvable specifiers are left in `relativeImports` for the Execution worker to report.
 */
export function transpileProject(files: VirtualFile[], entryPath: string, options: TranspileOptions = {}): TranspileOutput {
  const instrumentCtx = options.instrument ? createInstrumentContext(options.maxLocals) : undefined;
  const byPath = new Map(files.map((f) => [f.path, f]));
  const known = new Set(byPath.keys());
  const entry = byPath.get(entryPath);
  if (!entry) throw new TranspileError(`Entry file not found: ${entryPath}`);
  if (!isRunnable(entry.path)) throw new TranspileError(`Entry file is not runnable: ${entryPath}`);

  const modules: TranspiledModule[] = [];
  const diagnostics: Diagnostic[] = [];
  const visited = new Set<string>();
  const queue = [entry.path];

  while (queue.length > 0) {
    const path = queue.shift() as string;
    if (visited.has(path)) continue;
    visited.add(path);
    const file = byPath.get(path);
    if (!file || !isRunnable(path)) continue;

    const result = ts.transpileModule(file.content, {
      fileName: file.path,
      compilerOptions: COMPILER_OPTIONS,
      reportDiagnostics: true,
      ...(instrumentCtx ? { transformers: { before: [instrumentTransformer(file.path, instrumentCtx)] } } : {}),
    });
    for (const d of result.diagnostics ?? []) diagnostics.push(toDiagnostic(file, d));

    // Taken from the emitted code (not the source) so type-only imports TypeScript
    // erased are neither followed nor listed, and these match importRanges.
    const code = result.outputText.replace(/\n?\/\/# sourceMappingURL=.*\s*$/, "\n");
    const relativeImports = findRelativeImports(code);
    for (const spec of relativeImports) {
      const target = resolveRelative(file.path, spec, known);
      if (target) queue.push(target);
    }
    modules.push({
      path: file.path,
      code,
      relativeImports,
      importRanges: findImportRanges(code),
      ...(result.sourceMapText ? { sourceMap: result.sourceMapText } : {}),
    });
  }
  return { modules, diagnostics, ...(instrumentCtx ? { sites: instrumentCtx.sites } : {}) };
}
