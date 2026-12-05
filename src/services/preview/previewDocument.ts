import type { TranspiledModule, VirtualFile } from "../../types/protocol";
import { dirname, normalize, resolveRelative } from "../../utils/virtualPath";
import { ModuleGraphError, rewriteSpecifiers } from "../execution/moduleResolver";

/**
 * Builds the `srcdoc` of the preview iframe (the approach proved in docs/spikes/P4-01.md).
 *
 * The iframe is sandboxed with an opaque origin, so it cannot fetch project files. Instead:
 *  - linked CSS becomes inline <style>;
 *  - every transpiled module becomes a `data:` URL in an import map, under the key `jspro:/<path>`
 *    (a relative specifier cannot resolve against a data: base, so project imports are rewritten with
 *    the Compiler's exact import ranges). Entries are independent, so circular imports work;
 *  - `<script src>` and inline `<script type="module">` run through those keys;
 *  - a user's own import map is merged into ours.
 *
 * Two phases because the Compiler worker sits between them: `prepareHtml` finds what must be
 * transpiled, `assembleSrcdoc` builds the final document from the Compiler's output.
 * Main thread only (DOMParser). Never imports `typescript`.
 */

export const MODULE_KEY_PREFIX = "jspro:/";
/** Virtual root module importing every script of the page, so one transpile call covers them all. */
export const PREVIEW_ENTRY_PATH = ".jspro-preview-entry.js";
/** A document larger than this is refused with a message instead of handed to the browser. */
export const MAX_SRCDOC_CHARS = 8_000_000;

type ScriptKind = "module" | "classic";

interface ScriptSlot {
  element: Element;
  kind: ScriptKind;
  /** Project path of the module that provides the code. */
  path: string;
}

export interface PreparedHtml {
  doc: Document;
  hadDoctype: boolean;
  htmlPath: string;
  /** Virtual files to transpile together with the project's files (the entry and inline module scripts). */
  extraFiles: VirtualFile[];
  scripts: ScriptSlot[];
  /** A user's own `<script type="importmap">` contents, in document order. */
  userImportMaps: unknown[];
  warnings: string[];
}

type Reference = { kind: "external" } | { kind: "project"; path: string | null };

function referenceOf(ref: string, htmlDir: string): Reference {
  const clean = ref.split(/[?#]/)[0] ?? "";
  if (clean === "" || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith("//")) return { kind: "external" };
  return { kind: "project", path: normalize(clean.startsWith("/") ? clean : `${htmlDir}/${clean}`) };
}

const escapeStyle = (css: string): string => css.replace(/<\/(style)/gi, "<\\/$1");
const escapeScript = (js: string): string => js.replace(/<\/(script)/gi, "<\\/$1");

/** Parses the page, inlines stylesheets, removes broken local references and lists the scripts to compile. */
export function prepareHtml(html: string, htmlPath: string, files: readonly VirtualFile[]): PreparedHtml {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const htmlDir = dirname(htmlPath);
  const byPath = new Map(files.map((f) => [f.path, f]));
  const warnings: string[] = [];
  const scripts: ScriptSlot[] = [];
  const userImportMaps: unknown[] = [];
  const extraFiles: VirtualFile[] = [];

  for (const link of Array.from(doc.querySelectorAll("link[rel][href]"))) {
    if (!link.getAttribute("rel")?.toLowerCase().split(/\s+/).includes("stylesheet")) continue;
    const href = link.getAttribute("href") ?? "";
    const ref = referenceOf(href, htmlDir);
    if (ref.kind === "external") continue;
    const file = ref.path === null ? undefined : byPath.get(ref.path);
    if (file === undefined) {
      warnings.push(`Stylesheet "${href}" is not in the project.`);
      link.remove();
      continue;
    }
    const style = doc.createElement("style");
    style.textContent = escapeStyle(file.content);
    link.replaceWith(style);
  }

  let inlineIndex = 0;
  for (const element of Array.from(doc.querySelectorAll("script"))) {
    const type = (element.getAttribute("type") ?? "").trim().toLowerCase();
    if (type === "importmap") {
      try {
        userImportMaps.push(JSON.parse(element.textContent ?? ""));
      } catch {
        warnings.push("The page's own import map is not valid JSON and was ignored.");
      }
      element.remove();
      continue;
    }
    const kind: ScriptKind | null =
      type === "module" ? "module" : type === "" || type === "text/javascript" || type === "application/javascript" ? "classic" : null;
    if (kind === null) continue; // data blocks and templates are left alone
    const src = element.getAttribute("src");
    if (src === null) {
      if (kind === "module") {
        const path = normalize(`${htmlDir}/.jspro-inline-${inlineIndex++}.js`) ?? `.jspro-inline-${inlineIndex}.js`;
        extraFiles.push({ fileId: `preview:${path}`, path, content: element.textContent ?? "" });
        scripts.push({ element, kind, path });
      }
      continue; // inline classic scripts run as written
    }
    const ref = referenceOf(src, htmlDir);
    if (ref.kind === "external") continue;
    const file = ref.path === null ? undefined : byPath.get(ref.path);
    if (file === undefined || ref.path === null) {
      warnings.push(`Script "${src}" is not in the project.`);
      element.remove();
      continue;
    }
    scripts.push({ element, kind, path: ref.path });
  }

  // Project files the page's own import map points at must be compiled too.
  const known = new Set(files.map((f) => f.path));
  const mapped = userImportMaps
    .flatMap(importMapTargets)
    .flatMap((t) => projectTarget(t, htmlPath, known) ?? []);
  const imports = [...new Set([...scripts.map((s) => s.path), ...mapped])].map((p) => `import ${JSON.stringify(`./${p}`)};`);
  extraFiles.push({ fileId: "preview:entry", path: PREVIEW_ENTRY_PATH, content: imports.join("\n") });
  return { doc, hadDoctype: doc.doctype !== null, htmlPath, extraFiles, scripts, userImportMaps, warnings };
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const dataUrl = (js: string): string => `data:text/javascript;base64,${toBase64(js)}`;

interface ImportMapLike {
  imports?: Record<string, string>;
  scopes?: Record<string, Record<string, string>>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function stringRecord(v: unknown): Record<string, string> {
  if (!isRecord(v)) return {};
  return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string"));
}

/** Project module a user import-map target such as "./vendor/v.js" or "/vendor/v.js" points at, if any. */
function projectTarget(target: string, htmlPath: string, known: ReadonlySet<string>): string | null {
  if (!/^(\.{1,2})?\//.test(target)) return null; // bare or absolute URL: the browser resolves it
  const fromRoot = target.startsWith("/");
  return resolveRelative(fromRoot ? "root" : htmlPath, fromRoot ? `.${target}` : target, known);
}

function importMapTargets(map: unknown): string[] {
  if (!isRecord(map)) return [];
  const scoped = isRecord(map.scopes) ? Object.values(map.scopes).flatMap((s) => Object.values(stringRecord(s))) : [];
  return [...Object.values(stringRecord(map.imports)), ...scoped];
}

/** Merges the user's import maps with ours. Project-relative targets are pointed at the module keys. */
function mergeUserMaps(maps: readonly unknown[], htmlPath: string, known: ReadonlySet<string>): ImportMapLike {
  const retarget = (target: string): string => {
    const path = projectTarget(target, htmlPath, known);
    return path === null ? target : MODULE_KEY_PREFIX + path;
  };
  const mapValues = (r: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, retarget(v)]));
  const merged: ImportMapLike = { imports: {}, scopes: {} };
  for (const map of maps) {
    if (!isRecord(map)) continue;
    Object.assign(merged.imports as object, mapValues(stringRecord(map.imports)));
    if (isRecord(map.scopes)) {
      for (const [scope, entries] of Object.entries(map.scopes)) {
        merged.scopes = { ...merged.scopes, [scope]: { ...merged.scopes?.[scope], ...mapValues(stringRecord(entries)) } };
      }
    }
  }
  return merged;
}

export interface AssembleOptions {
  token: string;
  /** The console bridge as a classic script (previewBridge.ts?iife-text). */
  bridgeSource: string;
}

export interface AssembledPreview {
  srcdoc: string;
  warnings: string[];
}

/** Builds the final document from the Compiler's output. Throws `PreviewTooLargeError` past MAX_SRCDOC_CHARS. */
export function assembleSrcdoc(prepared: PreparedHtml, modules: readonly TranspiledModule[], options: AssembleOptions): AssembledPreview {
  const { doc } = prepared;
  const warnings = [...prepared.warnings];
  const known = new Set(modules.map((m) => m.path));
  const byPath = new Map(modules.map((m) => [m.path, m]));

  const imports: Record<string, string> = {};
  for (const module of modules) {
    if (module.path === PREVIEW_ENTRY_PATH) continue;
    const deps = new Map<string, string>();
    for (const specifier of module.relativeImports) {
      const target = resolveRelative(module.path, specifier, known);
      if (target === null) warnings.push(`Cannot find module "${specifier}" imported from ${module.path}.`);
      else deps.set(specifier, target);
    }
    let code = module.code;
    try {
      code = rewriteSpecifiers({ module, deps }, (target) => MODULE_KEY_PREFIX + target);
    } catch (err) {
      if (!(err instanceof ModuleGraphError)) throw err;
      warnings.push(err.message);
    }
    imports[MODULE_KEY_PREFIX + module.path] = dataUrl(code);
  }

  for (const slot of prepared.scripts) {
    const module = byPath.get(slot.path);
    const replacement = doc.createElement("script");
    if (slot.kind === "module") {
      replacement.setAttribute("type", "module");
      replacement.textContent = `import ${JSON.stringify(MODULE_KEY_PREFIX + slot.path)};`;
    } else {
      if (module === undefined) {
        warnings.push(`Script "${slot.path}" could not be compiled.`);
        slot.element.remove();
        continue;
      }
      // TypeScript ends a file whose imports were all types with `export {};`, a SyntaxError in a classic script.
      replacement.textContent = escapeScript(module.code.replace(/\n?export\s*\{\s*\}\s*;?\s*$/, "\n"));
    }
    slot.element.replaceWith(replacement);
  }

  const user = mergeUserMaps(prepared.userImportMaps, prepared.htmlPath, known);
  // Project modules win over a user entry with the same key (impossible for a valid user map: ours are `jspro:/` keys).
  const map: ImportMapLike = { imports: { ...user.imports, ...imports } };
  if (user.scopes !== undefined && Object.keys(user.scopes).length > 0) map.scopes = user.scopes;

  const head = doc.head;
  const tokenScript = doc.createElement("script");
  tokenScript.textContent = `window.__jsproPreviewToken=${JSON.stringify(options.token)};`;
  const bridge = doc.createElement("script");
  bridge.textContent = escapeScript(options.bridgeSource);
  const importMap = doc.createElement("script");
  importMap.setAttribute("type", "importmap");
  importMap.textContent = JSON.stringify(map).replace(/</g, "\\u003c");
  // The import map must precede every module script; the bridge must precede all user code.
  head.prepend(tokenScript, bridge, importMap);

  const doctype = prepared.hadDoctype ? "<!DOCTYPE html>\n" : "";
  const srcdoc = doctype + doc.documentElement.outerHTML;
  if (srcdoc.length > MAX_SRCDOC_CHARS) throw new PreviewTooLargeError(srcdoc.length);
  return { srcdoc, warnings };
}

export class PreviewTooLargeError extends Error {
  constructor(readonly chars: number) {
    super(
      `The preview document is ${(chars / 1_000_000).toFixed(1)} MB, over the ${(MAX_SRCDOC_CHARS / 1_000_000).toFixed(0)} MB limit. Split out or remove large files (inline data, big modules).`,
    );
    this.name = "PreviewTooLargeError";
  }
}
