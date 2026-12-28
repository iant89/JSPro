import type { DiagnosticCategory, DiagnosticSource, ProjectAnalysisDefault } from "../../types/diagnostics";
import { languageForFileName } from "../../utils/fileLanguage";

/**
 * Which diagnostics are reported for which file. Pure: no `typescript` import, codes are plain numbers,
 * so the Compiler worker (filtering) and the main thread (status indicator) use the same decisions.
 *
 * The LanguageService always runs with `strict` and `checkJs`; this module only decides what is shown.
 * TypeScript files are never weakened, whatever the project setting.
 */

/** Effective mode of one file. */
export type AnalysisMode = "javascript" | "javascript-checked" | "typescript";
export type { ProjectAnalysisDefault };
export type ScriptLanguage = "javascript" | "jsx" | "typescript" | "tsx";
export type FileDirective = "check" | "nocheck" | null;

export const DEFAULT_ANALYSIS_MODE: ProjectAnalysisDefault = "javascript";

export interface AnalysisPolicy {
  language: ScriptLanguage;
  mode: AnalysisMode;
  directive: FileDirective;
  /** False under `@ts-nocheck`: only parser diagnostics (and JSPro's own heuristics) are reported. */
  semantic: boolean;
  /** A `.cjs` file: the CommonJS globals JSPro's runner provides are not reported as undefined. */
  commonJs?: boolean;
}

export interface PolicyInput {
  code: number;
  source: DiagnosticSource;
  category: DiagnosticCategory;
  /** For TS2307/TS7016: whether the unresolved specifier is relative. */
  relativeSpecifier?: boolean;
  /** Flattened message text; only consulted for the `never` rule in JavaScript mode. */
  message?: string;
}

/** Artifacts of the virtual project, not mistakes in it. Apply in every mode. */
const ENVIRONMENT_DROP: ReadonlySet<number> = new Set([
  7026, // JSX element implicitly has type 'any' (no `JSX.IntrinsicElements`: no @types/react in the browser)
]);

/** "Cannot find name" family (2304, 2552 did-you-mean, 2580/2591 node types, 2593/2582 test types). */
const CANNOT_FIND_NAME: ReadonlySet<number> = new Set([2304, 2552, 2580, 2591]);
const COMMONJS_GLOBALS = /'(?:require|module|exports|__filename|__dirname)'/;

/** Unresolved bare/URL imports cannot be fixed in a browser-only project; they stay visible as information. */
const UNRESOLVED_MODULE: ReadonlySet<number> = new Set([2307, 7016]);

/** JavaScript mode: the "missing annotation" family. Plain JS has nowhere to put the annotation. */
const JAVASCRIPT_DROP: ReadonlySet<number> = new Set([
  7005, // Variable implicitly has an 'any' type
  7006, // Parameter implicitly has an 'any' type
  7008, // Member implicitly has an 'any' type
  7019, // Rest parameter implicitly has an 'any[]' type
  7022, // implicitly has type 'any' because it ... references itself in its own initializer
  7023, // implicitly has return type 'any' because it ... references itself
  7031, // Binding element implicitly has an 'any' type
  7034, // Variable implicitly has type 'any' in some locations
  18046, // 'x' is of type 'unknown' (catch clause variables)
  2683, // 'this' implicitly has type 'any'
]);

/** JavaScript mode: real but noisy in untyped code (DOM lookups, ad-hoc objects). Shown as warnings. */
const JAVASCRIPT_WARN: ReadonlySet<number> = new Set([
  18047, // 'x' is possibly 'null'
  18048, // 'x' is possibly 'undefined'
  18049, // 'x' is possibly 'null' or 'undefined'
  2531, // Object is possibly 'null'
  2532, // Object is possibly 'undefined'
  2533, // Object is possibly 'null' or 'undefined'
  2722, // Cannot invoke an object which is possibly 'undefined'
  2339, // Property does not exist on type
  2367, // This comparison appears to be unintentional (types have no overlap)
  2678, // Type 'X' is not comparable to type 'Y' (switch case)
  2871, // This expression is always nullish
  2869, // Right operand of ?? is unreachable because the left operand is never nullish
]);

/**
 * JavaScript mode: an empty array literal inside an object, default parameter or `[].concat(...)` is typed
 * `never[]` under `strict`, and JS has no way to annotate it. Everything done with it then fails against
 * `never`. Those are artifacts of inference, not mistakes, so they are dropped; the same code against a
 * real type (`'string'`) still shows.
 */
const NEVER_ARTIFACT: ReadonlySet<number> = new Set([
  2345, // Argument of type 'X' is not assignable to parameter of type 'never'
  2769, // No overload matches this call (every overload failed on 'never')
  2322, // Type 'X' is not assignable to type 'never'
  2339, // Property 'x' does not exist on type 'never'
  2488, // Type 'never' must have a '[Symbol.iterator]()'
]);

function mentionsNever(message: string | undefined): boolean {
  return message !== undefined && /\bof type 'never'|\bto type 'never'|\bon type 'never'|\btype 'never'/.test(message);
}

export function scriptLanguageOf(path: string): ScriptLanguage | null {
  const language = languageForFileName(path);
  return language === "javascript" || language === "jsx" || language === "typescript" || language === "tsx" ? language : null;
}

function isJavaScriptLanguage(language: ScriptLanguage): boolean {
  return language === "javascript" || language === "jsx";
}

/**
 * `@ts-check` / `@ts-nocheck` as TypeScript reads them: single-line comments (`//` or `///`) among the
 * leading comments only, the whole comment being the directive, and the last one wins.
 * Block comments are not directives. A BOM and a shebang line are skipped.
 */
export function parseFileDirective(text: string): FileDirective {
  let i = 0;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  if (text.startsWith("#!", i)) {
    while (i < text.length && text[i] !== "\n" && text[i] !== "\r") i++;
  }
  let result: FileDirective = null;
  for (;;) {
    while (i < text.length && /\s/.test(text[i]!)) i++;
    if (text.startsWith("//", i)) {
      let end = i;
      while (end < text.length && text[end] !== "\n" && text[end] !== "\r") end++;
      const m = /^\/\/\/?\s*@(ts-check|ts-nocheck)\s*$/.exec(text.slice(i, end));
      if (m) result = m[1] === "ts-check" ? "check" : "nocheck";
      i = end;
    } else if (text.startsWith("/*", i)) {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 2;
    } else break;
  }
  return result;
}

export function resolvePolicy(path: string, text: string, projectDefault: ProjectAnalysisDefault = DEFAULT_ANALYSIS_MODE): AnalysisPolicy | null {
  const language = scriptLanguageOf(path);
  if (!language) return null;
  const directive = parseFileDirective(text);
  const semantic = directive !== "nocheck";
  if (!isJavaScriptLanguage(language)) return { language, mode: "typescript", directive, semantic };
  const mode: AnalysisMode = directive === "check" ? "javascript-checked" : projectDefault;
  return { language, mode, directive, semantic, ...(/\.cjs$/i.test(path) ? { commonJs: true } : {}) };
}

/** The category to report a diagnostic with, or null when it is not reported. */
export function applyPolicy(policy: AnalysisPolicy, d: PolicyInput): DiagnosticCategory | null {
  // Parser errors and JSPro's own heuristics are never mode-filtered.
  if (d.source === "parser" || d.source === "heuristic") return d.category;
  if (ENVIRONMENT_DROP.has(d.code)) return null;
  if (policy.commonJs && CANNOT_FIND_NAME.has(d.code) && d.message !== undefined && COMMONJS_GLOBALS.test(d.message)) return null;
  if (UNRESOLVED_MODULE.has(d.code) && d.relativeSpecifier === false) return "information";
  if (policy.mode === "javascript") {
    if (JAVASCRIPT_DROP.has(d.code)) return null;
    if (NEVER_ARTIFACT.has(d.code) && mentionsNever(d.message)) return null;
    if (JAVASCRIPT_WARN.has(d.code) && d.category === "error") return "warning";
  }
  return d.category;
}

/** Short label for the status indicator (P6D-02). */
export function modeLabel(policy: AnalysisPolicy): string {
  if (!policy.semantic) return policy.language === "typescript" || policy.language === "tsx" ? "TS · no check" : "JS · no check";
  if (policy.mode === "typescript") return "TS";
  return policy.mode === "javascript-checked" ? "JS · checked" : "JS";
}
