import { diagnosticsActions, statementsActions, type AppStore } from "../../app/appStore";
import type { ProjectAnalysisDefault } from "../../types/diagnostics";
import type { VirtualFile } from "../../types/protocol";
import type { FileService } from "../files/FileService";
import { CompilerClient } from "./CompilerClient";
import { afterFirstPaintAndIdle } from "./idleGate";
import { DiagnosticService } from "./DiagnosticService";
import { getCompilerClient, setCompilerClient } from "./compilerRegistry";

export interface DiagnosticsHandle {
  service: DiagnosticService;
  dispose(): void;
}

/**
 * Connects file edits and project changes to DiagnosticService and the `diagnostics` slice.
 * The Compiler worker starts lazily on the first analysis, so an empty project costs nothing.
 */
export function startDiagnostics(
  store: AppStore,
  files: FileService,
  compiler: CompilerClient = new CompilerClient(),
  /** First analysis waits for this (default: first paint and idle) so boot never loads the compiler. */
  startGate: Promise<void> = afterFirstPaintAndIdle(),
): DiagnosticsHandle {
  const getFiles = (): VirtualFile[] => {
    const out: VirtualFile[] = [];
    for (const node of files.nodesOf(files.activeProjectId)) {
      if (node.kind !== "file") continue;
      out.push({ fileId: node.id, path: files.pathOf(node.id) ?? node.name, content: node.content });
    }
    return out;
  };
  const getAnalysisMode = (): ProjectAnalysisDefault => {
    const s = store.getState();
    return s.projects.list.find((p) => p.id === s.workspace.activeProjectId)?.analysisMode ?? "javascript";
  };
  const service = new DiagnosticService({
    compiler,
    getFiles,
    getAnalysisMode,
    startGate,
    getDebounceMs: () => store.getState().settings.diagnosticsDebounceMs,
    onStart: () => diagnosticsActions.setAnalyzing(store),
    onResult: (r) => {
      diagnosticsActions.setResult(store, r);
      statementsActions.setResult(store, { version: r.version, statements: r.statements });
    },
    onError: (message) => diagnosticsActions.setError(store, message),
  });
  setCompilerClient(compiler);
  const unsubscribeFiles = files.subscribe((event) => {
    if (event.type === "edit" || event.type === "structure" || event.type === "deleted") service.schedule();
  });
  // Changing the project's analysis mode re-analyzes right away (no edit is involved, so no debounce is needed).
  let lastMode = getAnalysisMode();
  // The active project's hide rules decide which warnings the slice exposes; no re-analysis is needed.
  const syncHidden = (): void => {
    const s = store.getState();
    const rules = s.projects.list.find((p) => p.id === s.workspace.activeProjectId)?.hiddenWarnings;
    diagnosticsActions.setHiddenRules(store, rules ?? { codes: [], fingerprints: [] });
  };
  syncHidden();
  const unsubscribeMode = store.subscribe(() => {
    syncHidden();
    const mode = getAnalysisMode();
    if (mode === lastMode) return;
    lastMode = mode;
    void service.runNow();
  });
  return {
    service,
    dispose() {
      unsubscribeFiles();
      unsubscribeMode();
      service.dispose();
      if (getCompilerClient() === compiler) setCompilerClient(null);
      compiler.dispose();
    },
  };
}
