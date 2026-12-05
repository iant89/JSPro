/**
 * Lazy lib `.d.ts` loading for the Compiler worker. Each lib file is its own raw-text chunk
 * (Vite `?raw` glob), so nothing is fetched until a check needs it; the browser HTTP cache keeps
 * the hashed assets and `LibCache` keeps the text for the life of the worker.
 */

/** Maps a lib file name such as `lib.es2022.d.ts` to its text, or undefined if it is not bundled. */
export type LibLoader = (fileName: string) => Promise<string | undefined>;

// Only ES5-ES2022 and DOM libs are bundled (ARCHITECTURE section 7); `decorators` is
// referenced by lib.es5.d.ts.
const rawLibs = import.meta.glob(
  [
    "../../../node_modules/typescript/lib/lib.es5.d.ts",
    "../../../node_modules/typescript/lib/lib.es201[5-9]*.d.ts",
    "../../../node_modules/typescript/lib/lib.es202[0-2]*.d.ts",
    "../../../node_modules/typescript/lib/lib.dom*.d.ts",
    "../../../node_modules/typescript/lib/lib.decorators*.d.ts",
  ],
  { query: "?raw", import: "default" },
) as Record<string, () => Promise<string>>;

const byName = new Map<string, () => Promise<string>>();
for (const [path, load] of Object.entries(rawLibs)) byName.set(path.slice(path.lastIndexOf("/") + 1), load);

export const defaultLibLoader: LibLoader = async (fileName) => byName.get(fileName)?.();

/** The libs every project is checked against, as TypeScript compiler-option file names. */
export const ROOT_LIBS = ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"] as const;

/** Where the virtual lib files live in the language service's file system. */
export const LIB_DIR = "/lib/";

const LIB_REFERENCE = /\/\/\/\s*<reference\s+lib\s*=\s*["']([^"']+)["']\s*\/>/g;

export function libReferences(text: string): string[] {
  return [...text.matchAll(LIB_REFERENCE)].map((m) => `lib.${(m[1] ?? "").toLowerCase()}.d.ts`);
}

/** Loads root libs and everything they reference, once. */
export class LibCache {
  private readonly texts = new Map<string, string>();
  private pending: Promise<void> | null = null;
  private readonly missing = new Set<string>();

  constructor(
    private readonly loader: LibLoader = defaultLibLoader,
    private readonly roots: readonly string[] = ROOT_LIBS,
  ) {}

  get(fileName: string): string | undefined {
    return this.texts.get(fileName);
  }

  /** Lib files that were referenced but not bundled. */
  get missingLibs(): string[] {
    return [...this.missing];
  }

  load(): Promise<void> {
    this.pending ??= this.loadAll().catch((err: unknown) => {
      this.pending = null; // allow a retry on the next analysis
      throw err;
    });
    return this.pending;
  }

  private async loadAll(): Promise<void> {
    const queue = [...this.roots];
    while (queue.length > 0) {
      const batch = queue.splice(0).filter((n) => !this.texts.has(n) && !this.missing.has(n));
      const loaded = await Promise.all(batch.map(async (n) => [n, await this.loader(n)] as const));
      for (const [name, text] of loaded) {
        if (text === undefined) {
          this.missing.add(name);
          continue;
        }
        this.texts.set(name, text);
        queue.push(...libReferences(text));
      }
    }
  }
}
