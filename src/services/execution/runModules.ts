import type { RunId } from "../../types/ids";
import type { RunResult, RuntimeError } from "../../types/execution";
import type { RunRequest } from "../../types/protocol";
import { buildModuleGraph, ModuleGraphError, rewriteSpecifiers } from "./moduleResolver";

/**
 * Environment seams so the run sequence is unit-testable without real Blob
 * URLs or dynamic import (jsdom has neither). The worker wires the real ones.
 */
export interface RunEnvironment {
  createBlobUrl(code: string): string;
  revokeBlobUrl(url: string): void;
  importModule(url: string): Promise<unknown>;
  now(): number;
  onReady(): void;
  onError(error: RuntimeError): void;
}

function toRuntimeError(err: unknown, kind: RuntimeError["kind"]): RuntimeError {
  if (err instanceof Error) {
    return { kind, name: err.name, message: err.message, ...(err.stack ? { stack: err.stack } : {}) };
  }
  return { kind, name: "Error", message: String(err) };
}

/**
 * Builds Blob URLs leaf-first and imports the entry. Never throws: failures are
 * reported through onError and the returned RunResult.
 *
 * Blob URL ownership: this worker created them, and they must outlive the entry
 * module's evaluation because user code can `import()` a module later (a timer,
 * an event). So after the entry is imported they are NOT revoked here: they die
 * with the worker when the main thread terminates it (ExecutionService, P4-04).
 * When resolution fails nothing has run, so they are revoked immediately.
 */
export async function runModules(req: RunRequest, env: RunEnvironment): Promise<RunResult> {
  const startedAt = env.now();
  const urls: string[] = [];
  const revokeAll = () => urls.forEach((u) => env.revokeBlobUrl(u));
  const finish = (error?: RuntimeError): RunResult => ({
    runId: req.runId as RunId,
    status: error ? "Failed" : "Completed",
    startedAt,
    durationMs: env.now() - startedAt,
    stopped: false,
    ...(error ? { error } : {}),
  });

  try {
    let entryUrl: string;
    try {
      const graph = buildModuleGraph(req.modules, req.entryPath);
      const urlByPath = new Map<string, string>();
      for (const node of graph.order) {
        const code = rewriteSpecifiers(node, (target) => urlByPath.get(target) as string);
        const url = env.createBlobUrl(code);
        urls.push(url);
        urlByPath.set(node.module.path, url);
      }
      entryUrl = urlByPath.get(req.entryPath) as string;
    } catch (err) {
      const resolution = err instanceof ModuleGraphError;
      const error = toRuntimeError(err, resolution ? "module-resolution" : "exception");
      revokeAll();
      env.onError(error);
      return finish(error);
    }

    env.onReady();
    try {
      await env.importModule(entryUrl);
      return finish();
    } catch (err) {
      const error = toRuntimeError(err, "exception");
      env.onError(error);
      return finish(error);
    }
  } catch (err) {
    // Defensive: anything unexpected outside the guarded sections.
    revokeAll();
    const error = toRuntimeError(err, "exception");
    env.onError(error);
    return finish(error);
  }
}
