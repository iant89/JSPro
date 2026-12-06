import { debuggerActions, type AppStore } from "../../app/appStore";
import { breakpointsOfFile } from "../../app/slices/debugger";
import type { BreakpointSink } from "../../components/Editor/breakpointGutter";
import type { Breakpoint } from "../../types/debugger";
import type { FileId } from "../../types/ids";
import type { PersistenceStore } from "../files/PersistenceStore";

export const BREAKPOINT_DEBOUNCE_MS = 300;

type BreakpointDb = Pick<PersistenceStore, "setBreakpoints" | "listAllBreakpoints">;

/**
 * Keeps each file's breakpoints in the store (for the Debugger tab) and in IndexedDB.
 * The editor owns line tracking while a file is open (its StateField moves breakpoints with edits)
 * and reports the whole list back through `replace`; this class mirrors it and saves it, debounced.
 */
export class BreakpointManager implements BreakpointSink {
  private readonly pending = new Set<FileId>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly store: AppStore,
    private readonly db: BreakpointDb,
    private readonly debounceMs: number = BREAKPOINT_DEBOUNCE_MS,
  ) {}

  /** Loads saved breakpoints, keeping only files that still exist. Never throws (the storage layer reports failures). */
  async load(exists: (id: FileId) => boolean): Promise<void> {
    let all: Breakpoint[];
    try {
      all = await this.db.listAllBreakpoints();
    } catch {
      return;
    }
    const byFile = new Map<FileId, Breakpoint[]>();
    for (const bp of all) {
      if (!exists(bp.fileId)) continue;
      byFile.set(bp.fileId, [...(byFile.get(bp.fileId) ?? []), bp]);
    }
    for (const [id, list] of byFile) debuggerActions.setBreakpoints(this.store, id, normalize(list));
  }

  of(fileId: FileId): readonly Breakpoint[] {
    return breakpointsOfFile(this.store.getState().debugger, fileId);
  }

  linesOf(fileId: FileId): readonly number[] {
    return this.of(fileId).map((b) => b.line);
  }

  /** Replaces a file's breakpoints with these lines. A line that already had one keeps its enabled flag. */
  replace(fileId: FileId, lines: readonly number[]): void {
    const prior = new Map(this.of(fileId).map((b) => [b.line, b.enabled]));
    const next = [...new Set(lines)]
      .filter((n) => Number.isInteger(n) && n >= 1)
      .sort((a, b) => a - b)
      .map((line): Breakpoint => ({ fileId, line, enabled: prior.get(line) ?? true }));
    const before = this.of(fileId);
    if (before.length === next.length && before.every((b, i) => b.line === next[i]?.line && b.enabled === next[i]?.enabled)) return;
    debuggerActions.setBreakpoints(this.store, fileId, next);
    this.schedule(fileId);
  }

  /** Drops the breakpoints of deleted files without writing them back. */
  forget(ids: readonly FileId[]): void {
    for (const id of ids) {
      this.pending.delete(id);
      debuggerActions.setBreakpoints(this.store, id, []);
    }
  }

  async flush(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const ids = [...this.pending];
    this.pending.clear();
    await Promise.all(
      ids.map(async (id) => {
        try {
          await this.db.setBreakpoints(id, this.of(id));
        } catch {
          /* reported by the storage layer */
        }
      }),
    );
  }

  dispose(): void {
    void this.flush();
  }

  private schedule(fileId: FileId): void {
    this.pending.add(fileId);
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.debounceMs);
  }
}

function normalize(list: readonly Breakpoint[]): Breakpoint[] {
  const seen = new Set<number>();
  return list
    .filter((b) => Number.isInteger(b.line) && b.line >= 1 && !seen.has(b.line) && seen.add(b.line))
    .sort((a, b) => a.line - b.line);
}
