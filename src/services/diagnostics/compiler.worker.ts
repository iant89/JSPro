import type { RequestId } from "../../types/ids";
import type { CompilerRequest, CompilerResponse } from "../../types/protocol";
import { AnalysisSession } from "./analyze";
import { FormatError, formatSource } from "./format";
import { TranspileError, transpileProject } from "./transpile";

/**
 * Compiler worker: long-lived, the only context that loads `typescript`.
 * Handles `transpile`, `syncFiles`, `analyze`, `format`, `completions` and `completionDetails`.
 */

interface WorkerScope {
  onmessage: ((e: MessageEvent<CompilerRequest>) => void) | null;
  postMessage(message: CompilerResponse): void;
}
const scope = self as unknown as WorkerScope;

function fail(id: RequestId, message: string, detail?: string): CompilerResponse {
  return { type: "compilerError", id, error: { message, ...(detail ? { detail } : {}) } };
}

export function handleRequest(req: CompilerRequest): CompilerResponse {
  try {
    switch (req.type) {
      case "transpile": {
        const { modules, diagnostics, sites } = transpileProject(req.files, req.entryPath, { instrument: req.instrument });
        return { type: "transpileResult", id: req.id, modules, diagnostics, ...(sites ? { sites } : {}) };
      }
      case "format":
        return { type: "formatResult", id: req.id, content: formatSource(req.file, req.tabSize) };
      default:
        return fail(req.id, `Unsupported request type: ${req.type}`);
    }
  } catch (err) {
    if (err instanceof TranspileError || err instanceof FormatError) return fail(req.id, err.message);
    return fail(req.id, "Compiler failure", err instanceof Error ? err.message : String(err));
  }
}

/**
 * Full handler: `syncFiles`, `analyze`, `completions` and `completionDetails` (which loads lib files lazily, so it is async) share one
 * `AnalysisSession`; everything else goes through the synchronous `handleRequest`.
 */
export function createHandler(session = new AnalysisSession()): (req: CompilerRequest) => Promise<CompilerResponse> {
  return async (req) => {
    try {
      switch (req.type) {
        case "syncFiles":
          session.setFiles(req.files, req.analysisMode);
          return { type: "syncFilesResult", id: req.id, version: req.version };
        case "analyze": {
          const started = Date.now();
          const { diagnostics, statements } = await session.analyze(req.fileIds, req.includeStatements);
          return { type: "analyzeResult", id: req.id, version: req.version, diagnostics, statements, durationMs: Date.now() - started };
        }
        case "completions": {
          const r = await session.completions(req.file, req.position, req.triggerCharacter);
          return { type: "completionsResult", id: req.id, ...r };
        }
        case "completionDetails": {
          const r = await session.completionDetails(req.file, req.position, req.name, req.source);
          return { type: "completionDetailsResult", id: req.id, ...r };
        }
        default:
          return handleRequest(req);
      }
    } catch (err) {
      return fail(req.id, "Compiler failure", err instanceof Error ? err.message : String(err));
    }
  };
}

const handle = createHandler();
scope.onmessage = (e) => void handle(e.data).then((res) => scope.postMessage(res));
