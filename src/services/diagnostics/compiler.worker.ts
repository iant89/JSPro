import type { RequestId } from "../../types/ids";
import type { CompilerRequest, CompilerResponse } from "../../types/protocol";
import { TranspileError, transpileProject } from "./transpile";

/**
 * Compiler worker: long-lived, the only context that loads `typescript`.
 * Handles `transpile` now; analyze/format/syncFiles arrive with P4-07 and P4-10.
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
        if (req.instrument) return fail(req.id, "Debugger instrumentation is not available yet.");
        const { modules, diagnostics } = transpileProject(req.files, req.entryPath);
        return { type: "transpileResult", id: req.id, modules, diagnostics };
      }
      default:
        return fail(req.id, `Unsupported request type: ${req.type}`);
    }
  } catch (err) {
    if (err instanceof TranspileError) return fail(req.id, err.message);
    return fail(req.id, "Compiler failure", err instanceof Error ? err.message : String(err));
  }
}

scope.onmessage = (e) => scope.postMessage(handleRequest(e.data));
