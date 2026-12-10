import type { Diagnostic, ProjectAnalysisDefault, StatementInfo } from "../../types/diagnostics";
import type { VirtualFile } from "../../types/protocol";

/** The slice of CompilerClient this service needs (a fake in tests). */
export interface DiagnosticsCompiler {
  syncFiles(files: VirtualFile[], version: number, analysisMode?: ProjectAnalysisDefault): Promise<void>;
  analyze(
    version: number,
    fileIds: string[],
    includeStatements?: boolean,
  ): Promise<{ version: number; diagnostics: Diagnostic[]; statements?: StatementInfo[]; durationMs: number }>;
}

export interface DiagnosticsResult {
  version: number;
  diagnostics: Diagnostic[];
  /** Statements of the analyzed files. Empty when the project has nothing to analyze. */
  statements: StatementInfo[];
  durationMs: number;
}

export interface DiagnosticServiceOptions {
  compiler: DiagnosticsCompiler;
  /** Current project files; only checkable script files are analyzed. Called when a run starts. */
  getFiles(): VirtualFile[];
  getDebounceMs(): number;
  /** Analysis mode of the active project. Absent means "javascript". */
  getAnalysisMode?(): ProjectAnalysisDefault;
  onStart(): void;
  onResult(result: DiagnosticsResult): void;
  onError(message: string): void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const CHECKABLE = /\.(?:tsx?|jsx?|mjs)$/;

/**
 * Debounced, versioned diagnostics requests. `schedule()` is cheap and may be called on every
 * edit; each run takes a new version and only the newest version's answer is delivered.
 */
export class DiagnosticService {
  private latest = 0;
  private timer: unknown = null;
  private disposed = false;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly o: DiagnosticServiceOptions) {
    this.setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  /** Restarts the debounce window; the run happens after the configured quiet period. */
  schedule(): void {
    if (this.disposed) return;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.runNow();
    }, Math.max(0, this.o.getDebounceMs()));
  }

  /** Runs immediately with a fresh version. Resolves when this run is delivered, dropped as stale, or failed. */
  async runNow(): Promise<void> {
    if (this.disposed) return;
    if (this.timer !== null) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
    const version = ++this.latest;
    const files = this.o.getFiles().filter((f) => CHECKABLE.test(f.path));
    if (files.length === 0) {
      // Nothing to check: do not start the worker just to say so.
      this.o.onResult({ version, diagnostics: [], statements: [], durationMs: 0 });
      return;
    }
    this.o.onStart();
    try {
      await this.o.compiler.syncFiles(files, version, this.o.getAnalysisMode?.() ?? "javascript");
      const res = await this.o.compiler.analyze(version, files.map((f) => f.fileId), true);
      if (this.disposed || version !== this.latest || res.version !== version) return; // stale
      this.o.onResult({ version, diagnostics: res.diagnostics, statements: res.statements ?? [], durationMs: res.durationMs });
    } catch (err) {
      if (this.disposed || version !== this.latest) return;
      this.o.onError(err instanceof Error ? err.message : String(err));
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }
}
