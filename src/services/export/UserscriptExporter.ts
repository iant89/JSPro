import type { UserscriptMetadata } from "../../types/userscript";
import { parseUserscript, removeMetadata } from "./userscriptMetadata";
import { fileBytes, safeDownloadName } from "./ProjectExporter";

/** MIME type of every userscript payload. */
export const USERSCRIPT_MIME = "text/javascript;charset=utf-8";

/** True when the userscript exports apply to a file with this name. Kept in one place. */
export function isUserscriptSourceName(name: string): boolean {
  return /\.(js|mjs|ts|tsx|jsx)$/i.test(name);
}

/** True for TypeScript and JSX files: their exports are compiled JavaScript, not the source. */
export function isCompiledUserscriptName(name: string): boolean {
  return /\.(ts|tsx|jsx)$/i.test(name);
}

/** File name minus `.user.js`, else minus its last extension. */
export function userscriptBaseName(name: string): string {
  if (/\.user\.js$/i.test(name)) return name.slice(0, -".user.js".length);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export type UserscriptExportKind = "js" | "userJs" | "withoutMetadata";

export interface UserscriptExport {
  filename: string;
  blob: Blob;
  /** The exact text behind the blob. */
  text: string;
}

export function hasMetadataBlock(source: string): boolean {
  return parseUserscript(source) !== null;
}

/**
 * Builds one export payload, or null when it does not apply (no metadata block for `userJs` and
 * `withoutMetadata`). JS and `.user.js` carry the exact source; no formatting, no byte changes.
 */
export function buildUserscriptExport(
  kind: UserscriptExportKind,
  fileName: string,
  source: string,
): UserscriptExport | null {
  const base = safeDownloadName(userscriptBaseName(fileName), "userscript");
  let text: string;
  let filename: string;
  if (kind === "js") {
    text = source;
    filename = `${base}.js`;
  } else if (kind === "userJs") {
    if (!hasMetadataBlock(source)) return null;
    text = source;
    filename = `${base}.user.js`;
  } else {
    if (!hasMetadataBlock(source)) return null;
    text = removeMetadata(source);
    filename = `${base}.js`;
  }
  return { filename, text, blob: new Blob([fileBytes(text)], { type: USERSCRIPT_MIME }) };
}

/** What the Compiler worker returned for one file. Diagnostics are the transpile's own. */
export interface CompileOutcome {
  code: string;
  errors: readonly string[];
}

/** Transpiles `code` as the file `path`. Supplied by the caller so this module never loads `typescript`. */
export type CompileFn = (path: string, code: string) => Promise<CompileOutcome>;

export class UserscriptCompileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserscriptCompileError";
  }
}

export interface CompiledUserscriptExport extends UserscriptExport {
  /** True when the output still has `import`/`export` statements, which userscript managers do not load. */
  looksLikeModule: boolean;
}

/** Heuristic on emitted JS: a statement that starts a line with `import` or `export`. */
export function looksLikeModule(code: string): boolean {
  return /^[ \t]*(import\s*[\w{*"']|export\s+(?:\{|\*|default\b|(?:async\s+)?(?:function|class|const|let|var)\b))/m.test(code);
}

function blockWithEnding(source: string, meta: UserscriptMetadata): string {
  // From the opening line to the closing line's own ending: the same bytes removeMetadata drops.
  const rest = removeMetadata(source);
  return source.slice(meta.blockStart, source.length - (rest.length - meta.blockStart));
}

/**
 * Compiled counterpart of `buildUserscriptExport` for `.ts`, `.tsx` and `.jsx` files. The metadata
 * block is cut out, the rest transpiled, and the original block text (with its line ending) put on
 * top byte for byte. Resolves null when a block-dependent kind has no block; rejects with
 * `UserscriptCompileError` (first error) when the file does not transpile.
 */
export async function buildCompiledUserscriptExport(
  kind: UserscriptExportKind,
  fileName: string,
  source: string,
  compile: CompileFn,
): Promise<CompiledUserscriptExport | null> {
  const meta = parseUserscript(source);
  if (meta === null && kind !== "js") return null;
  const body = meta === null ? source : removeMetadata(source);
  const outcome = await compile(fileName, body);
  if (outcome.errors.length > 0) throw new UserscriptCompileError(outcome.errors[0]!);
  const header = kind !== "withoutMetadata" && meta !== null ? blockWithEnding(source, meta) : "";
  const text = header + outcome.code;
  const base = safeDownloadName(userscriptBaseName(fileName), "userscript");
  return {
    filename: kind === "userJs" ? `${base}.user.js` : `${base}.js`,
    text,
    blob: new Blob([fileBytes(text)], { type: USERSCRIPT_MIME }),
    looksLikeModule: looksLikeModule(outcome.code),
  };
}
