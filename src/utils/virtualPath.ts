/**
 * Virtual project path helpers shared by the Compiler worker and the Execution
 * worker. Must stay free of `typescript` so the Execution worker can import it.
 */

export const RUNNABLE_EXTENSIONS = [".ts", ".tsx", ".jsx", ".js", ".mjs", ".cjs"] as const;

export function isRunnable(path: string): boolean {
  return RUNNABLE_EXTENSIONS.some((ext) => path.endsWith(ext));
}

export function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** Normalizes `a/b/../c` style paths; returns null if the path escapes the root. */
export function normalize(path: string): string | null {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.pop() === undefined) return null;
    } else out.push(part);
  }
  return out.join("/");
}

/** True for `./x` and `../x` specifiers. */
export function isRelativeSpecifier(specifier: string): boolean {
  return specifier.startsWith("./") || specifier.startsWith("../");
}

/** Resolves a relative specifier against an importer path, probing extensions and index files. */
export function resolveRelative(importer: string, specifier: string, known: ReadonlySet<string>): string | null {
  const base = normalize(`${dirname(importer)}/${specifier}`);
  if (base === null) return null;
  const candidates = [
    base,
    ...RUNNABLE_EXTENSIONS.map((e) => base + e),
    ...RUNNABLE_EXTENSIONS.map((e) => `${base}/index${e}`),
  ];
  return candidates.find((c) => known.has(c)) ?? null;
}
