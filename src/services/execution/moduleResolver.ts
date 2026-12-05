import type { TranspiledModule } from "../../types/protocol";
import { resolveRelative } from "../../utils/virtualPath";

/**
 * Pure module-graph logic for the Execution worker. No `typescript`, no DOM,
 * no Blob APIs, so it is unit-testable and importable from the worker.
 */

export class ModuleGraphError extends Error {
  constructor(
    readonly reason: "missing-entry" | "unresolved" | "cycle" | "unsupported",
    message: string,
  ) {
    super(message);
    this.name = "ModuleGraphError";
  }
}

export interface ModuleNode {
  module: TranspiledModule;
  /** Specifier as written -> resolved module path, for every relative import. */
  deps: ReadonlyMap<string, string>;
}

export interface ModuleGraph {
  /** Leaf-first (dependencies before importers); the entry is last. */
  order: ModuleNode[];
}

/**
 * Resolves every relative import reachable from `entryPath`, rejects cycles and
 * unresolvable specifiers, and returns the modules in dependency order.
 */
export function buildModuleGraph(modules: readonly TranspiledModule[], entryPath: string): ModuleGraph {
  const byPath = new Map(modules.map((m) => [m.path, m]));
  const known = new Set(byPath.keys());
  if (!byPath.has(entryPath)) {
    throw new ModuleGraphError("missing-entry", `Entry module not found: ${entryPath}`);
  }

  const order: ModuleNode[] = [];
  const done = new Set<string>();
  const stack: string[] = [];

  const visit = (path: string): void => {
    if (done.has(path)) return;
    const cycleStart = stack.indexOf(path);
    if (cycleStart >= 0) {
      const chain = [...stack.slice(cycleStart), path].join(" → ");
      throw new ModuleGraphError(
        "cycle",
        `Circular import: ${chain}. Circular imports (including a string-literal dynamic import()) are not supported when running a file; the preview supports them.`,
      );
    }
    const module = byPath.get(path) as TranspiledModule;
    stack.push(path);
    const deps = new Map<string, string>();
    for (const specifier of module.relativeImports) {
      const target = resolveRelative(path, specifier, known);
      if (target === null) {
        throw new ModuleGraphError("unresolved", `Cannot find module "${specifier}" imported from ${path}`);
      }
      deps.set(specifier, target);
      visit(target);
    }
    stack.pop();
    done.add(path);
    order.push({ module, deps });
  };

  visit(entryPath);
  return { order };
}

/**
 * Replaces each relative specifier literal in `module.code` with a quoted
 * `resolve(target path)` URL, using the compiler's exact ranges. Throws when a
 * specifier has no recorded range (for example one written with escapes).
 */
export function rewriteSpecifiers(node: ModuleNode, resolveUrl: (targetPath: string) => string): string {
  const { module, deps } = node;
  const covered = new Set(module.importRanges.map((r) => r.specifier));
  for (const specifier of deps.keys()) {
    if (!covered.has(specifier)) {
      throw new ModuleGraphError(
        "unsupported",
        `Cannot rewrite import "${specifier}" in ${module.path}: its specifier uses escape sequences.`,
      );
    }
  }
  let code = module.code;
  const ranges = [...module.importRanges].sort((a, b) => b.start - a.start);
  for (const r of ranges) {
    const target = deps.get(r.specifier);
    if (target === undefined) continue;
    code = code.slice(0, r.start) + JSON.stringify(resolveUrl(target)) + code.slice(r.end);
  }
  return code;
}
