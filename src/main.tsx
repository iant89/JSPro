import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { createAppStore, uiActions } from "./app/appStore";
import { bootstrapPreferences } from "./app/bootstrapPreferences";
import { CommandRegistry, registerCoreCommands } from "./app/commands";
import { AppServicesProvider } from "./app/StoreContext";
import { FailoverStore } from "./services/files/FailoverStore";
import { IndexedDBService } from "./services/files/IndexedDBService";
import { MOBILE_QUERY } from "./hooks/useMediaQuery";
import { CompilerClient } from "./services/diagnostics/CompilerClient";
import { startConsoleBridge } from "./services/execution/consoleBridge";
import { DebuggerService } from "./services/debugger/DebuggerService";
import { ExecutionService } from "./services/execution/ExecutionService";
import { startPreview } from "./services/preview/startPreview";
import { startDiagnostics } from "./services/diagnostics/startDiagnostics";
import { DiagnosticTimelineService } from "./services/timeline/DiagnosticTimelineService";
import { snapshotProjectFiles } from "./services/files/projectSnapshot";
import { createWorkspaceServices } from "./services/files/workspaceServices";
import { startLayoutPersistence } from "./services/layout/LayoutPersistence";
import { startSettingsPersistence } from "./services/settings/SettingsPersistence";
import { startVersionCheck } from "./services/version/startVersionCheck";
import "./styles/global.css";

async function start() {
  // Falls back to an in-memory store (with a visible banner) if IndexedDB is unavailable.
  const db = new FailoverStore(new IndexedDBService());
  const store = createAppStore();
  // Services first: they wire storage errors to notifications, so a blocked or failing open is
  // visible from the first render.
  const workspace = createWorkspaceServices(store, { db });
  // Settings and layout live in IndexedDB; wait for them briefly so there is no flash of defaults,
  // but never long enough to leave a blank page if storage is stuck.
  // On a phone the explorer and preview are slide-overs: start with them closed so they never flash open.
  const mobile = typeof window.matchMedia === "function" && window.matchMedia(MOBILE_QUERY).matches;
  await bootstrapPreferences(store, db, {
    adjustLayout: (layout) => (mobile ? { ...layout, explorerOpen: false, previewOpen: false } : layout),
  });
  uiActions.setMobileLayout(store, mobile);
  startLayoutPersistence({ getLayout: () => store.getState().layout, subscribe: store.subscribe }, db);
  startSettingsPersistence({ getSettings: () => store.getState().settings, subscribe: store.subscribe }, db);
  // One Compiler worker (and one copy of `typescript`) serves diagnostics and Run.
  const compiler = new CompilerClient();
  const debuggerService = new DebuggerService({
    store,
    resolveFileId: (path) => {
      const projectId = workspace.files.activeProjectId;
      if (projectId === null) return null;
      const node = workspace.files.findByPath(projectId, path);
      return node?.kind === "file" ? node.id : null;
    },
  });
  const execution = new ExecutionService({
    store,
    compiler,
    traceSink: debuggerService,
    getFiles: () => snapshotProjectFiles(workspace.files),
    getActivePath: () => {
      const id = store.getState().workspace.activeFileId;
      return id === null ? null : (workspace.files.pathOf(id) ?? null);
    },
  });
  startConsoleBridge(store, execution);
  const { service: preview } = startPreview(store, workspace.files, compiler);
  const { service: diagnostics } = startDiagnostics(store, workspace.files, compiler);
  const timeline = new DiagnosticTimelineService({ store, db });
  timeline.start();
  const commands = new CommandRegistry({ store, workspace, execution, preview, diagnostics, timeline });
  registerCoreCommands(commands);
  void workspace.start();
  startVersionCheck(store);

  const rootElement = document.getElementById("root");
  if (rootElement === null) throw new Error("Missing #root element");

  createRoot(rootElement).render(
    <StrictMode>
      <AppServicesProvider value={{ store, commands, workspace, preview }}>
        <App />
      </AppServicesProvider>
    </StrictMode>,
  );
}

void start();
