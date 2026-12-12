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
import { startTheme } from "./services/theme/startTheme";
import { startVault } from "./services/vault/startVault";
import { startVersionCheck } from "./services/version/startVersionCheck";
import "./styles/global.css";

/**
 * Drives the splash in index.html. Each call marks a stage that has really completed, so the bar
 * only moves when work finished; there is no timer. Stage 1 (HTML parsed) is set by index.html.
 */
function bootStage(value: number, label: string) {
  const bar = document.getElementById("boot-progress");
  if (bar instanceof HTMLProgressElement) bar.value = value;
  const text = document.getElementById("boot-label");
  if (text !== null) text.textContent = label;
}

/**
 * Fades the splash out once React has committed the first frame, then removes it. The CSS transition is
 * disabled under prefers-reduced-motion, so there the splash is removed straight away. The splash never
 * blocks input while it fades (pointer-events: none), and a timer covers a transition that never fires.
 */
function dismissSplash() {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const splash = document.getElementById("boot-splash");
      if (splash === null) return;
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      if (reduced) {
        splash.remove();
        return;
      }
      splash.classList.add("boot-leaving");
      const timer = window.setTimeout(() => splash.remove(), 400);
      splash.addEventListener(
        "transitionend",
        () => {
          window.clearTimeout(timer);
          splash.remove();
        },
        { once: true },
      );
    }),
  );
}

async function start() {
  // The module graph is downloaded and evaluated by the time this runs.
  bootStage(2, "Opening your projects…");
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
  bootStage(3, "Starting editor…");
  uiActions.setMobileLayout(store, mobile);
  // Before first paint of React: data-theme, meta tags and the editor dark flag follow settings.theme.
  startTheme(store);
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
  // The vault client only reads stored state here; the worker and Argon2 load on first unlock or create.
  const { client: vault } = startVault(store, db);
  const commands = new CommandRegistry({ store, workspace, execution, preview, diagnostics, timeline, vault });
  registerCoreCommands(commands);
  void workspace.start();
  startVersionCheck(store);

  const rootElement = document.getElementById("root");
  if (rootElement === null) throw new Error("Missing #root element");

  bootStage(4, "Ready");
  createRoot(rootElement).render(
    <StrictMode>
      <AppServicesProvider value={{ store, commands, workspace, preview, vault }}>
        <App />
      </AppServicesProvider>
    </StrictMode>,
  );
  dismissSplash();
}

void start().catch((error: unknown) => {
  // Never leave a progress bar spinning over a failed start.
  const text = document.getElementById("boot-label");
  if (text !== null) text.textContent = "JSPro couldn't start. Reload the page to try again.";
  document.getElementById("boot-progress")?.remove();
  throw error;
});
