import type { ProjectAnalysisDefault } from "../../types/diagnostics";
import { asRequestId, type RequestId } from "../../types/ids";
import type {
  AnalyzeResult,
  CompilerFailure,
  CompletionDetailsResult,
  CompletionsResult,
  CompilerResponse,
  TranspileResult,
  VirtualFile,
} from "../../types/protocol";

/** Minimal worker surface so tests can inject a fake. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<CompilerResponse>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

export class CompilerError extends Error {
  constructor(message: string, readonly detail?: string) {
    super(message);
    this.name = "CompilerError";
  }
}

const defaultFactory = (): WorkerLike =>
  new Worker(new URL("./compiler.worker.ts", import.meta.url), { type: "module" });

interface Pending {
  resolve: (r: CompilerResponse) => void;
  reject: (e: Error) => void;
}

/**
 * Main-thread client for the Compiler worker. The worker starts lazily on the
 * first request and is terminated by dispose(), which rejects in-flight requests.
 */
export class CompilerClient {
  private worker: WorkerLike | null = null;
  private disposed = false;
  private nextId = 1;
  private readonly pending = new Map<RequestId, Pending>();

  constructor(private readonly factory: () => WorkerLike = defaultFactory) {}

  async transpile(
    files: VirtualFile[],
    entryPath: string,
    options: { instrument?: boolean } = {},
  ): Promise<TranspileResult> {
    const res = await this.request({
      type: "transpile",
      id: this.newId(),
      files,
      entryPath,
      instrument: options.instrument ?? false,
    });
    if (res.type !== "transpileResult") throw new CompilerError(`Unexpected response: ${res.type}`);
    return res;
  }

  /** Replaces the worker's virtual file system. Resolves once the worker has applied it. */
  async syncFiles(files: VirtualFile[], version: number, analysisMode: ProjectAnalysisDefault = "javascript"): Promise<void> {
    const res = await this.request({ type: "syncFiles", id: this.newId(), files, version, analysisMode });
    if (res.type !== "syncFilesResult") throw new CompilerError(`Unexpected response: ${res.type}`);
  }

  /** Checks files of the last synced file system. The caller decides whether the answer is stale. */
  async analyze(version: number, fileIds: string[], includeStatements = false): Promise<AnalyzeResult> {
    const res = await this.request({ type: "analyze", id: this.newId(), version, fileIds, includeStatements });
    if (res.type !== "analyzeResult") throw new CompilerError(`Unexpected response: ${res.type}`);
    return res;
  }

  /** Formats one file. Resolves with the new content; rejects with CompilerError (e.g. on a syntax error). */
  async format(file: VirtualFile, tabSize: number): Promise<string> {
    const res = await this.request({ type: "format", id: this.newId(), file, tabSize });
    if (res.type !== "formatResult") throw new CompilerError(`Unexpected response: ${res.type}`);
    return res.content;
  }

  /** Completions at a string offset of `file.content` (the file's current text, which may be newer than the last sync). */
  async completions(file: VirtualFile, position: number, triggerCharacter?: string): Promise<CompletionsResult> {
    const res = await this.request({
      type: "completions",
      id: this.newId(),
      file,
      position,
      ...(triggerCharacter ? { triggerCharacter } : {}),
    });
    if (res.type !== "completionsResult") throw new CompilerError(`Unexpected response: ${res.type}`);
    return res;
  }

  async completionDetails(file: VirtualFile, position: number, name: string, source?: string): Promise<CompletionDetailsResult> {
    const res = await this.request({
      type: "completionDetails",
      id: this.newId(),
      file,
      position,
      name,
      ...(source ? { source } : {}),
    });
    if (res.type !== "completionDetailsResult") throw new CompilerError(`Unexpected response: ${res.type}`);
    return res;
  }

  dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    this.rejectAll(new CompilerError("Compiler client disposed"));
  }

  private newId(): RequestId {
    return asRequestId(`c${this.nextId++}`);
  }

  private ensureWorker(): WorkerLike {
    if (this.disposed) throw new CompilerError("Compiler client disposed");
    if (this.worker) return this.worker;
    const w = this.factory();
    w.onmessage = (e) => {
      const msg = e.data;
      const p = this.pending.get(msg.id);
      if (!p) return; // stale or unknown id
      this.pending.delete(msg.id);
      if (msg.type === "compilerError") {
        const { error } = msg as CompilerFailure;
        p.reject(new CompilerError(error.message, error.detail));
      } else p.resolve(msg);
    };
    w.onerror = (e) => {
      // A crashed worker cannot be trusted; drop it so the next request starts a fresh one.
      this.worker?.terminate();
      this.worker = null;
      this.rejectAll(new CompilerError("Compiler worker crashed", e.message));
    };
    this.worker = w;
    return w;
  }

  private request(req: { id: RequestId } & Record<string, unknown>): Promise<CompilerResponse> {
    return new Promise((resolve, reject) => {
      try {
        const w = this.ensureWorker();
        this.pending.set(req.id, { resolve, reject });
        w.postMessage(req);
      } catch (err) {
        this.pending.delete(req.id);
        reject(err instanceof Error ? err : new CompilerError(String(err)));
      }
    });
  }

  private rejectAll(err: Error): void {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }
}
