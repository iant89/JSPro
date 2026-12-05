import { consoleBridgeSource } from "./consoleBridgeSource";

/**
 * P4-01 spike: builds a self-contained `srcdoc` for an opaque-origin sandboxed
 * iframe (sandbox="allow-scripts allow-modals allow-forms", no allow-same-origin).
 *
 * - Linked CSS is inlined as <style>.
 * - Module scripts become `data:` URLs listed in an import map. Relative
 *   specifiers are rewritten to the absolute-URL-shaped keys `jspro:/<path>`,
 *   because a relative specifier cannot be resolved against a `data:` base.
 *   Import-map entries are independent of each other, so circular imports work.
 * - `<script type="module" src>` entries are replaced by inline module scripts
 *   importing the mapped key.
 *
 * Input JS is assumed already transpiled. Rewriting is regex based (spike
 * quality); the real PreviewService should take specifiers from the Compiler
 * worker's AST instead.
 */

export interface SpikeFiles {
  [path: string]: string;
}

export interface BuiltPreview {
  srcdoc: string;
  /** Project paths of modules placed in the import map. */
  modules: string[];
}

const KEY_PREFIX = "jspro:/";

function dirname(p: string): string {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
}

export function resolvePath(fromFile: string, spec: string): string {
  const parts = dirname(fromFile) === "" ? [] : dirname(fromFile).split("/");
  for (const seg of spec.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

const SPEC_RE =
  /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{1,2}\/[^"']*)\2/g;

function rewriteSpecifiers(code: string, file: string, known: Set<string>): string {
  return code.replace(SPEC_RE, (m, lead: string, q: string, spec: string) => {
    const target = resolvePath(file, spec);
    if (!known.has(target)) return m;
    return `${lead}${q}${KEY_PREFIX}${target}${q}`;
  });
}

function dataUrl(js: string): string {
  return "data:text/javascript;charset=utf-8," + encodeURIComponent(js);
}

function escapeStyle(css: string): string {
  return css.replace(/<\/style/gi, "<\\/style");
}

export function buildSrcdoc(html: string, htmlPath: string, files: SpikeFiles, token: string): BuiltPreview {
  const modulePaths = Object.keys(files).filter((p) => /\.(m?js)$/.test(p));
  const known = new Set(modulePaths);

  const imports: Record<string, string> = {};
  for (const p of modulePaths) {
    imports[KEY_PREFIX + p] = dataUrl(rewriteSpecifiers(files[p] as string, p, known));
  }
  const importMap = JSON.stringify({ imports }).replace(/</g, "\\u003c");

  let body = html.replace(
    /<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi,
    (tag) => {
      const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1];
      if (href === undefined) return tag;
      const css = files[resolvePath(htmlPath, href)];
      return css === undefined ? tag : `<style>${escapeStyle(css)}</style>`;
    },
  );

  body = body.replace(
    /<script\b[^>]*\btype=["']module["'][^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi,
    (tag, src: string) => {
      const target = resolvePath(htmlPath, src);
      return known.has(target)
        ? `<script type="module">import ${JSON.stringify(KEY_PREFIX + target)};</script>`
        : tag;
    },
  );

  const head =
    `<script>${consoleBridgeSource(token)}</script>` +
    `<script type="importmap">${importMap}</script>`;
  const srcdoc = /<head[^>]*>/i.test(body)
    ? body.replace(/<head[^>]*>/i, (m) => m + head)
    : `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

  return { srcdoc, modules: modulePaths };
}
