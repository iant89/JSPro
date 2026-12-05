import ts from "typescript";
import type { Diagnostic } from "../../types/diagnostics";
import type { FileId } from "../../types/ids";
import type { TranspiledModule, VirtualFile } from "../../types/protocol";

/**
 * Pure transpile logic for the Compiler worker. This is the only module (with
 * compiler.worker.ts) that imports `typescript`; never import it on the main thread.
 */

const RUNNABLE = [".ts", ".tsx", ".jsx", ".js", ".mjs"] as const;

export function isRunnable(path: string): boolean {
  return RUNNABLE.some((ext) => path.endsWith(ext));
}

export class TranspileError extends Error {}

function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** Normalizes `a/b/../c` style paths; returns null if the path escapes the root. */
function normalize(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.pop() === undefined) return null;
    } else out.push(part);
  }
  return out.join("/");
}

/** Resolves a relative specifier against a importer path, probing extensions and index files. */
export function resolveRelative(importer: string, specifier: string, known: Set<string>): string | null {
  const base = normalize(`${dirname(importer)}/${specifier}`);
  if (base === null) return null;
  const candidates = [base, ...RUNNABLE.map((e) => base + e), ...RUNNABLE.map((e) => `${base}/index${e}`)];
  return candidates.find((c) => known.has(c)) ?? null;
}

/** Relative specifiers exactly as written (static, re-export and string-literal dynamic imports). */
export function findRelativeImports(content: string): string[] {
  const info = ts.preProcessFile(content, true, true);
  const seen = new Set<string>();
  for (const ref of info.importedFiles) {
    if (ref.fileName.startsWith("./") || ref.fileName.startsWith("../")) seen.add(ref.fileName);
  }
  return [...seen];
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
}

/**
 * Transpiles every module reachable from `entryPath` through relative imports.
 * Unresolvable specifiers are left in `relativeImports` for the Execution worker to report.
 */
export function transpileProject(files: VirtualFile[], entryPath: string): TranspileOutput {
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
    });
    for (const d of result.diagnostics ?? []) diagnostics.push(toDiagnostic(file, d));

    const relativeImports = findRelativeImports(file.content);
    for (const spec of relativeImports) {
      const target = resolveRelative(file.path, spec, known);
      if (target) queue.push(target);
    }
    // The map is returned separately; drop the trailing sourceMappingURL comment.
    const code = result.outputText.replace(/\n?\/\/# sourceMappingURL=.*\s*$/, "\n");
    modules.push({
      path: file.path,
      code,
      relativeImports,
      ...(result.sourceMapText ? { sourceMap: result.sourceMapText } : {}),
    });
  }
  return { modules, diagnostics };
}
